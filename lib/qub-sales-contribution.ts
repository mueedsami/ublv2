/** Sales contribution calculations. Safe to import by both the API and unit tests. */
export type SaleProduct = {
 month?: string; sale_date?: string; product_key: string; source_sku?: string | null;
 product_name: string; vendor?: string | null; orders?: number | string | null;
 units?: number | string | null; gross_sales?: number | string | null;
 discounts?: number | string | null; net_sales?: number | string | null;
};
export type MasterProduct = { id: string; ubl_code: string | null; name: string; brand: string | null;
 category: string | null; business_group: string | null; sub_category?: string | null;
 product_type?: string | null; retail_type?: string | null };
export type ManualMap = { product_key: string; product_id?: string | null; business_unit?: string | null;
 category?: string | null; brand?: string | null; format?: string | null; updated_at?: string | null; review_status?: string | null };
export type ClassifiedProduct = SaleProduct & {business_unit: string; category: string; brand: string; format: string;
 mapping_method: 'Manual' | 'Provisional crosswalk' | 'Bundle under review' | 'Partial crosswalk' | 'Exact UBL code' | 'Exact unique name' | 'Unmapped';
 mapping_status: 'Mapped' | 'Partially mapped' | 'Unmapped'; matched_ubl_code: string;
 manual_ubl_code: string; manual_business_unit: string; manual_category: string; manual_brand: string; manual_format: string; };
export type ContributionGroup = {name: string; netSales: number; grossSales: number; discounts: number;
 units: number; productKeys: number; productOrderTouches: number; netSharePct: number; unitSharePct: number};
export type ContributionResult = {all: ClassifiedProduct[]; totals: {netSales: number;grossSales:number; discounts:number;units:number;products:number;};
 coverage: {fullyMappedProducts:number;fullyMappedNetPct:number;unmappedProducts:number;unmappedNet:number};
 groups: Record<'business_unit'|'category'|'brand'|'format',ContributionGroup[]>};

const field = (s?:string | null) => String(s || '').trim();
// Stable display labels across all Qub reporting routes; never change the original mapping records.
const brandLabels = ['Axe','Boost','Bru','Cif','Clear','Clear Men','Clinic Plus','Closeup','Comfort','Domex','Dove','Eid Gift Box','Gift Box','Glow & Handsome','Glow & Lovely','GlucoMax','GlucoMaxD','Horlicks','Knorr','Lakme','Lifebuoy','Lux','Maltova','OMO','Pears','Pepsodent','Persil',"Pond's",'Pureit','Rexona','Rin','Signal','Simple','St. Ives','Sunsilk','Surf Excel','Tresemme','Vaseline','Vim','Wheel','Wheel (HC&BPC)'];
const brandKey = (s:string) => s.normalize('NFKC').replace(/[‘’]/g,"'").trim().replace(/\s+/g,' ').toLowerCase();
const canonicalBrands=new Map(brandLabels.map(b=>[brandKey(b),b]));
for(const [alias,label] of [['close up','Closeup'],['close-up','Closeup'],['ponds',"Pond's"],['surf','Surf Excel'],['tresemmé','Tresemme']])canonicalBrands.set(alias,label);
export function isUnmappedLabel(s?:string|null){const k=brandKey(field(s));return !k||k==='unmapped'||k==='n/a'||k==='not mapped'||k==='unknown'||k==='null'||k==='-';}
export function normalizeBrand(s?:string|null){if(isUnmappedLabel(s))return 'Unmapped';const k=brandKey(field(s));return canonicalBrands.get(k)||k.replace(/(^|\s)\p{L}/gu,c=>c.toUpperCase());}
const mappedLabel=(s?:string|null)=>isUnmappedLabel(s)?'Unmapped':field(s);
export const isContributionMapped=(r:Pick<ClassifiedProduct,'mapping_status'|'mapping_method'>)=>r.mapping_status==='Mapped'&&r.mapping_method!=='Bundle under review';
// Exact normalization only: it may remove spacing and punctuation but never remove sizes,
// volumes, bundle contents, product tokens, or numeric identifiers.
export const normName = (s:string) => s.toLocaleLowerCase('en-US').normalize('NFKC').replace(/[^a-z0-9]+/g,'');
const num=(x:unknown)=>{const v=Number(x??0);return Number.isFinite(v)?v:0};
const pct=(part:number,total:number)=>total!==0?Math.round(part*10000/total)/100:0;
const dimensions=['business_unit','category','brand','format'] as const;

export function classifyProducts(sales:SaleProduct[], masters:MasterProduct[], mappings:ManualMap[]):ClassifiedProduct[]{
 const byId=new Map(masters.map(x=>[x.id,x]));
 const code=new Map<string,MasterProduct[]>(),name=new Map<string,MasterProduct[]>();
 for(const item of masters){
  const k=field(item.ubl_code).toLowerCase();if(k)code.set(k,[...(code.get(k)||[]),item]);
  const n=normName(item.name);if(n)name.set(n,[...(name.get(n)||[]),item]);
 }
 const overrides=new Map(mappings.map(x=>[x.product_key,x]));
 return sales.map(s=>{
  const user=overrides.get(s.product_key);
  let master:MasterProduct | undefined;
  let method:ClassifiedProduct['mapping_method']='Unmapped';
  if(user?.product_id){master=byId.get(user.product_id);if(master)method='Manual';}
  if(!master){const found=code.get(field(s.source_sku).toLowerCase());if(found?.length===1){master=found[0];method='Exact UBL code';}}
  if(!master){const found=name.get(normName(s.product_name));if(found?.length===1){master=found[0];method='Exact unique name';}}
  if(user && [user.business_unit,user.category,user.brand,user.format].some(x=>field(x))){
   method=user.review_status==='provisional'?'Provisional crosswalk':user.review_status==='bundle_review'?'Bundle under review':user.review_status==='partial'?'Partial crosswalk':'Manual';
  }
  const business_unit=mappedLabel(field(user?.business_unit)||field(master?.business_group));
  const category=mappedLabel(field(user?.category)||field(master?.category));
  const rawBrand=field(user?.brand)||field(master?.brand);
  const brand=normalizeBrand(rawBrand);
  // The master product_type is often 'Regular'; it is NOT a reliable selling format.
  const format=mappedLabel(user?.format);
  const filled=[business_unit,category,brand].filter(v=>v!=='Unmapped').length;
  const status:ClassifiedProduct['mapping_status']=filled===3?'Mapped':filled?'Partially mapped':'Unmapped';
  return {...s,business_unit,category,brand,format,mapping_status:status,mapping_method:method,
   matched_ubl_code:field(master?.ubl_code),manual_ubl_code:field(user?.product_id?byId.get(user.product_id)?.ubl_code:''),
   manual_business_unit:field(user?.business_unit),manual_category:field(user?.category),
   manual_brand:field(user?.brand),manual_format:field(user?.format)};
 });
}
export function analyzeContribution(rows:ClassifiedProduct[]):ContributionResult{
 const totals={netSales:0,grossSales:0,discounts:0,units:0,products:new Set<string>()};
 for(const r of rows){totals.netSales+=num(r.net_sales);totals.grossSales+=num(r.gross_sales);
  totals.discounts+=num(r.discounts);totals.units+=num(r.units);totals.products.add(r.product_key);}
 const groups={} as ContributionResult['groups'];
 for(const dimension of dimensions){
  const aggregate=new Map<string,{netSales:number;grossSales:number;discounts:number;units:number;productKeys:Set<string>;productOrderTouches:number}>();
  for(const r of rows){if(!isContributionMapped(r)||isUnmappedLabel(r[dimension]))continue;const value=r[dimension];let bucket=aggregate.get(value);
   if(!bucket){bucket={netSales:0,grossSales:0,discounts:0,units:0,productKeys:new Set(),productOrderTouches:0};aggregate.set(value,bucket);}
   bucket.netSales+=num(r.net_sales);bucket.grossSales+=num(r.gross_sales);bucket.discounts+=num(r.discounts);
   bucket.units+=num(r.units);bucket.productKeys.add(r.product_key);bucket.productOrderTouches+=num(r.orders);
  }
  groups[dimension]=[...aggregate].map(([name,b])=>({name,netSales:b.netSales,grossSales:b.grossSales,
   discounts:b.discounts,units:b.units,productKeys:b.productKeys.size,productOrderTouches:b.productOrderTouches,
   netSharePct:pct(b.netSales,totals.netSales),unitSharePct:pct(b.units,totals.units)}))
   .sort((a,b)=>b.netSales-a.netSales || a.name.localeCompare(b.name));
 }
 const fully=rows.filter(r=>r.mapping_status==='Mapped');
 const fullyProducts=new Set(fully.map(r=>r.product_key));
 const unmap=rows.filter(r=>r.mapping_status!=='Mapped');
 return {all:rows,totals:{netSales:totals.netSales,grossSales:totals.grossSales,discounts:totals.discounts,
  units:totals.units,products:totals.products.size},
 coverage:{fullyMappedProducts:fullyProducts.size,fullyMappedNetPct:pct(fully.reduce((a,r)=>a+num(r.net_sales),0),totals.netSales),
  unmappedProducts:new Set(unmap.map(r=>r.product_key)).size,unmappedNet:unmap.reduce((a,r)=>a+num(r.net_sales),0)},groups};
}

export function csvValue(value:unknown){const string=String(value??'');
 // Neutralize spreadsheet formula injection for string values without changing numeric measures.
 const neutral=/^[\s]*[=+@\-\t\r]/.test(string)&&!/^-?\d+(?:\.\d+)?$/.test(string);
 const safe=neutral?`'${string}`:string;return `"${safe.replace(/"/g,'""')}"`;
}
export const csvFile=(headers:string[],rows:unknown[][])=>'\uFEFF'+[headers.map(csvValue).join(','),...rows.map(r=>r.map(csvValue).join(','))].join('\r\n');

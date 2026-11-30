import {NextRequest,NextResponse} from 'next/server';
import {makeXlsx,makeMultiSheetXlsx,type XlsxCell} from '@/lib/xlsx-writer';
import {SkuPivotCollector,pivotLongHeader,pivotLongCsvRow,coverageSheet,instructionsSheet} from '@/lib/ola-pivot-export';
import {
  getMonthContext,getDay,summarizeMonth,filterEvidence,
  csvHeader,csvRow,csvHeaders,todayDhaka,type EvidenceFilters,type OlaSkuEvidence,
} from '@/lib/ola-deep-dive';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const values=new Set(['Available','OOS','Unknown','Not observed','No run']);
const readFilters=(params:URLSearchParams):EvidenceFilters=>{
  const get=(key:string)=>String(params.get(key)??'all').trim().slice(0,160)||'all';
  const status=get('status');if(status!=='all'&&!values.has(status))throw new Error('Invalid stock status filter.');
  return {account:get('account'),status,businessUnit:get('businessUnit'),category:get('category'),
    brand:get('brand'),format:get('format'),search:String(params.get('search')??'').trim().slice(0,120),
    onlyMapped:params.get('onlyMapped')==='true'};
};
const csvString=(rows:OlaSkuEvidence[])=>'\uFEFF'+csvHeader()+'\r\n'+rows.map(csvRow).join('\r\n')+'\r\n';
const rowValues=(r:OlaSkuEvidence):XlsxCell[]=>[
  r.date,r.account,r.branch,r.sku,r.product,r.ublCode,r.basepack,r.basepackId,r.businessUnit,r.category,
  r.subCategory,r.brand,r.format,r.productType,r.retailType,r.variant,r.status,r.basepackStatus,r.stockQty,r.price,
  r.observedAt,r.runStatus,r.mapping,r.productUrl,
];
const safeName=(s:string)=>s.replace(/[^0-9a-z_-]/gi,'_');

export async function GET(req:NextRequest):Promise<Response>{
  try{
    const params=req.nextUrl.searchParams,month=params.get('month')??todayDhaka().slice(0,7);
    const mode=params.get('mode')??'summary';
    if(!['summary','day','export','pivot-wide','pivot-long'].includes(mode))
      return NextResponse.json({error:'Invalid mode: summary, day, export, pivot-wide or pivot-long'},{status:400});
    const ctx=await getMonthContext(month);
    if(mode==='summary')return NextResponse.json({month:ctx.month,today:ctx.today,dates:ctx.dates,
      accounts:ctx.accounts,days:summarizeMonth(ctx),monthRuns:ctx.monthRuns,
      mappedSkuPairs:ctx.mappings.size,ambiguousSkuPairs:ctx.ambiguous.size,
      pandaBranches:ctx.branches,warnings:ctx.warnings,
      methodology:'One latest successful run per account and Bangladesh date; latest partial if no success. SKU OLA = available/(available+OOS). Unknown, missing SKU rows and no-run days are excluded from the denominator. PandaMart branch×SKU observations are distinct. SKU classification uses the CURRENT active master mapping (not an as-of historical snapshot).'} ,{headers:noStore});
    if(mode==='pivot-wide'){
      const collector=new SkuPivotCollector();
      // Four dates at a time limits concurrent Supabase work while preserving date order.
      for(let offset=0;offset<ctx.dates.length;offset+=4){
        const days=await Promise.all(ctx.dates.slice(offset,offset+4).map(date=>getDay(ctx,date)));
        for(const day of days)collector.addDay(day.rows);
      }
      const wide=collector.finish(ctx.dates);
      const buffer=makeMultiSheetXlsx([
        {name:'Account SKU List',headers:wide.headers,rows:wide.rows,
          percentColumns:wide.percentColumns,freezeColumns:wide.freezeColumns},
        coverageSheet(summarizeMonth(ctx)),instructionsSheet(month,ctx.dates,wide.distinct),
      ]);
      return new Response(new Uint8Array(buffer),{headers:{...noStore,
        'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':`attachment; filename=\"UBL_OLA_SKU_Matrix_${safeName(month)}.xlsx\"`}});
    }
    if(mode==='pivot-long'){
      // Stream a normalized one-SKU-per-date CSV rather than buffering a very large XLSX.
      const enc=new TextEncoder();
      const stream=new ReadableStream<Uint8Array>({start(controller){
        void (async()=>{try{
          controller.enqueue(enc.encode('\uFEFF'+pivotLongHeader()+'\r\n'));
          for(let offset=0;offset<ctx.dates.length;offset+=4){
            const days=await Promise.all(ctx.dates.slice(offset,offset+4).map(date=>getDay(ctx,date)));
            for(const day of days){let chunk='';for(const r of day.rows){chunk+=pivotLongCsvRow(r)+'\r\n';
              if(chunk.length>=65536){controller.enqueue(enc.encode(chunk));chunk='';}}
              if(chunk)controller.enqueue(enc.encode(chunk));
            }
          }
          controller.close();
        }catch(e){controller.error(e);}})();
      }});
      return new Response(stream,{headers:{...noStore,'Content-Type':'text/csv; charset=utf-8',
        'Content-Disposition':`attachment; filename=\"UBL_OLA_Pivot_Raw_${safeName(month)}.csv\"`}});
    }
    const date=params.get('date')??ctx.dates[ctx.dates.length-1]??'';
    if(mode==='day'){
      const day=await getDay(ctx,date);
      return NextResponse.json({month:ctx.month,...day,warnings:[...ctx.warnings,...day.warnings],
        accounts:summarizeMonth(ctx).find(x=>x.date===date)?.accounts??[],
      },{headers:noStore});
    }
    const scope=params.get('scope')??'day';
    if(!['day','month'].includes(scope))return NextResponse.json({error:'scope must be day or month'},{status:400});
    if(scope==='day'&&!ctx.dates.includes(date))return NextResponse.json({error:'Date is outside the selected report month.'},{status:400});
    const filters=readFilters(params);
    if(filters.account!=='all'&&!ctx.accounts.some(a=>a.code===filters.account))
      return NextResponse.json({error:'Unknown account code.'},{status:400});
    const format=params.get('file')??'csv';
    if(!['csv','xlsx'].includes(format))return NextResponse.json({error:'format must be csv or xlsx'},{status:400});
    if(scope==='month'&&format==='xlsx')return NextResponse.json({error:'Full-month export is CSV to support large SKU×branch×day evidence safely. Open it in Excel.'},{status:400});
    const fileStem=safeName(`UBL_OLA_Deep_Dive_${scope==='day'?date:month}_${filters.status==='all'?'all':filters.status}`);
    if(scope==='day'){
      const day=await getDay(ctx,date),rows=day.rows.filter(r=>filterEvidence(r,filters));
      if(format==='xlsx'){
        const buf=makeXlsx('Daily SKU Evidence',csvHeaders,rowValuesList(rows));
        return new Response(new Uint8Array(buf),{headers:{...noStore,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition':`attachment; filename="${fileStem}.xlsx"`}});
      }
      return new Response(csvString(rows),{headers:{...noStore,'Content-Type':'text/csv; charset=utf-8',
        'Content-Disposition':`attachment; filename="${fileStem}.csv"`}});
    }
    // Stream the full month date by date. Do not materialize 100,000+ SKU×branch
    // rows in one response object, and never write report data into Supabase.
    const encoder=new TextEncoder();
    const stream=new ReadableStream<Uint8Array>({
      start(controller){
        void (async()=>{
          try{
            controller.enqueue(encoder.encode('\uFEFF'+csvHeader()+'\r\n'));
            // Four independent dates can be fetched concurrently, but emitted
            // in calendar order. This reduces round trips while bounding memory.
            for(let i=0;i<ctx.dates.length;i+=4){
              const days=await Promise.all(ctx.dates.slice(i,i+4).map(d=>getDay(ctx,d)));
              for(const day of days){
                let block='';
                for(const row of day.rows){if(!filterEvidence(row,filters))continue;
                  block+=csvRow(row)+'\r\n';
                  if(block.length>=65536){controller.enqueue(encoder.encode(block));block='';}
                }
                if(block)controller.enqueue(encoder.encode(block));
              }
            }
            controller.close();
          }catch(error){controller.error(error);}
        })();
      },
    });
    return new Response(stream,{headers:{...noStore,'Content-Type':'text/csv; charset=utf-8',
      'Content-Disposition':`attachment; filename="${fileStem}.csv"`}});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Daily OLA deep dive is unavailable'},{status:500,headers:noStore});}
}
function rowValuesList(rows:OlaSkuEvidence[]):XlsxCell[][]{return rows.map(rowValues);}

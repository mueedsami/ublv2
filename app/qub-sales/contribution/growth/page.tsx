'use client';
import Link from 'next/link';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {ArrowLeft,BarChart3,RefreshCw,Download,TrendingUp,Info} from 'lucide-react';
import '../../qub-sales.css';
import './growth.css';

type Dimension='business_unit'|'category'|'brand';
type Row={month:string;segment:string;netSales:number;grossSales:number;discounts:number;units:number;products:number;contributionPct:number;unitContributionPct:number;
 momSalesPct:number|null;yoySalesPct:number|null;momUnitsPct:number|null;yoyUnitsPct:number|null;priorMonthSales:number|null;priorYearSales:number|null;monthNetSales:number;monthUnits:number};
type Cover={month:string;netSales:number;units:number;businessUnitMappedSalesPct:number;categoryMappedSalesPct:number;brandMappedSalesPct:number};
type Response={year:string;years:string[];dimension:Dimension;segments:string[];rows:Row[];overall:Row[];coverage:Cover[];mappingCounts:Record<string,number>;methodology:string;periodEnds?:Record<string,string>;};
const names:Record<Dimension,string>={business_unit:'Business Unit',category:'Category',brand:'Brand'};
const currency=(v:number)=>'৳'+Number(v||0).toLocaleString('en-BD',{maximumFractionDigits:0});
const whole=(v:number)=>Number(v||0).toLocaleString('en-BD',{maximumFractionDigits:0});
const percent=(v:number)=>`${Number(v||0).toFixed(1)}%`;
const monthLabel=(m:string)=>new Date(`${m}-01T12:00:00Z`).toLocaleString('en-US',{timeZone:'UTC',month:'short'});
function Rate({value}:{value:number|null}){return <span className={value===null?'growth-na':value<0?'growth-down':'growth-up'}>{value===null?'N/A':`${value>0?'+':''}${value.toFixed(1)}%`}</span>}
function Plot({data}:{data:Row[]}){
 const sorted=[...data].sort((a,b)=>a.month.localeCompare(b.month));
 const values=sorted.map(r=>r.netSales),max=Math.max(1,...values);
 const w=800,h=240,left=16,right=24,top=22,bottom=38;
 const pts=values.map((v,i)=>{const x=left+i*(w-left-right)/Math.max(1,values.length-1),y=top+(h-top-bottom)*(1-v/max);return `${x.toFixed(1)},${y.toFixed(1)}`;}).join(' ');
 return <div className="growth-plot" role="img" aria-label="Monthly actual sales trend">
  <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
   {[0,.25,.5,.75,1].map(i=><line key={i} x1={left} x2={w-right} y1={top+i*(h-top-bottom)} y2={top+i*(h-top-bottom)} stroke="#E5EDF5" strokeWidth="1"/>) }
   {values.length>1&&<polyline fill="none" stroke="#2062D4" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={pts}/>}
   {values.map((v,i)=>{const [x,y]=pts.split(' ')[i].split(',').map(Number);return <circle key={i} cx={x} cy={y} r="4" fill="#2062D4"><title>{sorted[i].month}: {currency(v)}</title></circle>})}
   {sorted.map((r,i)=><text key={r.month} x={left+i*(w-left-right)/Math.max(1,sorted.length-1)} y={h-8} textAnchor="middle" fill="#63778D" fontSize="16">{monthLabel(r.month)}</text>)}
  </svg>
 </div>;
}
export default function SalesGrowthPage(){
 const [year,setYear]=useState('2026'),[dimension,setDimension]=useState<Dimension>('business_unit'),[segment,setSegment]=useState('');
 const [data,setData]=useState<Response|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{const p=new URLSearchParams({year,dimension});const r=await fetch(`/api/qub-sales/contribution/growth?${p}`,{cache:'no-store'});
   const j=await r.json();if(!r.ok)throw Error(j.error||'Unable to fetch monthly sales trends');setData(j);
  }catch(e){setError(e instanceof Error?e.message:'Unable to load sales trends');}
  finally{setLoading(false);}
 },[year,dimension]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{setSegment('')},[year,dimension]);
 const overall=useMemo(()=>[...(data?.overall||[])].sort((a,b)=>a.month.localeCompare(b.month)),[data]);
 const scope=useMemo(()=>segment ? [...(data?.rows||[])].filter(r=>r.segment===segment).sort((a,b)=>a.month.localeCompare(b.month)) : overall,[data,segment,overall]);
 const latest=overall.at(-1)?.month||'';
 const recentSegments=useMemo(()=>[...(data?.rows||[])].filter(r=>r.month===latest).sort((a,b)=>b.netSales-a.netSales),[data,latest]);
 const totalSales=overall.reduce((x,r)=>x+r.netSales,0),totalUnits=overall.reduce((x,r)=>x+r.units,0);
 const coverage=data?.coverage||[];const weightedMapped=totalSales>0?coverage.reduce((a,c)=>a+c.netSales*(dimension==='business_unit'?c.businessUnitMappedSalesPct:dimension==='category'?c.categoryMappedSalesPct:c.brandMappedSalesPct)/100,0)/totalSales*100:0;
 function exportMatrix(){const p=new URLSearchParams({year,dimension,format:'matrix'});window.location.assign(`/api/qub-sales/contribution/growth?${p}`);}
 function exportCsv(allYears=false){const p=new URLSearchParams({year:allYears?'all':year,dimension:allYears?'all':dimension,format:'csv'});window.location.assign(`/api/qub-sales/contribution/growth?${p}`);}
 return <div className="qub-page growth-page">
  <header className="qub-head"><div><span className="qub-eyebrow">UBL · SALES INTELLIGENCE</span><h1>Monthly Sales & Growth</h1>
   <p>Business unit, category and brand comparisons using imported sales history. Use Matrix CSV for a single sheet with January–December across the columns.</p></div>
   <div className="qub-head-actions"><Link href="/qub-sales/contribution" className="qub-btn"><ArrowLeft size={15}/> Contribution</Link>
    <button className="qub-btn" type="button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div></header>
  <div className="qub-filterbar growth-filters"><label>Financial year<select value={year} onChange={e=>setYear(e.target.value)}>
   {(data?.years||['2026','2025','2024']).map(y=><option key={y} value={y}>{y}</option>)}</select></label>
   <label>Breakdown<select value={dimension} onChange={e=>setDimension(e.target.value as Dimension)}>
    {(Object.keys(names) as Dimension[]).map(d=><option key={d} value={d}>{names[d]}</option>)}</select></label>
   <label>Filter segment<select value={segment} onChange={e=>setSegment(e.target.value)}>
    <option value="">All products</option>{(data?.segments||[]).map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <button type="button" className="qub-btn qub-primary" onClick={exportMatrix} disabled={!data}><Download size={15}/> {year} Matrix CSV</button>
   <button type="button" className="qub-btn" onClick={()=>exportCsv()} disabled={!data}><Download size={15}/> {year} CSV</button>
   <button type="button" className="qub-btn" onClick={()=>exportCsv(true)} disabled={!data}><Download size={15}/> Full history CSV</button></div>
  {error&&<div className="qub-alert" role="alert">{error}</div>}
  {loading&&!data&&<div className="qub-card growth-loading">Loading monthly contribution and growth records…</div>}
  {data&&<>
   <div className="qub-kpis"><article><BarChart3/><span>{year} actual sales</span><strong>{currency(totalSales)}</strong></article>
    <article><TrendingUp/><span>{year} units sold</span><strong>{whole(totalUnits)}</strong></article>
    <article><BarChart3/><span>Mapped {names[dimension].toLowerCase()} sales share</span><strong>{percent(weightedMapped)}</strong></article>
    <article><Info/><span>Historical months available</span><strong>{data.overall.length}</strong></article></div>
   <section className="qub-card"><div className="qub-sectionhead"><div><h2>{segment||'Overall'} monthly sales · {year}</h2><p>Product-line actual sales in BDT. Select a BU/category/brand to compare its trend.</p></div></div>
    <Plot data={scope}/>
    <div className="qub-table-scroll"><table><thead><tr><th>Month</th><th>Actual sales</th><th>Units</th><th>Share</th><th>MoM sales</th><th>YoY sales</th><th>MoM units</th><th>YoY units</th></tr></thead>
     <tbody>{scope.map(r=><tr key={r.month}><td><strong>{r.month}</strong></td><td>{currency(r.netSales)}</td><td>{whole(r.units)}</td><td>{segment?percent(r.contributionPct):'100%'}</td>
      <td><Rate value={r.momSalesPct}/></td><td><Rate value={r.yoySalesPct}/></td><td><Rate value={r.momUnitsPct}/></td><td><Rate value={r.yoyUnitsPct}/></td></tr>)}</tbody></table></div>
   </section>
   <section className="qub-card"><div className="qub-sectionhead"><div><h2>{names[dimension]} performance · {latest||year}</h2>
    <p>Contribution is calculated from all product sales, including unmapped SKUs. Select a row to see its full monthly trend.</p></div></div>
    <div className="qub-table-scroll"><table><thead><tr><th>{names[dimension]}</th><th>Sales BDT</th><th>Contribution</th><th>Units</th><th>MoM sales</th><th>YoY sales</th><th>MoM units</th><th>YoY units</th></tr></thead>
     <tbody>{recentSegments.map(r=><tr className={`growth-row ${segment===r.segment?'growth-selected':''}`} key={r.segment} onClick={()=>setSegment(v=>v===r.segment?'':r.segment)}>
      <td><strong>{r.segment}</strong></td><td>{currency(r.netSales)}</td><td>{percent(r.contributionPct)}</td><td>{whole(r.units)}</td>
      <td><Rate value={r.momSalesPct}/></td><td><Rate value={r.yoySalesPct}/></td><td><Rate value={r.momUnitsPct}/></td><td><Rate value={r.yoyUnitsPct}/></td></tr>)}</tbody></table></div>
   </section>
   <section className="qub-card growth-notes"><h3>How to interpret these figures</h3><p>{data.methodology}</p><p>Reporting cutoffs: {Object.entries(data.periodEnds||{}).filter(([m])=>m.startsWith(year+'-')).map(([m,d])=>`${m}: ${d}`).join(' · ')}</p>
    <p>Product classifications in the current mapping include <b>{whole(data.mappingCounts.provisional||0)} provisional</b>, <b>{whole(data.mappingCounts.bundle_review||0)} bundles under review</b>, and <b>{whole(data.mappingCounts.partial||0)} partial</b>. They are not yet marked as user-verified.</p></section>
  </>}
 </div>;
}
// QUB_PROFIT_REPORTING_V1

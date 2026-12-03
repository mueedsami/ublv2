'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {BarChart3,Download,RefreshCw,Search,ShieldCheck,TrendingUp,Users,ShoppingCart} from 'lucide-react';
import './qub-sales.css';
import QubExcelImporter from './QubExcelImporter';

type Data={months:string[];month:string;day:string;selected:Record<string,any>|null;daily:Record<string,any>[];sku:Record<string,any>[];skuTotal:number;daySku:Record<string,any>[];daySkuTotal:number;orderFacts:Record<string,any>[];orderTotal:number;orderPage:number;page:number;pageSize:number;methodology:string};
const fmt=(x:any)=>x==null?'—':Number(x).toLocaleString('en-BD',{maximumFractionDigits:0});
const money=(x:any)=>`৳${Number(x??0).toLocaleString('en-BD',{maximumFractionDigits:2})}`;
const labelMonth=(m:string)=>m?new Date(`${m}-01T12:00:00Z`).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):'—';
export default function QubSalesPage(){
 const [data,setData]=useState<Data|null>(null),[month,setMonth]=useState(''),[day,setDay]=useState('');
 const [search,setSearch]=useState(''),[appliedSearch,setAppliedSearch]=useState(''),[page,setPage]=useState(1);
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const [tab,setTab]=useState<'monthly'|'daily'>('monthly');
 const [customerType,setCustomerType]=useState(''),[pricingType,setPricingType]=useState(''),[lifecycle,setLifecycle]=useState(''),[orderPage,setOrderPage]=useState(1);
 const query=useMemo(()=>new URLSearchParams({...(month?{month}:{}),...(day?{day}:{}),...(appliedSearch?{search:appliedSearch}:{}),page:String(page),orderPage:String(orderPage),...(customerType?{customerType}:{}),...(pricingType?{pricingType}:{}),...(lifecycle?{lifecycle}:{})}),[month,day,appliedSearch,page,orderPage,customerType,pricingType,lifecycle]);
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const r=await fetch(`/api/qub-sales?${query.toString()}`,{cache:'no-store'});
   const json=await r.json();if(!r.ok)throw new Error(json.error||'Failed to fetch Qub report');
   setData(json);
   if(!month&&json.month)setMonth(json.month);
  }catch(e){setError(e instanceof Error?e.message:'Unable to load sales report');}
  finally{setLoading(false);}
 },[query,month]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{const onComplete=()=>void load();window.addEventListener('qub-import-complete',onComplete);return()=>window.removeEventListener('qub-import-complete',onComplete);},[load]);
 const selected=data?.selected;
 const records=tab==='daily'?(data?.daySku??[]):(data?.sku??[]);
 const count=tab==='daily'?(data?.daySkuTotal??0):(data?.skuTotal??0);
 const maxPage=Math.max(1,Math.ceil(count/50));
 const exportOrderFacts=()=>{
  const params=new URLSearchParams({month:month||data?.month||'',format:'csv',scope:'orders',
   ...(day?{day}:{}),...(customerType?{customerType}:{}),
   ...(pricingType?{pricingType}:{}),...(lifecycle?{lifecycle}:{})});
  window.location.assign(`/api/qub-sales?${params}`);
 };
 const download=()=>{
  const params=new URLSearchParams({month:month||data?.month||'',format:'csv',scope:tab,...(tab==='daily'&&day?{day}:{}),...(appliedSearch?{search:appliedSearch}:{})});
  if(tab==='daily'&&!day)return;
  window.location.assign(`/api/qub-sales?${params}`);
 };
 return <div className="qub-page">
  <header className="qub-head"><div><span className="qub-eyebrow">UBL · E-COMMERCE ANALYTICS</span><h1>Sales & Customer Intelligence</h1><p>SKU and customer deep dive from historical sales exports. No customer contact details are published.</p></div><div className="qub-head-actions"><button className="qub-btn" onClick={()=>void load()} disabled={loading}><RefreshCw size={16}/> Refresh</button></div></header>
  {error&&<div role="alert" className="qub-alert">{error}</div>}
  <>
   <QubExcelImporter/>
    <section className="qub-card"><h2>Profit sheet sales reporting</h2><p>Actual Sale Amount comes from the published Profit workbook, not the Raw-order importer. For a new reporting period, upload the original cumulative Raw + Profit workbook above. Qualified-order and customer metrics come from Raw sheets; actual sales come from Profit sheets. Both publish together.</p>{selected?.period_end&&<p>Selected Profit reporting cutoff: <strong>{String(selected.period_end)}</strong></p>}</section>
   <div className="qub-filterbar"><label>Month<select value={month||data?.month||''} onChange={e=>{setMonth(e.target.value);setDay('');setPage(1)}}>{(data?.months||[]).map(m=><option key={m} value={m}>{labelMonth(m)}</option>)}</select></label><label>Date<input type="date" min={month?`${month}-01`:undefined} max={month?`${month}-${new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()}`:undefined} value={day} onChange={e=>{setDay(e.target.value);setPage(1);setTab('daily')}}/></label><form onSubmit={e=>{e.preventDefault();setAppliedSearch(search.trim());setPage(1)}} className="qub-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search product name"/><button type="submit">Search</button></form></div>
   {selected?<>
    <div className="qub-kpis"><article><ShoppingCart/><span>Qualifying orders</span><strong>{fmt(selected.orders)}</strong></article><article><BarChart3/><span>Units sold</span><strong>{fmt(selected.units)}</strong></article><article><TrendingUp/><span>Actual Sale Amount</span><strong>{money(selected.net_line_value)}</strong></article><article><Users/><span>Identifiable customers</span><strong>{fmt(selected.identifiable_customers)}</strong></article></div>
    <section className="qub-card"><div className="qub-sectionhead"><div><h2>{labelMonth(data?.month||'')} · Customer analysis</h2><p>New and returning are based on prior qualifying orders in the uploaded history.</p></div></div><div className="qub-segments"><div><span>New customers</span><strong>{fmt(selected.new_customers)}</strong></div><div><span>Returning customers</span><strong>{fmt(selected.returning_customers)}</strong></div><div><span>Retained from prior month</span><strong>{fmt(selected.retained_previous_month)}</strong></div><div><span>Reactivated</span><strong>{fmt(selected.reactivated_customers)}</strong></div><div><span>Unresolved orders</span><strong>{fmt(selected.unresolved_customer_orders)}</strong></div></div><p className="qub-note"><ShieldCheck size={15}/> Corporate tagged: {fmt(selected.corporate_tagged_orders)} orders / {fmt(selected.corporate_identifiable_customers)} identifiable customers. Company indicated: {fmt(selected.company_indicated_orders)} orders. Wholesale promotion: {fmt(selected.wholesale_promotion_orders)} orders. These categories are not interchangeable.</p></section>
    <section className="qub-card">
      <div className="qub-sectionhead"><div><h2>Customer type & promotions · {labelMonth(data?.month||'')}</h2>
       <p>Each order has one customer type and one pricing category. New/returning is tracked separately.</p></div></div>
      <div className="qub-segments">
       <div><span>Regular / not verified</span><strong>{fmt(selected.regular_orders)}</strong></div>
       <div><span>UBL customers</span><strong>{fmt(selected.ubl_orders)}</strong></div>
       <div><span>Corporate customers</span><strong>{fmt(selected.corporate_orders)}</strong></div>
       <div><span>Needs type review</span><strong>{fmt(selected.review_orders)}</strong></div>
      </div>
      <div className="qub-segments" style={{marginTop:12}}>
       <div><span>No recorded discount</span><strong>{fmt(selected.no_discount_orders)}</strong></div>
       <div><span>Discounted (no coupon)</span><strong>{fmt(selected.discounted_orders)}</strong></div>
       <div><span>Couponed orders</span><strong>{fmt(selected.couponed_orders)}</strong></div>
       <div><span>Coupon with recorded saving</span><strong>{fmt(selected.coupon_discounted_orders)}</strong></div>
      </div>
      <p className="qub-note"><ShieldCheck size={15}/> Regular is inferred when there is no explicit segment. Company information alone needs review, not automatic corporate classification. No recorded discount does not prove that the shelf price was the full MRP.</p>
     </section>
    <section className="qub-card">
      <div className="qub-sectionhead"><div><h2>Order & customer deep dive</h2>
       <p>Filter customer type, pricing, and new/returning together. Download the exact selection for an Excel PivotTable. Personal contact details are excluded.</p></div>
       <button className="qub-btn" onClick={exportOrderFacts}><Download size={15}/> Customer/order CSV</button></div>
      <div className="qub-filterbar" style={{marginBottom:14}}>
       <label>Customer type<select value={customerType} onChange={e=>{setCustomerType(e.target.value);setOrderPage(1)}}>
        <option value="">All customer types</option><option value="Regular">Regular</option><option value="UBL">UBL</option><option value="Corporate">Corporate</option><option value="Review">Needs review</option>
       </select></label>
       <label>Order pricing<select value={pricingType} onChange={e=>{setPricingType(e.target.value);setOrderPage(1)}}>
        <option value="">All pricing</option><option value="No recorded discount">No recorded discount</option><option value="Discounted">Discounted</option><option value="Couponed">Couponed</option>
       </select></label>
       <label>Customer lifecycle<select value={lifecycle} onChange={e=>{setLifecycle(e.target.value);setOrderPage(1)}}>
        <option value="">All lifecycles</option><option value="New">First order</option><option value="Returning">Returning order</option><option value="Identity unresolved">Unresolved</option>
       </select></label>
      </div>
      <div className="qub-table-scroll"><table><thead><tr>
       <th>Order</th><th>Date</th><th>Customer key</th><th>Lifecycle</th><th>Customer type</th><th>Price status</th><th>Units</th><th>Order total</th>
      </tr></thead><tbody>{(data?.orderFacts||[]).map((r,i)=><tr key={`${r.order_id}-${i}`}>
       <td>{r.order_id}</td><td>{r.sale_date}</td><td><small>{r.customer_key||'Unresolved'}</small></td>
       <td>{r.customer_lifecycle}</td><td><strong>{r.customer_type}</strong><div><small>{r.customer_type_basis}</small></div></td>
       <td>{r.pricing_type}</td><td>{fmt(r.units)}</td><td>{money(r.order_total)}</td>
      </tr>)}{!data?.orderFacts?.length&&<tr><td colSpan={8} className="qub-empty">No orders in this selection</td></tr>}</tbody></table></div>
      <div className="qub-pagination"><span>{fmt(data?.orderTotal)} orders · Page {orderPage} of {Math.max(1,Math.ceil((data?.orderTotal||0)/50))}</span>
       <button className="qub-btn" disabled={orderPage<=1} onClick={()=>setOrderPage(p=>p-1)}>Previous</button>
       <button className="qub-btn" disabled={orderPage>=Math.max(1,Math.ceil((data?.orderTotal||0)/50))} onClick={()=>setOrderPage(p=>p+1)}>Next</button></div>
     </section>
    <section className="qub-card"><div className="qub-sectionhead"><div><h2>Daily sales for {labelMonth(data?.month||'')}</h2><p>Choose a date to investigate its individual product quantities.</p></div></div><div className="qub-table-scroll"><table><thead><tr><th>Date</th><th>Qualifying orders (Raw)</th><th>Units sold</th><th>Product keys</th><th>Actual Sale Amount</th><th>Corporate tagged orders</th></tr></thead><tbody>{(data?.daily||[]).map(r=><tr key={r.sale_date} className={r.sale_date===day?'qub-highlight':''} onClick={()=>{setDay(r.sale_date);setTab('daily');setPage(1)}}><td><button className="qub-day">{r.sale_date}</button></td><td>{fmt(r.orders)}</td><td>{fmt(r.units)}</td><td>{fmt(r.distinct_products)}</td><td>{money(r.net_line_value)}</td><td>{fmt(r.corporate_tagged_orders)}</td></tr>)}</tbody></table></div></section>
    <section className="qub-card"><div className="qub-sectionhead"><div><h2>{tab==='monthly'?'Monthly SKU/product sales':`Daily SKU/product sales · ${day||'Choose a date'}`}</h2><p>Source SKU is shown when provided; NAME: keys indicate product-name proxies.</p></div><div className="qub-head-actions"><button className="qub-btn" onClick={()=>{setTab('monthly');setPage(1)}} aria-pressed={tab==='monthly'}>Monthly</button><button className="qub-btn" onClick={()=>{setTab('daily');setPage(1)}} aria-pressed={tab==='daily'}>Selected date</button><button className="qub-btn" disabled={!count||tab==='daily'&&!day} onClick={download}><Download size={15}/> CSV</button></div></div><div className="qub-table-scroll"><table><thead><tr><th>Product</th><th>Product key / source SKU</th><th>Vendor</th><th>Order count unavailable</th><th>Units sold</th><th>Gross</th><th>Actual Sale Amount</th></tr></thead><tbody>{records.map((r,i)=><tr key={`${r.product_key}-${i}`}><td><strong>{r.product_name}</strong></td><td><small>{r.source_sku||r.product_key}</small></td><td>{r.vendor||'—'}</td><td>{fmt(r.orders)}</td><td><strong>{fmt(r.units)}</strong></td><td>{money(r.gross_sales)}</td><td>{money(r.net_sales)}</td></tr>)}{!records.length&&<tr><td colSpan={7} className="qub-empty">{loading?'Loading sales data…':tab==='daily'&&!day?'Select a date':'No imported results for this selection'}</td></tr>}</tbody></table></div><div className="qub-pagination"><span>{fmt(count)} products · Page {page} of {maxPage}</span><button className="qub-btn" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><button className="qub-btn" disabled={page>=maxPage} onClick={()=>setPage(p=>p+1)}>Next</button></div></section>
    <p className="qub-disclaimer">{data?.methodology}</p>
   </>:!loading?<div className="qub-card"><h2>No sales data imported yet</h2><p>Upload your historical sales Excel above. After processing, select any month to see daily quantities, SKU trends, and customer retention.</p></div>:<div className="qub-card">Loading…</div>}
  </>
 </div>;
}
// QUB_PROFIT_REPORTING_V1
// QUB_COMBINED_UPLOADER_V1

import Link from 'next/link';
import ShajgojPanel from '@/components/ShajgojPanel';
export default function ShajgojPage(){return <div className="page account-page-shell"><div className="page-head account-page-head"><div><span className="eyebrow">Sales &amp; Stock</span><h1>Shajgoj</h1><p>Current availability, cumulative demand, risk flags and historical performance in one commercial view.</p><p><Link href="/tertiary/shajgoj" style={{color:'#1d64c8',fontWeight:700}}>Open tertiary sales &amp; stock deep dive →</Link></p></div></div><ShajgojPanel/></div>}

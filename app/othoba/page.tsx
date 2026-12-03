import Link from 'next/link';
import OthobaPanel from '@/components/OthobaPanel';
export default function OthobaPage(){return <div className="page account-page-shell"><div className="page-head account-page-head"><div><span className="eyebrow">Sales &amp; Stock</span><h1>Othoba</h1><p>Availability, MTD sales, monthly history and a prioritized inventory/commercial action center.</p><p><Link href="/tertiary/othoba" style={{color:'#1d64c8',fontWeight:700}}>Open tertiary sales &amp; stock deep dive →</Link></p></div></div><OthobaPanel/></div>}

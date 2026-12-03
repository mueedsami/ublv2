import {notFound} from 'next/navigation';
import TertiarySalesPanel from '@/components/TertiarySalesPanel';
export default async function AccountTertiaryPage({params}:{params:Promise<{account:string}>}){
 const {account}=await params;if(account!=='othoba'&&account!=='shajgoj')notFound();
 return <TertiarySalesPanel account={account}/>;
}

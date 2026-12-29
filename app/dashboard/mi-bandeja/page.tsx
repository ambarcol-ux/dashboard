'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Inbox} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import MiBandeja from '@/components/MiBandeja';
import {useVerifiedAccess} from '@/components/VerifiedAccessProvider';
import {supabase} from '@/lib/supabase';
import styles from '../caja/caja.module.css';

export default function MiBandejaPage(){
 const readAccess=useVerifiedAccess(),router=useRouter();
 const [profile,setProfile]=useState<Record<string,unknown>|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;void readAccess().then(({profile})=>{if(live)setProfile(profile);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'No pudimos validar tu acceso.');});return()=>{live=false;};},[readAccess]);
 const logout=async()=>{await supabase.auth.signOut();document.cookie='sb-access-token=; path=/; max-age=0';router.replace('/login');};
 return <div className={styles.shell}><Sidebar user={profile} handleLogout={logout} activePage="dashboard"/><main className={styles.main}>
  <header className={styles.header}><div><Link href="/dashboard" className={styles.back}>Inicio / Mi bandeja</Link><h1><Inbox/> Mi bandeja</h1><p>Lo que depende de ti, con su plazo. 🟢 a tiempo · 🟡 vence hoy · 🔴 vencido. Si algo no depende de ti, pásalo a quien le toca explicando qué necesitas.</p></div></header>
  {error?<p role="alert" className={styles.error}>{error}</p>:profile?<MiBandeja admin={String(profile.rol||'').toLowerCase()==='admin'}/>:<p role="status" className={styles.empty}>Validando acceso…</p>}
 </main></div>;
}

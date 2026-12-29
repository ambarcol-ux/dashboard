'use client';
import {useEffect,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import {useVerifiedAccess} from '@/components/VerifiedAccessProvider';
import {supabase} from '@/lib/supabase';
import {usePermissions} from '@/lib/use-permissions';
import {panelAccess} from '@/lib/panel-access';
import {SALIDAS,SALIDAS_GASTOS,SALIDAS_DESCRIPCION} from '@/lib/salidas';
import styles from '@/app/dashboard/caja/caja.module.css';

export type ShellProfile={id:string;rol:string;sede_id:string|null;nombre:string|null};
type Page='clientes'|'promociones'|'proveedores'|'proveedores-pagos'|'proveedores-catalogo'|'aliados_directos'|'catalogo'|'correo'|'whatsapp'|'documentos'|'pipeline'|'aliados_publicaciones'|'estudio_contenido'|'historial'|'pagos_fijos'|'plan_ahorro'|'gastos'|'arreglos'|'bancos'|'compras-vestidos'|'nomina'|'contratos_laborales'|'ausencias'|'horarios';

/** Page frame for the suppliers module: verified profile, sidebar and header; optionally admin-only. */
export default function SupplierShell({activePage,crumb,title,icon,description,adminOnly,permiso,backHref='/dashboard',subTab,onSubTab,finanzas,children}:{activePage:Page;crumb:string;title:string;icon:ReactNode;description:string;adminOnly?:boolean;permiso?:string;backHref?:string;
  /** Gastos screen only: its current tab and how to change it, so its tabs live in the same bar. */subTab?:string;onSubTab?:(v:string)=>void;finanzas?:boolean;children:(profile:ShellProfile)=>ReactNode}){
 const readAccess=useVerifiedAccess(),router=useRouter();
 const [profile,setProfile]=useState<Record<string,unknown>|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;void readAccess().then(({profile})=>{if(live)setProfile(profile);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'No pudimos validar tu acceso.');});return()=>{live=false;};},[readAccess]);
 const logout=async()=>{await supabase.auth.signOut();document.cookie='sb-access-token=; path=/; max-age=0';router.replace('/login');};
 const rol=String(profile?.rol||'').toLowerCase();
 // adminOnly screens also open for roles with «permiso» in Accesos por perfil (e.g. stores managing their own suppliers).
 const permisos=usePermissions(profile?.id?String(profile.id):null),conPermiso=!!permiso&&!!permisos?.includes(permiso);
 const shell:ShellProfile|null=profile?{id:String(profile.id),rol,sede_id:(profile.sede_id as string|null)??null,nombre:(profile.nombre as string|null)??null}:null;
 const salidas=SALIDAS.some(x=>x.id===activePage)&&profile?SALIDAS.filter(x=>panelAccess(x.id,profile,null,permisos)):[];
 // «Salidas de dinero»: one bar, one level — Gastos' tabs (Entre sedes only for finance), then Pagos fijos and Proveedores.
 const enSalidas=salidas.length>1||(activePage==='gastos'&&!!onSubTab);
 const verSedes=activePage==='gastos'?!!finanzas:rol==='admin';
 const barra:{k:string;label:string;href:string;activo:boolean;onClick?:()=>void}[]=(salidas.length?salidas:SALIDAS.filter(x=>x.id==='gastos')).flatMap((x):{k:string;label:string;href:string;activo:boolean;onClick?:()=>void}[]=>x.id!=='gastos'?[{k:x.id,label:x.label,href:x.href,activo:x.id===activePage}]
  :SALIDAS_GASTOS.filter(t=>t.v!=='sedes'||verSedes).map(t=>({k:t.v,label:t.label,href:`/dashboard/gastos?v=${t.v}`,activo:activePage==='gastos'&&(subTab||'gastos')===t.v,onClick:activePage==='gastos'&&onSubTab?()=>onSubTab(t.v):undefined})));
 return <div className={styles.shell}><Sidebar user={profile} handleLogout={logout} activePage={activePage}/><main className={styles.main}>
  <header className={styles.header}><div><Link href={backHref} className={styles.back}>{backHref==='/dashboard'?crumb:`← ${crumb}`}</Link><h1>{icon} {enSalidas?'Salidas de dinero':title}</h1><p>{enSalidas?SALIDAS_DESCRIPCION:description}</p></div></header>
  {enSalidas&&<nav aria-label="Salidas de dinero" className="flex gap-2 mb-4 overflow-x-auto pb-1 -mx-1 px-1">{barra.map(x=>{const cls=`shrink-0 whitespace-nowrap px-4 py-2 rounded-xl text-sm font-black ${x.activo?'bg-rose-600 text-white':'border bg-white text-gray-700'}`;
   return x.onClick?<button key={x.k} type="button" onClick={x.onClick} aria-current={x.activo?'page':undefined} className={cls}>{x.label}</button>:<Link key={x.k} href={x.href} aria-current={x.activo?'page':undefined} className={cls}>{x.label}</Link>;})}</nav>}
  {error?<p role="alert" className={styles.error}>{error}</p>
   :!shell?<p role="status" className={styles.empty}>Validando acceso…</p>
   :adminOnly&&rol!=='admin'&&permiso&&permisos===null?<p role="status" className={styles.empty}>Validando acceso…</p>
   :adminOnly&&rol!=='admin'&&!conPermiso?<p role="alert" className={styles.error}>Esta pantalla es solo para administración.</p>
   :children(shell)}
 </main></div>;
}

export async function openSupplierFile(bucket:'documentos_proveedores'|'comprobantes_proveedores',path:string){
 const {data,error}=await supabase.storage.from(bucket).createSignedUrl(path,300);
 if(error||!data?.signedUrl)throw Error('No se pudo abrir el archivo.');
 window.open(data.signedUrl,'_blank','noopener');
}

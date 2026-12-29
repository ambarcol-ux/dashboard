'use client';
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';

type Sastre={id:string;nombre:string;correo:string|null;acceso:boolean};

/** Adaptaciones › Acceso de la sastre al portal: the store leader or franchisee creates the portal login of their own seamstresses. */
export default function SastreAcceso(){
 const [lista,setLista]=useState<Sastre[]>([]),[correo,setCorreo]=useState<Record<string,string>>({}),[clave,setClave]=useState<{nombre:string;correo:string;password:string}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const token=async()=>(await supabase.auth.getSession()).data.session?.access_token||'';
 const cargar=async()=>{const r=await fetch('/api/proveedores/usuario',{headers:{Authorization:`Bearer ${await token()}`},cache:'no-store'});const d=await r.json().catch(()=>({}));if(r.ok)setLista(d.sastres||[]);};
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const crear=async(s:Sastre)=>{
  const c=(s.correo||correo[s.id]||'').trim();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c))return setError(`Escribe el correo de ${s.nombre}.`);
  if(!confirm(`¿Crear el acceso al portal para ${s.nombre} con el correo ${c}?`))return;
  setBusy(true);setError('');
  const r=await fetch('/api/proveedores/usuario',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${await token()}`},body:JSON.stringify({proveedor_id:s.id,correo:c})});
  const d=await r.json().catch(()=>({}));setBusy(false);
  if(!r.ok)return setError(d.error||'No se pudo crear el acceso.');
  setClave({nombre:s.nombre,correo:c,password:d.password});void cargar();
 };
 const sin=lista.filter(s=>!s.acceso);
 if(!sin.length&&!clave)return null;
 return <section className="bg-white rounded-2xl border border-violet-100 p-4 space-y-2">
  <h2 className="text-sm font-black text-violet-700">🔑 Acceso de la sastre al portal</h2>
  <p className="text-xs text-gray-500">Con su acceso, la sastre ve en su celular las medidas firmadas por la clienta (erp.ambarcouture.com/proveedor › Mis arreglos), sus pagos y firma sus cuentas de cobro.</p>
  {error&&<p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
  {clave&&<p className="text-xs bg-emerald-50 text-emerald-800 rounded-xl p-3">Acceso creado para <b>{clave.nombre}</b>. Compártele: usuario <b>{clave.correo}</b>, contraseña temporal <b>{clave.password}</b>. Entra por erp.ambarcouture.com/login y puede cambiarla con «¿Olvidaste tu contraseña?». Esta contraseña no se vuelve a mostrar.</p>}
  <ul className="space-y-1.5">{sin.map(s=><li key={s.id} className="flex flex-wrap items-center gap-2 text-xs">
   <b>{s.nombre}</b>
   {s.correo?<span className="text-gray-500">{s.correo}</span>:<input value={correo[s.id]||''} onChange={e=>setCorreo({...correo,[s.id]:e.target.value})} placeholder="Correo de la sastre" className="border rounded-lg px-2 py-1"/>}
   <button type="button" disabled={busy} onClick={()=>void crear(s)} className="ml-auto px-3 py-1 rounded-xl bg-violet-600 text-white font-black">Crear acceso</button></li>)}</ul>
 </section>;
}

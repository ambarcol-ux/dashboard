'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';
import {clearBandeja,loadBandeja,venceTexto,type Bandeja,type Pendiente} from '@/lib/mi-bandeja';

const COLOR={rojo:'border-red-300 bg-red-50',amarillo:'border-amber-300 bg-amber-50',verde:'border-emerald-200 bg-white'};
const DOT={rojo:'🔴',amarillo:'🟡',verde:'🟢'};
type Fila={usuario_id:string|null;nombre:string;total:number;rojos:number;vencidos_48:number};
type Resp={id:string;funcion:string;sede_id:string|null;usuario_id:string};

/** Her items with owner, due time and «No depende de mí»; administration also sees the board per person and edits who answers for what. */
export default function MiBandeja({admin}:{admin:boolean}){
 const [b,setB]=useState<Bandeja|null>(null),[pasar,setPasar]=useState<Pendiente|null>(null),[a,setA]=useState(''),[motivo,setMotivo]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{clearBandeja();setB(await loadBandeja(true));},[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const reasignar=async()=>{
  if(!pasar)return;setBusy(true);const {error}=await supabase.rpc('pendiente_reasignar',{p_clave:pasar.clave,p_a_usuario:a,p_motivo:motivo});setBusy(false);
  if(error){toast.error(error.message);return;}
  toast.success('Listo: el pendiente pasó a la otra persona con tu explicación.');setPasar(null);setA('');setMotivo('');void load();
 };
 const items=b?.items||[];
 return <div className="space-y-6">
  {b?.bloquea&&<p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-bold text-red-800">Tienes pendientes vencidos hace más de 48 horas. Mientras los resuelves puedes vender y atender clientas; los demás módulos se abren cuando estés al día.</p>}
  {!b?<p role="status" className="text-sm text-gray-500">Cargando tus pendientes…</p>:!items.length?<p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-bold text-emerald-800">🎉 Estás al día: no tienes pendientes.</p>:
  <ul className="space-y-2">{items.map(i=><li key={i.clave} className={`rounded-xl border p-3 ${COLOR[i.estado]}`}>
   <div className="flex flex-wrap items-start justify-between gap-2">
    <div><p className="font-black text-gray-900">{DOT[i.estado]} {i.tipo} · {i.titulo}</p>
     <p className="text-xs text-gray-600">{i.funcion}{i.sede?` · ${i.sede}`:''}{i.detalle?` · ${i.detalle}`:''}</p>
     <p className={`text-xs font-bold ${i.estado==='rojo'?'text-red-700':i.estado==='amarillo'?'text-amber-700':'text-emerald-700'}`}>{venceTexto(i.vence_at)}</p>
     {i.reasignado&&<p className="text-xs text-gray-600">Te lo pasaron: «{i.reasignado}»</p>}</div>
    <div className="flex gap-2">{i.href&&<Link href={i.href} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-black text-white">Resolver</Link>}
     <button onClick={()=>{setPasar(i);setA('');setMotivo('');}} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-black text-gray-700">No depende de mí</button></div>
   </div>
   {pasar?.clave===i.clave&&<div className="mt-2 flex flex-wrap gap-2">
    <select value={a} onChange={e=>setA(e.target.value)} className="rounded border px-2 py-1 text-sm"><option value="">¿A quién le toca?</option>{(b.personas||[]).map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
    <input value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Qué necesitas de esa persona" className="flex-1 min-w-[180px] rounded border px-2 py-1 text-sm"/>
    <button disabled={busy||!a||!motivo.trim()} onClick={()=>void reasignar()} className="rounded bg-gray-900 px-3 py-1 text-sm font-bold text-white disabled:opacity-50">Pasar</button>
    <button onClick={()=>setPasar(null)} className="text-sm text-gray-500">Cancelar</button></div>}
  </li>)}</ul>}
  {admin&&<Administracion/>}
 </div>;
}

function Administracion(){
 const [tablero,setTablero]=useState<Fila[]>([]),[resp,setResp]=useState<Resp[]>([]),[funciones,setFunciones]=useState<{funcion:string;nombre:string;plazo_horas:number}[]>([]);
 const [sedes,setSedes]=useState<{id:string;nombre:string}[]>([]),[personas,setPersonas]=useState<{id:string;nombre:string}[]>([]);
 const load=useCallback(async()=>{
  const [t,r,f,s,p]=await Promise.all([supabase.rpc('pendientes_tablero'),supabase.from('pendientes_responsables').select('id,funcion,sede_id,usuario_id'),
   supabase.from('pendientes_funciones').select('funcion,nombre,plazo_horas').eq('activo',true).order('orden'),supabase.from('sedes').select('id,nombre').eq('activo',true).order('nombre'),
   supabase.from('profiles').select('id,nombre').eq('activo',true).neq('rol','proveedor').order('nombre')]);
  setTablero((t.data||[]) as Fila[]);setResp((r.data||[]) as Resp[]);setFunciones(f.data||[]);setSedes(s.data||[]);setPersonas((p.data||[]) as {id:string;nombre:string}[]);
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const asignar=async(funcion:string,sede:string|null,usuario:string)=>{
  const actual=resp.find(r=>r.funcion===funcion&&r.sede_id===sede);
  const {error}=!usuario?(actual?await supabase.from('pendientes_responsables').delete().eq('id',actual.id):{error:null})
   :actual?await supabase.from('pendientes_responsables').update({usuario_id:usuario}).eq('id',actual.id)
   :await supabase.from('pendientes_responsables').insert({funcion,sede_id:sede,usuario_id:usuario});
  if(error){toast.error(error.message);return;}toast.success('Responsable guardado.');void load();
 };
 const plazo=async(funcion:string,horas:number)=>{
  const {error}=await supabase.from('pendientes_funciones').update({plazo_horas:horas}).eq('funcion',funcion);
  if(error)toast.error(error.message);else{toast.success('Plazo guardado.');void load();}
 };
 return <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4">
  <h2 className="font-black text-gray-900">Pendientes por persona</h2>
  <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th>Persona</th><th>Total</th><th>Vencidos</th><th>+48 h</th></tr></thead>
   <tbody>{tablero.map(f=><tr key={f.usuario_id||'x'} className="border-t"><td className="py-1 font-bold">{f.nombre}</td><td>{f.total}</td><td className={f.rojos?'font-black text-red-700':''}>{f.rojos}</td><td className={f.vencidos_48?'font-black text-red-700':''}>{f.vencidos_48}</td></tr>)}</tbody></table>
  <h2 className="font-black text-gray-900">Quién responde por qué</h2>
  <p className="text-xs text-gray-500">«Todas» aplica a las sedes que no tienen un responsable propio. Si alguien sale de la empresa, cámbialo aquí y sus pendientes pasan solos a la nueva persona.</p>
  <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th>Función · plazo</th><th>Todas</th>{sedes.map(s=><th key={s.id}>{s.nombre}</th>)}</tr></thead>
   <tbody>{funciones.map(f=><tr key={f.funcion} className="border-t align-top"><td className="py-1"><p className="font-bold">{f.nombre}</p>
     <select value={f.plazo_horas} onChange={e=>void plazo(f.funcion,Number(e.target.value))} className="rounded border px-1 text-xs">{[...new Set([24,48,72,120,168,f.plazo_horas])].sort((x,y)=>x-y).map(h=><option key={h} value={h}>{h<48?`${h} h`:`${h/24} días`}</option>)}</select></td>
    {[null,...sedes.map(s=>s.id)].map(sede=><td key={sede||'todas'} className="py-1">
     <select value={resp.find(r=>r.funcion===f.funcion&&r.sede_id===sede)?.usuario_id||''} onChange={e=>void asignar(f.funcion,sede,e.target.value)} className="max-w-[150px] rounded border px-1 text-xs">
      <option value="">—</option>{personas.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></td>)}</tr>)}</tbody></table></div>
  <p className="text-xs text-gray-500">Fechas de cada fase y el correo que recibe las escalas: Configuración › Parámetros.</p>
 </section>;
}

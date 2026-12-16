'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {supabase} from '@/lib/supabase';

type Alerta={empleado_id:string;nombre:string;sede:string;tipo:'contrato_fin'|'periodo_prueba';fecha:string;dias:number};
const KEY='avisos-contratos-pospuestos';
const SNOOZE_MS=4*3600000;

/** Pop-up of Contratos laborales (administration and accounting): contracts ending within 45 days or already past their end, and
 *  trial periods ending within 15 days. Can be hidden for 4 hours; not shown inside Contratos laborales. */
export default function ContractsAlert(){
 const path=usePathname();
 const [lista,setLista]=useState<Alerta[]>([]),[hasta,setHasta]=useState(()=>{try{return Number(localStorage.getItem(KEY)||0);}catch{return 0;}}),[abierto,setAbierto]=useState(false),[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{
  let live=true;
  const load=()=>void supabase.rpc('rrhh_alertas').then(({data})=>{if(live){setLista((data||[]) as Alerta[]);setNow(Date.now());}});
  load();const t=setInterval(load,1800000);return()=>{live=false;clearInterval(t);};
 },[]);
 if(!lista.length||hasta>now||path?.startsWith('/dashboard/contratos-laborales'))return null;
 const urgentes=lista.filter(a=>a.tipo==='contrato_fin'&&a.dias<=30).length;
 const posponer=()=>{const v=Date.now()+SNOOZE_MS;try{localStorage.setItem(KEY,String(v));}catch{}setHasta(v);setAbierto(false);};
 const texto=(a:Alerta)=>a.tipo==='periodo_prueba'?`Periodo de prueba termina en ${a.dias} días`:a.dias<0?`Contrato vencido hace ${-a.dias} días`:a.dias===0?'Contrato vence hoy':`Contrato vence en ${a.dias} días`;
 return <div className="w-full">
  {abierto&&<div className="mb-2 max-h-[55vh] overflow-y-auto space-y-2 rounded-2xl">
   {lista.map(a=><div key={a.empleado_id+a.tipo} className={`rounded-2xl border bg-white p-3 shadow-xl ${a.tipo==='contrato_fin'&&a.dias<=30?'border-red-400':'border-amber-300'}`}>
    <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{a.sede}</p>
    <p className="font-black text-gray-900 text-sm mt-0.5">{a.nombre}</p>
    <p className={`text-xs font-bold ${a.tipo==='contrato_fin'&&a.dias<=30?'text-red-700':'text-amber-700'}`}>{texto(a)} · {a.fecha.split('-').reverse().join('/')}</p>
   </div>)}
   <div className="flex gap-2"><Link href="/dashboard/contratos-laborales" onClick={()=>setAbierto(false)} className="flex-1 block text-center text-xs font-black text-red-700 bg-white rounded-xl py-2 shadow">Ver contratos</Link>
    <button type="button" onClick={posponer} className="text-xs font-black text-gray-600 bg-white rounded-xl px-3 py-2 shadow">Más tarde</button></div>
  </div>}
  <button type="button" onClick={()=>setAbierto(v=>!v)} aria-expanded={abierto}
   className={`rounded-full ${urgentes?'bg-red-600':'bg-amber-500'} text-white pl-3 pr-4 py-2 shadow-xl text-xs font-black flex items-center gap-2`}>
   <span>📄</span><span>{lista.length} {lista.length===1?'contrato por revisar':'contratos por revisar'}</span><span aria-hidden>{abierto?'▾':'▴'}</span>
  </button>
 </div>;
}

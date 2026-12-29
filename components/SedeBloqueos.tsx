'use client';
import {useState} from 'react';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';

type Sede={id:string;nombre:string;bloqueos_pausa_hasta?:string|null;bloqueos_pausa_motivo?:string|null};

/** Administration pauses the novelty blocks of a store (up to 72 h) with a reason; it is kept in the store history. */
export default function SedeBloqueos({sede,onSaved}:{sede:Sede;onSaved:()=>void}){
 const [horas,setHoras]=useState('24'),[motivo,setMotivo]=useState(''),[busy,setBusy]=useState(false);
 const [ahora]=useState(()=>Date.now());
 const activa=!!sede.bloqueos_pausa_hasta&&Date.parse(sede.bloqueos_pausa_hasta)>ahora;
 const guardar=async(h:number)=>{
  setBusy(true);const {error}=await supabase.rpc('bloqueos_pausar',{p_sede:sede.id,p_horas:h,p_motivo:motivo.trim()});setBusy(false);
  if(error){toast.error(error.message);return;}
  toast.success(h?`Bloqueos de ${sede.nombre} pausados ${h} horas.`:`Bloqueos de ${sede.nombre} activos de nuevo.`);setMotivo('');onSaved();
 };
 return <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 space-y-1">
  <p className="font-bold">Bloqueos por novedades</p>
  {activa?<><p>Pausados hasta {new Date(sede.bloqueos_pausa_hasta!).toLocaleString('es-CO',{timeZone:'America/Bogota'})}. Motivo: {sede.bloqueos_pausa_motivo}</p>
   <button disabled={busy} onClick={()=>void guardar(0)} className="px-2 py-1 rounded bg-amber-700 text-white font-bold">Reactivar ya</button></>
  :<div className="flex flex-wrap gap-1 items-center">
   <select value={horas} onChange={e=>setHoras(e.target.value)} className="border rounded px-1 py-0.5"><option value="12">12 h</option><option value="24">24 h</option><option value="48">48 h</option><option value="72">72 h</option></select>
   <input value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Motivo de la pausa" className="border rounded px-1 py-0.5 flex-1 min-w-[140px]"/>
   <button disabled={busy||!motivo.trim()} onClick={()=>void guardar(Number(horas))} className="px-2 py-1 rounded bg-amber-700 text-white font-bold disabled:opacity-50">Pausar</button></div>}
 </div>;
}

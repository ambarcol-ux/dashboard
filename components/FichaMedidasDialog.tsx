'use client';
import {useEffect,useState} from 'react';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';
import {CAMPOS_MEDIDAS,hacerMedida,medidaValida,type FichaMedidas,type Medidas} from '@/lib/medidas-ficha';

const COLOR:Record<string,string>={'Por aceptar':'bg-amber-100 text-amber-800','Aceptada':'bg-emerald-100 text-emerald-800','Corrección':'bg-orange-100 text-orange-800','Rechazada':'bg-rose-100 text-rose-800'};

/** Ficha de medidas en la cita de medidas (cláusula SÉPTIMA): la asesora anota las medidas del vestido y de la clienta;
 *  la clienta las acepta con firma en la tablet (o por el enlace de WhatsApp), pide corrección o las rechaza. Sin aceptación no hay arreglo. */
export default function FichaMedidasDialog({contrato,numero,onClose}:{contrato:string;numero:string;onClose:()=>void}){
 const [f,setF]=useState<FichaMedidas|null>(null),[vestido,setVestido]=useState<Medidas>({}),[clienta,setClienta]=useState<Medidas>({}),[notas,setNotas]=useState(''),[busy,setBusy]=useState(false),[cargando,setCargando]=useState(true);
 const cargar=async()=>{
  const {data,error}=await supabase.from('contrato_ficha_medidas').select('contrato_id,token,vestido,clienta,notas,estado,decision_nota,nombre_firma,decision_at').eq('contrato_id',contrato).maybeSingle();
  if(error)toast.error(error.message);
  const d=data as FichaMedidas|null;setF(d);setVestido(d?.vestido||{});setClienta(d?.clienta||{});setNotas(d?.notas||'');setCargando(false);
 };
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[contrato]);// eslint-disable-line react-hooks/exhaustive-deps
 const guardar=async()=>{
  const llenas=CAMPOS_MEDIDAS.filter(c=>clienta[c.k]?.trim());
  if(!llenas.length)return toast.error('Anota al menos una medida de la clienta.');
  if([...Object.values(vestido),...Object.values(clienta)].some(v=>!medidaValida(v)))return toast.error('Revisa las medidas: van en centímetros (entre 10 y 250).');
  setBusy(true);
  const {error}=await supabase.from('contrato_ficha_medidas').upsert({contrato_id:contrato,vestido,clienta,notas:notas.trim()||null},{onConflict:'contrato_id'});
  setBusy(false);
  if(error)return toast.error(error.message);
  toast.success('Ficha guardada. Ahora la clienta la revisa y firma.');await cargar();
 };
 const enlace=f?`${window.location.origin}/medidas/${f.token}`:'';
 const cambio=!!f&&(JSON.stringify(vestido)!==JSON.stringify(f.vestido||{})||JSON.stringify(clienta)!==JSON.stringify(f.clienta||{})||(notas.trim()||null)!==(f.notas||null));
 const celda=(set:typeof setVestido,m:Medidas,k:string)=><input inputMode="decimal" value={m[k]||''} onChange={e=>set({...m,[k]:e.target.value})} className="w-20 border rounded-lg p-2 text-sm text-center" placeholder="cm"/>;
 return <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}><div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4" onClick={e=>e.stopPropagation()}>
  <div className="flex justify-between items-start gap-3"><div><h2 className="text-xl font-black">📏 Ficha de medidas · {numero}</h2>
   <p className="text-xs text-gray-500">Mide el vestido tal como está hoy y a la clienta. La sastre solo recibe el arreglo cuando la clienta acepta.</p></div>
   {f&&<span className={`text-xs font-black px-3 py-1 rounded-full ${COLOR[f.estado]}`}>{f.estado}</span>}</div>
  {cargando?<p className="text-sm text-gray-500">Cargando…</p>:<>
   <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="pb-2">Medida</th><th className="pb-2">Vestido hoy</th><th className="pb-2">Clienta</th><th className="pb-2">Ajuste</th></tr></thead>
    <tbody>{CAMPOS_MEDIDAS.map(c=><tr key={c.k} className="border-t"><td className="py-2 font-bold">{c.l}</td><td className="py-2">{celda(setVestido,vestido,c.k)}</td><td className="py-2">{celda(setClienta,clienta,c.k)}</td><td className="py-2 font-bold text-rose-700">{hacerMedida(c.k,vestido[c.k],clienta[c.k])}</td></tr>)}</tbody></table>
   <textarea value={notas} onChange={e=>setNotas(e.target.value)} rows={2} placeholder="Indicaciones de la clienta (ej.: sin cola, más entallado en la cintura, mangas)" className="w-full border rounded-xl p-3 text-sm"/>
   {f&&f.estado!=='Por aceptar'&&f.decision_nota&&<p className="text-sm bg-orange-50 text-orange-800 rounded-xl p-3"><b>La clienta dijo:</b> «{f.decision_nota}». Corrige la ficha y guárdala: se le vuelve a pedir que la acepte.</p>}
   {f?.estado==='Aceptada'&&!cambio&&<p className="text-sm bg-emerald-50 text-emerald-800 rounded-xl p-3">Aceptada y firmada por {f.nombre_firma} el {new Date(f.decision_at!).toLocaleString('es-CO')}. Si cambias una medida, la clienta debe aceptarla de nuevo.</p>}
   <div className="flex flex-wrap gap-2">
    <button disabled={busy} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-black text-sm">{f?'Guardar cambios':'Guardar ficha'}</button>
    {f&&f.estado==='Por aceptar'&&!cambio&&<>
     <a href={enlace} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-black text-sm">✍️ Que la clienta firme aquí</a>
     <button onClick={()=>{void navigator.clipboard.writeText(enlace);toast.success('Enlace copiado.');}} className="px-4 py-2 rounded-xl bg-gray-100 font-bold text-sm">Copiar enlace</button></>}
    <button onClick={onClose} className="px-4 py-2 rounded-xl bg-gray-100 font-bold text-sm ml-auto">Cerrar</button>
   </div>
   {f?.estado==='Por aceptar'&&<p className="text-xs text-gray-500">Si la clienta se va sin firmar, a los 15 minutos le llega el enlace por WhatsApp.</p>}
  </>}
 </div></div>;
}

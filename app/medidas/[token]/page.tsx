'use client';
import {useEffect,useRef,useState} from 'react';
import {useParams} from 'next/navigation';
import SignatureCanvas from 'react-signature-canvas';
import {Loader2,CheckCircle,AlertCircle} from 'lucide-react';
import {CAMPOS_MEDIDAS,hacerMedida,type Medidas} from '@/lib/medidas-ficha';

type Ficha={estado:string;vestido:Medidas;clienta:Medidas;notas:string|null;decision_nota:string|null;nombre_firma:string|null;decision_at:string|null;
 contrato:string;clienta_nombre:string;quinceanera:string|null;evento:string|null;prueba_final:string|null;sede:string};
const dia=(d:string|null)=>d?new Date(`${d.slice(0,10)}T12:00:00`).toLocaleDateString('es-CO',{day:'numeric',month:'long'}):'—';

/** Ficha de medidas: la clienta revisa sus medidas y las acepta con firma, pide corrección o las rechaza (cláusula SÉPTIMA). */
export default function MedidasPage(){
 const {token}=useParams<{token:string}>();
 const [f,setF]=useState<Ficha|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[modo,setModo]=useState<''|'Corrección'|'Rechazada'>(''),[nota,setNota]=useState(''),[nombre,setNombre]=useState('');
 const sig=useRef<SignatureCanvas>(null);
 const cargar=async()=>{const r=await fetch(`/api/medidas/${token}`,{cache:'no-store'});const d=await r.json();if(!r.ok)setError(d.error||'No se pudo abrir la ficha.');else setF(d);};
 useEffect(()=>{void cargar();},[token]);// eslint-disable-line react-hooks/exhaustive-deps
 const enviar=async(decision:string)=>{
  setError('');
  if(decision==='Aceptada'&&sig.current?.isEmpty())return setError('Firma en el recuadro para aceptar.');
  setBusy(true);
  try{const r=await fetch(`/api/medidas/${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision,nota,nombre,firma:decision==='Aceptada'?sig.current!.getTrimmedCanvas().toDataURL('image/png'):null})});
   const d=await r.json();if(!r.ok)throw Error(d.error||'No se pudo guardar.');await cargar();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 if(!f&&!error)return <main className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-rose-600"/></main>;
 if(!f)return <main className="min-h-screen flex items-center justify-center p-6"><p className="font-bold text-rose-700 flex gap-2"><AlertCircle/>{error}</p></main>;
 return <main className="min-h-screen bg-gray-50 p-4 sm:p-8"><div className="max-w-2xl mx-auto space-y-4">
  <div className="bg-white rounded-3xl border p-6 space-y-1">
   <p className="text-xs font-black tracking-[.2em] text-amber-700">ÁMBAR COUTURE · {f.sede.toUpperCase()}</p>
   <h1 className="text-2xl font-black">Tus medidas para el ajuste</h1>
   <p className="text-sm text-gray-600">Hola {f.clienta_nombre||'hola'} 💛 Contrato <b>{f.contrato}</b>{f.quinceanera?` · ${f.quinceanera}`:''} · evento el <b>{dia(f.evento)}</b>{f.prueba_final?` · prueba final el ${dia(f.prueba_final)}`:''}.</p>
   <p className="text-sm text-gray-600">Revisa con calma: el vestido se ajusta con estas medidas.</p>
  </div>
  <div className="bg-white rounded-3xl border p-6 overflow-x-auto">
   <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="pb-2">Medida</th><th className="pb-2">Vestido hoy</th><th className="pb-2">Tu medida</th><th className="pb-2">Ajuste</th></tr></thead>
    <tbody>{CAMPOS_MEDIDAS.filter(c=>f.vestido[c.k]||f.clienta[c.k]).map(c=><tr key={c.k} className="border-t"><td className="py-2 font-bold">{c.l}</td><td className="py-2">{f.vestido[c.k]||'—'} cm</td><td className="py-2">{f.clienta[c.k]||'—'} cm</td><td className="py-2 font-bold text-rose-700">{hacerMedida(c.k,f.vestido[c.k],f.clienta[c.k])||'—'}</td></tr>)}</tbody></table>
   {f.notas&&<p className="mt-3 text-sm"><b>Indicaciones:</b> {f.notas}</p>}
  </div>
  {error&&<p role="alert" className="bg-rose-50 text-rose-700 font-bold text-sm rounded-2xl p-4">{error}</p>}
  {f.estado!=='Por aceptar'?<div className="bg-white rounded-3xl border p-6">
   {f.estado==='Aceptada'?<p className="font-bold text-emerald-700 flex gap-2"><CheckCircle/>Aceptaste tus medidas ({f.nombre_firma}). El ajuste se hace con ellas; te esperamos en tu prueba final.</p>
    :<p className="font-bold text-amber-700 flex gap-2"><AlertCircle/>{f.estado==='Corrección'?'Pediste una corrección':'Rechazaste las medidas'}: «{f.decision_nota}». Tu asesora te contacta para revisarlas.</p>}
  </div>:<div className="bg-white rounded-3xl border p-6 space-y-3">
   <p className="text-sm text-gray-600">Al aceptar confirmas que estas son tus medidas y autorizas el ajuste con ellas, según la cláusula SÉPTIMA de tu contrato. Si algo no está bien, pide la corrección antes de aceptar.</p>
   {!modo&&<>
    <input value={nombre} onChange={e=>setNombre(e.target.value)} placeholder="Tu nombre completo" className="w-full border rounded-xl p-3 text-sm"/>
    <div className="border rounded-xl bg-gray-50"><SignatureCanvas ref={sig} canvasProps={{className:'w-full h-40'}}/></div>
    <div className="flex flex-wrap gap-2">
     <button disabled={busy} onClick={()=>void enviar('Aceptada')} className="px-4 py-3 rounded-xl bg-emerald-600 text-white font-black text-sm">✅ Acepto mis medidas</button>
     <button disabled={busy} onClick={()=>sig.current?.clear()} className="px-4 py-3 rounded-xl bg-gray-100 font-bold text-sm">Borrar firma</button>
     <button disabled={busy} onClick={()=>setModo('Corrección')} className="px-4 py-3 rounded-xl bg-amber-100 text-amber-800 font-black text-sm">✏️ Corregir</button>
     <button disabled={busy} onClick={()=>setModo('Rechazada')} className="px-4 py-3 rounded-xl bg-rose-100 text-rose-800 font-black text-sm">❌ Rechazo</button>
    </div></>}
   {modo&&<>
    <textarea value={nota} onChange={e=>setNota(e.target.value)} rows={3} placeholder={modo==='Corrección'?'¿Qué medida está mal y cuánto debería ser? (ej.: cintura 70, no 68)':'¿Por qué no estás de acuerdo?'} className="w-full border rounded-xl p-3 text-sm"/>
    <div className="flex gap-2"><button disabled={busy} onClick={()=>void enviar(modo)} className="px-4 py-3 rounded-xl bg-rose-600 text-white font-black text-sm">Enviar</button><button onClick={()=>setModo('')} className="px-4 py-3 rounded-xl bg-gray-100 font-bold text-sm">Volver</button></div></>}
  </div>}
 </div></main>;
}

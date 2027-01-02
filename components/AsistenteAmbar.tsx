'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {supabase} from '@/lib/supabase';
import PaymentSupportUpload from '@/components/PaymentSupportUpload';
import type {UploadedSupport} from '@/lib/payment-support';
import {cashReceiptPath} from '@/lib/cash';
import {clearBandeja,loadBandeja} from '@/lib/mi-bandeja';
import type {Campo,Respuesta,Tarjeta} from '@/lib/asistente';

/** Asistente Ámbar (orden del dueño, 01/01/2027): floating button on every ERP screen of the team. It answers doubts with the manual,
 *  reads data and prepares actions that run only when the person confirms the card. No AI call until she writes something. */
type Msg={de:'yo'|'ia';r?:Respuesta;texto?:string;error?:string;hecho?:boolean};
const SUGERENCIAS:[RegExp,string[]][]=[
 [/^\/dashboard\/caja/,['¿Por qué no me cuadra la caja de hoy?','Registrar un gasto','Corregir un movimiento']],
 [/^\/dashboard\/pago\/|^\/contratos\//,['¿Cuánto debe este contrato?','Registrar un abono','Corregir el depósito']],
 [/^\/dashboard\/primeras-citas/,['¿Qué citas tengo hoy y mañana?','Registrar el resultado de una llamada','¿Cómo registro una vitrina?']],
 [/^\/admin\/inventory|^\/disponibilidad/,['¿Qué vestidos no se han movido?','¿Está libre el vestido 1390 el 15 de marzo?','¿Cómo traslado un vestido?']],
 [/./,['¿Qué tengo pendiente?','¿Qué citas tengo hoy y mañana?','¿Qué vestidos no se han movido?']],
];
let manual:Promise<typeof import('@/app/dashboard/manuales/datos')>|null=null;
const pasajes=async(q:string)=>{try{manual??=import('@/app/dashboard/manuales/datos');return (await manual).pasajesParaIA(q);}catch{return [];}};
const token=async()=>(await supabase.auth.getSession()).data.session?.access_token||'';
async function llamar(body:unknown){
 const res=await fetch('/api/asistente',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${await token()}`},body:JSON.stringify(body)});
 const d=await res.json().catch(()=>({})) as Respuesta&{error?:string};
 if(!res.ok||d.error)throw Error(d.error||'No pude responder ahora.');
 return d;
}
/** **bold**, line breaks and «- » lists, without HTML from the server. */
function Texto({t}:{t:string}){
 return <div className="space-y-1">{t.split('\n').map((l,i)=>{const lista=l.startsWith('- ');const partes=(lista?l.slice(2):l).split(/\*\*/);
  return <p key={i} className={lista?'pl-3 -indent-3':''}>{lista?'• ':''}{partes.map((p,j)=>j%2?<b key={j}>{p}</b>:<span key={j}>{p}</span>)}</p>;})}</div>;
}

function TarjetaAccion({t,onHecho}:{t:Tarjeta;onHecho:(texto:string)=>void}){
 const [v,setV]=useState<Record<string,unknown>>(()=>Object.fromEntries(t.campos.map(c=>[c.k,c.valor??''])));
 const [soportes,setSoportes]=useState<UploadedSupport[]>([]),[subiendo,setSubiendo]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[hecho,setHecho]=useState(false);
 const sede=String(t.datos.sede||'');
 const set=(k:string,x:unknown)=>setV(o=>({...o,[k]:x}));
 const subirComprobante=async(f:File|undefined)=>{if(!f)return;setError('');setSubiendo(true);
  try{if(f.size>10*1024*1024)throw Error('El comprobante supera 10 MB.');const path=cashReceiptPath(sede,String(v.fecha||''),crypto.randomUUID(),f.type);
   const {error:e}=await supabase.storage.from('comprobantes_caja').upload(path,f,{upsert:false});if(e)throw Error('No se pudo subir el comprobante.');set('comprobante',path);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo subir.');}finally{setSubiendo(false);}};
 const confirmar=async()=>{setError('');
  const falta=t.campos.find(c=>c.requerido&&(c.tipo==='soporte'?!soportes.length:!String(v[c.k]??'').trim()));
  if(falta){setError(`Falta: ${falta.label}.`);return;}
  setBusy(true);
  try{const r=await llamar({confirmar:{accion:t.accion,datos:t.datos,valores:{...v,soportes}}});clearBandeja();setHecho(true);onHecho(r.texto);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo hacer.');}finally{setBusy(false);}};
 const input='w-full rounded-lg border border-gray-300 px-2 py-1.5 text-base sm:text-sm';
 const campo=(c:Campo)=>{
  if(c.tipo==='soporte')return <PaymentSupportUpload key={c.k} sedeId={sede||null} value={soportes} onChange={setSoportes} onBusyChange={setSubiendo} title={c.label} help={c.ayuda}/>;
  if(c.tipo==='comprobante')return <label key={c.k} className="block text-xs font-bold text-gray-600">{c.label}<input type="file" accept="image/*,application/pdf" disabled={subiendo||!v.fecha} className="mt-1 block text-xs" onChange={e=>void subirComprobante(e.target.files?.[0])}/>{v.comprobante?<span className="text-emerald-700">✓ Comprobante adjunto</span>:subiendo?'Subiendo…':null}</label>;
  if(c.tipo==='opcion')return <label key={c.k} className="block text-xs font-bold text-gray-600">{c.label}<select className={input} value={String(v[c.k]??'')} onChange={e=>set(c.k,e.target.value)}><option value="">Elige…</option>{(c.opciones||[]).map(o=><option key={o.v} value={o.v}>{o.l}</option>)}</select></label>;
  if(c.tipo==='motivo')return <label key={c.k} className="block text-xs font-bold text-gray-600">{c.label}<textarea className={`${input} min-h-16`} value={String(v[c.k]??'')} onChange={e=>set(c.k,e.target.value)}/>{c.ayuda&&<small className="font-normal text-gray-500">{c.ayuda}</small>}</label>;
  return <label key={c.k} className="block text-xs font-bold text-gray-600">{c.label}<input className={input} type={c.tipo==='numero'?'number':c.tipo==='fecha'?'date':'text'} inputMode={c.tipo==='numero'?'numeric':undefined} value={String(v[c.k]??'')} onChange={e=>set(c.k,e.target.value)}/>{c.ayuda&&<small className="font-normal text-gray-500">{c.ayuda}</small>}</label>;
 };
 return <div className="mt-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 space-y-2">
  <p className="font-black">{t.titulo}</p>{t.resumen.map((x,i)=><p key={i} className="text-xs text-gray-700">{x}</p>)}
  {!hecho&&<>{t.campos.map(campo)}
   {t.aviso&&<p className="text-[11px] text-amber-800">⚠️ {t.aviso}</p>}
   {error&&<p role="alert" className="text-xs font-bold text-red-700">{error}</p>}
   <div className="flex gap-2"><button type="button" disabled={busy||subiendo} onClick={()=>void confirmar()} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50">{busy?'Haciendo…':`✓ ${t.boton}`}</button>
    <button type="button" disabled={busy} onClick={()=>{setHecho(true);onHecho('Cancelado. No se hizo nada.');}} className="rounded-lg border bg-white px-3 py-2 text-sm font-bold">Cancelar</button></div></>}
 </div>;
}

export default function AsistenteAmbar(){
 const ruta=usePathname()||'';
 const [abierto,setAbierto]=useState(false),[msgs,setMsgs]=useState<Msg[]>([]),[texto,setTexto]=useState(''),[busy,setBusy]=useState(false),[rojo,setRojo]=useState(false);
 const fin=useRef<HTMLDivElement>(null);
 useEffect(()=>{void loadBandeja().then(b=>setRojo(!!b?.items.some(x=>x.estado==='rojo')));},[ruta]);
 useEffect(()=>{fin.current?.scrollIntoView({behavior:'smooth'});},[msgs,busy]);
 if(/^\/(proveedor|aliados|login)/.test(ruta))return null;
 const chips=(SUGERENCIAS.find(([r])=>r.test(ruta))||SUGERENCIAS[SUGERENCIAS.length-1])[1];
 const enviar=async(q:string)=>{const m=q.trim();if(!m||busy)return;setTexto('');setMsgs(x=>[...x,{de:'yo',texto:m}]);setBusy(true);
  try{const r=await llamar({mensaje:m,ruta,pasajes:await pasajes(m)});setMsgs(x=>[...x,{de:'ia',r}]);}
  catch(e){setMsgs(x=>[...x,{de:'ia',error:e instanceof Error?e.message:'No pude responder.'}]);}finally{setBusy(false);}};
 return <>
  <button type="button" aria-label="Asistente Ámbar" onClick={()=>setAbierto(a=>!a)} className={`fixed ${/^\/dashboard\/whatsapp/.test(ruta)?'bottom-28':'bottom-4'} right-4 z-[95] h-14 w-14 rounded-full bg-[#3f372c] text-2xl text-white shadow-xl ring-4 ring-[#D4B483]/60`}>
   {abierto?'✕':'✨'}{rojo&&!abierto&&<span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-red-600"/>}
  </button>
  {abierto&&<section aria-label="Asistente Ámbar" className="fixed inset-x-0 bottom-0 z-[96] flex h-[85dvh] w-full max-w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:inset-x-auto sm:bottom-20 sm:right-4 sm:h-[70vh] sm:w-[400px] sm:rounded-3xl">
   <header className="flex items-center justify-between rounded-t-3xl bg-[#3f372c] px-4 py-3 text-white"><div><p className="font-black">✨ Asistente Ámbar</p><p className="text-[11px] text-[#FCDCA9]">Pregúntame, consulta datos o pídeme que lo haga por ti</p></div>
    <button type="button" aria-label="Cerrar" onClick={()=>setAbierto(false)} className="text-xl">✕</button></header>
   <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3 text-[15px] sm:text-sm break-words">
    {!msgs.length&&<div className="space-y-2"><p className="text-gray-600">Hola 💛 Puedo explicarte cómo se hace algo, mostrarte datos de tu sede o hacerlo por ti. <b>Nada se hace sin que lo confirmes.</b></p>
     {chips.map(c=><button key={c} type="button" onClick={()=>void enviar(c)} className="block w-full rounded-xl border border-[#D4B483] bg-[#F0EDDE] px-3 py-2 text-left font-semibold">{c}</button>)}</div>}
    {msgs.map((m,i)=>m.de==='yo'?<p key={i} className="ml-10 rounded-2xl rounded-br-sm bg-rose-600 px-3 py-2 text-white">{m.texto}</p>
     :<div key={i} className="mr-6 rounded-2xl rounded-bl-sm bg-gray-100 px-3 py-2">
      {m.error?<p className="text-red-700">{m.error}</p>:m.texto?<Texto t={m.texto}/>:m.r&&<>
       <Texto t={m.r.texto}/>
       {m.r.tabla&&<div className="mt-2 overflow-x-auto"><table className="w-full text-xs"><thead><tr>{m.r.tabla.cols.map(c=><th key={c} className="border-b px-1 text-left">{c}</th>)}</tr></thead>
        <tbody>{m.r.tabla.filas.map((f,j)=><tr key={j}>{f.map((x,k)=><td key={k} className="border-b px-1 py-0.5 align-top">{x}</td>)}</tr>)}</tbody></table></div>}
       {m.r.tarjeta&&<TarjetaAccion t={m.r.tarjeta} onHecho={t=>setMsgs(x=>[...x,{de:'ia',texto:t}])}/>}
       {m.r.enlace&&<Link href={m.r.enlace.href} className="mt-2 inline-block font-bold text-rose-700 underline">{m.r.enlace.label} →</Link>}
       {m.r.ensenar&&<p className="mt-2 text-[11px] text-gray-500">💡 {m.r.ensenar}</p>}
       {!!m.r.sugerencias?.length&&<div className="mt-2 flex flex-wrap gap-1">{m.r.sugerencias.map(s=><button key={s} type="button" onClick={()=>void enviar(s)} className="rounded-full border bg-white px-2 py-1 text-xs">{s}</button>)}</div>}
      </>}
     </div>)}
    {busy&&<p className="text-gray-400">Pensando…</p>}<div ref={fin}/>
   </div>
   <form onSubmit={e=>{e.preventDefault();void enviar(texto);}} className="flex gap-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><input value={texto} onChange={e=>setTexto(e.target.value)} maxLength={500} placeholder="Ej.: registra un abono de $200.000 a la factura 1534" className="min-w-0 flex-1 rounded-xl border border-gray-300 px-3 py-2 text-base sm:text-sm"/>
    <button type="submit" disabled={busy||texto.trim().length<2} className="shrink-0 rounded-xl bg-rose-600 px-4 py-2 font-black text-white disabled:opacity-50">➤</button></form>
  </section>}
 </>;
}

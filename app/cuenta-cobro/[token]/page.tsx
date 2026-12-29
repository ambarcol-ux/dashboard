'use client';
import {useEffect,useRef,useState} from 'react';
import {useParams} from 'next/navigation';
import SignatureCanvas from 'react-signature-canvas';
import {Loader2,CheckCircle,AlertCircle,FileText} from 'lucide-react';
import {cop,dia,type CuentaPublica} from '@/lib/cuentas-cobro-formato';

const leer=(f:File)=>new Promise<string>((ok,mal)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>mal(r.error);r.readAsDataURL(f);});

/** Cuenta de cobro del proveedor: el ERP la deja armada; el proveedor revisa, marca sus declaraciones y firma (o dice qué no está bien). */
export default function CuentaCobroPage(){
 const {token}=useParams<{token:string}>();
 const [k,setK]=useState<CuentaPublica|null>(null),[error,setError]=useState(''),[cargando,setCargando]=useState(true);
 const [nombre,setNombre]=useState(''),[documento,setDocumento]=useState(''),[declarante,setDeclarante]=useState<boolean|null>(null),[noObligado,setNoObligado]=useState(false);
 const [pila,setPila]=useState<File|null>(null),[busy,setBusy]=useState(false),[objetar,setObjetar]=useState(false),[motivo,setMotivo]=useState(''),[listo,setListo]=useState('');
 const sig=useRef<SignatureCanvas>(null);
 const cargar=async()=>{
  const r=await fetch(`/api/cuenta-cobro/${token}`,{cache:'no-store'});const d=await r.json();
  if(!r.ok){setError(d.error||'No se pudo abrir la cuenta.');setCargando(false);return;}
  setK(d);setNombre(d.proveedor.nombre||'');setDocumento(d.proveedor.documento||'');if(d.proveedor.declarante!==null)setDeclarante(d.proveedor.declarante);setCargando(false);
 };
 useEffect(()=>{void cargar();},[token]);// eslint-disable-line react-hooks/exhaustive-deps

 const enviar=async(cuerpo:Record<string,unknown>)=>{
  setBusy(true);setError('');
  try{const r=await fetch(`/api/cuenta-cobro/${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cuerpo)});const d=await r.json();
   if(!r.ok)throw Error(d.error||'No se pudo guardar.');return true;}
  catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}
 };
 const firmar=async()=>{
  if(declarante===null)return setError('Indica si declaras renta.');
  if(!noObligado&&!k?.proveedor.factura_electronica)return setError('Marca la declaración de que no estás obligado a facturar, o avisa a Ámbar si sí facturas electrónicamente.');
  if(sig.current?.isEmpty())return setError('Dibuja tu firma en el recuadro.');
  if(pila&&pila.size>3*1024*1024)return setError('La planilla supera 3 MB: envía una foto más liviana o el PDF.');
  const p=pila?{tipo:pila.type,base64:await leer(pila)}:null;
  if(await enviar({accion:'firmar',nombre,documento,declarante,no_obligado:noObligado,firma:sig.current!.getTrimmedCanvas().toDataURL('image/png'),pila:p})){setListo('firmada');void cargar();}
 };
 const noDeAcuerdo=async()=>{if(motivo.trim().length<5)return setError('Escribe qué no está bien.');if(await enviar({accion:'objetar',motivo})){setListo('objetada');void cargar();}};

 if(cargando)return <main className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-violet-600"/></main>;
 if(!k)return <main className="min-h-screen flex items-center justify-center p-6"><p className="font-bold text-rose-700 flex gap-2"><AlertCircle/>{error}</p></main>;
 const abierta=k.estado==='Enviada';
 return <main className="min-h-screen bg-gray-50 p-4 sm:p-8"><div className="max-w-2xl mx-auto space-y-4">
  <div className="bg-white rounded-3xl border p-6 space-y-2">
   <p className="text-xs font-black tracking-[.2em] text-amber-700">ÁMBAR COUTURE · {k.empresa.sede.toUpperCase()}</p>
   <h1 className="text-2xl font-black">Cuenta de cobro N.° {k.consecutivo}</h1>
   <p className="text-sm text-gray-600"><b>{k.empresa.razon_social}</b>{k.empresa.nit?`, NIT ${k.empresa.nit}`:''} <b>DEBE A</b> {k.proveedor.nombre}{k.proveedor.documento?`, documento ${k.proveedor.documento}`:''}, la suma de <b>{cop(k.neto)}</b> por los servicios del corte del viernes {dia(k.corte)}.</p>
  </div>
  <div className="bg-white rounded-3xl border p-6">
   <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="pb-2">Fecha</th><th className="pb-2">Servicio</th><th className="pb-2">Contrato</th><th className="pb-2 text-right">Valor</th></tr></thead>
    <tbody>{k.detalle.map(l=><tr key={l.id} className="border-t"><td className="py-2 pr-2 whitespace-nowrap">{dia(l.fecha)}</td><td className="py-2 pr-2">{l.concepto}</td><td className="py-2 pr-2 text-gray-500">{[l.contrato,l.clienta].filter(Boolean).join(' · ')}</td><td className="py-2 text-right font-bold">{cop(l.valor)}</td></tr>)}</tbody></table>
   <div className="mt-4 space-y-1 text-sm text-right"><p>Total bruto: <b>{cop(k.bruto)}</b></p>{k.retencion>0&&<p>Retención en la fuente: <b>- {cop(k.retencion)}</b></p>}<p className="text-lg">Neto a pagar: <b>{cop(k.neto)}</b></p>
    <p className="text-xs text-gray-500">Se consigna a: {[k.proveedor.banco,k.proveedor.tipo_cuenta,k.proveedor.numero_cuenta].filter(Boolean).join(' · ')||'sin datos bancarios'}. Si no es tu cuenta, toca «No estoy de acuerdo».</p></div>
  </div>
  {error&&<p role="alert" className="bg-rose-50 text-rose-700 font-bold text-sm rounded-2xl p-4">{error}</p>}
  {!abierta&&<div className="bg-white rounded-3xl border p-6 space-y-2">
   {k.estado==='Objetada'?<p className="font-bold text-amber-700 flex gap-2"><AlertCircle/>Enviaste tu observación: «{k.objecion}». La sede la revisa y te llega una cuenta nueva corregida.</p>
    :<><p className="font-bold text-emerald-700 flex gap-2"><CheckCircle/>{k.estado==='Pagada'?`Pagada el ${dia(k.pagada_at)}.`:`Firmada por ${k.firma_nombre} el ${dia(k.firmada_at)}. Se paga el sábado.`}</p>
     <a href={`/api/cuenta-cobro/${token}?pdf=1`} target="_blank" rel="noreferrer" className="inline-flex gap-2 items-center px-4 py-2 rounded-xl bg-violet-600 text-white font-black text-sm"><FileText className="w-4 h-4"/>Ver o descargar mi cuenta firmada</a></>}
   {listo&&<p className="text-xs text-gray-500">Listo, ya quedó guardado.</p>}
  </div>}
  {abierta&&!objetar&&<div className="bg-white rounded-3xl border p-6 space-y-4 text-sm">
   <h2 className="font-black text-lg">Revisa y firma</h2>
   <div className="grid sm:grid-cols-2 gap-3">
    <label className="block"><span className="text-[11px] font-black uppercase text-gray-500">Nombre completo</span><input className="mt-1 w-full border rounded-xl p-3" value={nombre} onChange={e=>setNombre(e.target.value)}/></label>
    <label className="block"><span className="text-[11px] font-black uppercase text-gray-500">Cédula o NIT</span><input className="mt-1 w-full border rounded-xl p-3" value={documento} onChange={e=>setDocumento(e.target.value)}/></label>
   </div>
   <fieldset className="space-y-2"><legend className="font-bold">¿Declaras renta?</legend>
    <label className="flex gap-2"><input type="radio" checked={declarante===true} onChange={()=>setDeclarante(true)}/>Sí, soy declarante de renta</label>
    <label className="flex gap-2"><input type="radio" checked={declarante===false} onChange={()=>setDeclarante(false)}/>No soy declarante de renta</label></fieldset>
   {!k.proveedor.factura_electronica&&<label className="flex gap-2"><input type="checkbox" checked={noObligado} onChange={e=>setNoObligado(e.target.checked)}/>Declaro que no estoy obligado a expedir factura electrónica ni soy responsable de IVA.</label>}
   <label className="block"><span className="font-bold">Planilla de seguridad social (PILA) del mes</span> <span className="text-gray-500">— si cotizas como independiente, adjúntala (PDF o foto).</span>
    <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="mt-1 block" onChange={e=>setPila(e.target.files?.[0]||null)}/></label>
   <div><p className="font-bold mb-1">Tu firma</p><div className="border-2 border-violet-200 rounded-2xl bg-[#fafafa]" style={{touchAction:'none'}}><SignatureCanvas ref={sig} penColor="#0f172a" canvasProps={{className:'w-full h-56'}}/></div>
    <button className="text-xs font-bold text-gray-500 mt-1" onClick={()=>sig.current?.clear()}>Borrar firma</button></div>
   <p className="text-xs text-gray-500">Al firmar declaras que prestaste estos servicios y que los datos son ciertos. Tu cuenta firmada queda como soporte ante la DIAN y te queda una copia en este mismo enlace.</p>
   <div className="flex flex-col sm:flex-row gap-2"><button disabled={busy} onClick={()=>void firmar()} className="flex-1 py-3 rounded-xl bg-violet-600 disabled:opacity-50 text-white font-black">{busy?'Guardando…':'Firmar cuenta de cobro'}</button>
    <button disabled={busy} onClick={()=>{setObjetar(true);setError('');}} className="py-3 px-4 rounded-xl border font-black text-gray-700">No estoy de acuerdo</button></div>
  </div>}
  {abierta&&objetar&&<div className="bg-white rounded-3xl border p-6 space-y-3 text-sm">
   <h2 className="font-black text-lg">¿Qué no está bien?</h2>
   <textarea rows={4} maxLength={1000} className="w-full border rounded-xl p-3" value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ej.: falta el maquillaje del 27 de diciembre, o mi cuenta bancaria cambió"/>
   <div className="flex gap-2"><button disabled={busy} onClick={()=>void noDeAcuerdo()} className="flex-1 py-3 rounded-xl bg-amber-600 disabled:opacity-50 text-white font-black">{busy?'Enviando…':'Enviar a la sede'}</button>
    <button onClick={()=>setObjetar(false)} className="py-3 px-4 rounded-xl border font-black text-gray-700">Volver</button></div>
  </div>}
 </div></main>;
}

'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Clock,MapPin,Smartphone} from 'lucide-react';
import {thGet,thPost,hora,fechaCorta,horasMin,TIPOS_NOVEDAD,ESTADO_SOLICITUD} from '@/lib/talento/cliente';

/** Talento humano › Marcar (la pantalla de la empleada en su celular): entrada y salida con el QR de la sede, su ubicación y su celular
 *  vinculado (la hora la pone el servidor), su turno de hoy, su historial, sus permisos y vacaciones, y sus horas extra. */
type Yo={finanzas:boolean;gestiona:boolean;empleado:{id:string;nombre:string;sede:string}|null;exige?:boolean;dispositivo?:{estado:string;etiqueta:string}|null;otroActivo?:boolean;
 siguiente?:'entrada'|'salida';abierta?:{inicio:string;sede:string}|null;turno?:{inicio:string;fin:string;sede:string;nombre:string}|null;festivo?:string|null;
 qr?:{valido:boolean;sede?:string;error?:string}|null;historial?:{fecha:string;inicio:string;fin:string|null;estado:string;sede:string;minutos:number|null}[];
 novedades?:{id:string;tipo:string;desde:string;hasta:string;horas:number|null;estado:string;nota:string|null;nota_decision:string|null}[];
 extras?:{id:string;fecha:string;detectados:number;aprobados:number|null;estado:string;nota_empleado:string|null;nota_decision:string|null}[]};
const input='w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white';
const PEDIR=['vacaciones','permiso_remunerado','licencia_no_remunerada','calamidad','luto','incapacidad_eps','incapacidad_arl','licencia_maternidad','licencia_paternidad'];
const hoyBogota=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const ubicacion=()=>new Promise<{lat:number;lng:number;accuracy:number}|null>(ok=>{
 if(!navigator.geolocation)return ok(null);
 navigator.geolocation.getCurrentPosition(p=>ok({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),()=>ok(null),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
});

export default function MarcarPage(){
 const [yo,setYo]=useState<Yo|null>(null),[error,setError]=useState(''),[aviso,setAviso]=useState<{ok:boolean;texto:string}|null>(null),[busy,setBusy]=useState(false);
 const [q,setQ]=useState<string|null>(null),idem=useRef<string|null>(null);
 const cargar=useCallback(async(codigo:string|null)=>{try{setYo(await thGet<Yo>('yo',codigo?{q:codigo}:{}));setError('');}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{const c=new URLSearchParams(window.location.search).get('q');const t=setTimeout(()=>{setQ(c);void cargar(c);},0);return()=>clearTimeout(t);},[cargar]);
 const vincular=async()=>{setBusy(true);setAviso(null);
  try{const ua=navigator.userAgent,et=/iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?'Android':'Computador';
   const r=await thPost<{estado:string}>('vincular',{etiqueta:`${et} · ${new Date().toLocaleDateString('es-CO')}`});
   setAviso({ok:true,texto:r.estado==='activo'?'Celular vinculado. Ya puedes marcar.':'Listo: la líder de tu sede debe aprobar este celular antes de que marques con él.'});await cargar(q);}
  catch(e){setAviso({ok:false,texto:(e as Error).message});}setBusy(false);};
 const marcar=async()=>{setBusy(true);setAviso(null);
  if(!idem.current)idem.current=crypto.randomUUID();
  const posicion=await ubicacion();
  try{const r=await thPost<{tipo:string;at:string;sede:string;minutos?:number;revisar?:boolean;olvidada?:boolean}>('marcar',{idem:idem.current,posicion,...(q?{q}:{})});
   idem.current=null;
   setAviso({ok:true,texto:`${r.tipo==='entrada'?'Entrada':'Salida'} registrada a las ${hora(r.at)} en ${r.sede}.${r.minutos?` Trabajaste ${horasMin(r.minutos)}.`:''}${r.revisar?' Quedó para que la líder la revise (ubicación al límite o salida en otra sede).':''}${r.olvidada?' Tu jornada anterior no tenía salida: quedó para revisión de la líder.':''}`});
   await cargar(q);}
  catch(e){idem.current=null;setAviso({ok:false,texto:(e as Error).message});}
  setBusy(false);};
 if(error)return <Marco><p className="text-red-600 font-bold text-sm">{error}</p></Marco>;
 if(!yo)return <Marco><p className="text-sm text-gray-500">Cargando…</p></Marco>;
 if(!yo.empleado)return <Marco><div className="bg-white rounded-2xl border p-4 space-y-2"><p className="font-black text-gray-900">Aún no estás en Nómina</p>
  <p className="text-sm text-gray-600">Para marcar entrada y salida, administración debe agregarte en <b>Nómina › Empleadas</b> y elegir tu usuario del ERP en tu ficha.</p>
  {yo.gestiona&&<Link href="/dashboard/horarios" className="inline-block px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Ir a Control de asistencia</Link>}</div></Marco>;
 const bloqueado=!!yo.exige&&(!yo.dispositivo||yo.dispositivo.estado!=='activo');
 return <Marco>
  <div className="bg-white rounded-2xl border p-4">
   <p className="text-xs font-bold text-gray-500">{new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',weekday:'long',day:'numeric',month:'long'}).format(new Date())}{yo.festivo?` · Festivo: ${yo.festivo}`:''}</p>
   <p className="text-xl font-black text-gray-900">Hola, {yo.empleado.nombre.split(' ')[0]}</p>
   <p className="text-sm text-gray-600">{yo.turno?<>Tu turno: <b>{hora(yo.turno.inicio)} a {hora(yo.turno.fin)}</b> · {yo.turno.sede}</>:'Hoy no tienes turno programado.'}</p>
   {yo.abierta&&<p className="text-sm text-emerald-700 font-bold mt-1">En jornada desde las {hora(yo.abierta.inicio)} ({yo.abierta.sede})</p>}
  </div>
  {yo.qr&&!yo.qr.valido&&<p className="bg-rose-50 text-rose-800 rounded-xl p-3 text-sm font-bold">{yo.qr.error}</p>}
  {yo.qr?.valido&&<p className="bg-emerald-50 text-emerald-800 rounded-xl p-3 text-sm font-bold flex gap-2 items-center"><MapPin className="w-4 h-4"/>QR de {yo.qr.sede}</p>}
  {yo.exige&&!yo.dispositivo&&<div className="bg-amber-50 rounded-2xl p-4 space-y-2"><p className="text-sm font-bold text-amber-900 flex gap-2 items-center"><Smartphone className="w-4 h-4"/>Vincula este celular para marcar</p>
   <p className="text-xs text-amber-800">{yo.otroActivo?'Ya tienes otro celular activo: si vinculas este, la líder de tu sede debe aprobarlo.':'Solo se hace una vez. Usa tu propio celular.'}</p>
   <button type="button" disabled={busy} onClick={()=>void vincular()} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-black disabled:opacity-40">Vincular este celular</button></div>}
  {yo.exige&&yo.dispositivo?.estado==='pendiente'&&<p className="bg-amber-50 text-amber-900 rounded-xl p-3 text-sm font-bold">Este celular está pendiente de aprobación por la líder de tu sede.</p>}
  {yo.exige&&yo.dispositivo?.estado==='revocado'&&<p className="bg-rose-50 text-rose-800 rounded-xl p-3 text-sm font-bold">Este celular fue desvinculado. Pide ayuda a la líder de tu sede.</p>}
  <button type="button" disabled={busy||bloqueado} onClick={()=>void marcar()} className={`w-full py-6 rounded-2xl text-white text-xl font-black disabled:opacity-40 ${yo.siguiente==='salida'?'bg-gray-900':'bg-rose-600'}`}>
   <Clock className="w-6 h-6 inline -mt-1 mr-2"/>{busy?'Validando tu ubicación…':yo.siguiente==='salida'?'Registrar salida':'Registrar entrada'}</button>
  <p className="text-xs text-gray-500 text-center">El celular pide tu ubicación solo al marcar: debes estar dentro de la sede. La hora la pone el sistema.</p>
  {aviso&&<p role="status" className={`rounded-xl p-3 text-sm font-bold ${aviso.ok?'bg-emerald-50 text-emerald-800':'bg-rose-50 text-rose-800'}`}>{aviso.texto}</p>}
  <Solicitudes yo={yo} onDone={()=>void cargar(q)}/>
  <Extras yo={yo} onDone={()=>void cargar(q)}/>
  <div className="bg-white rounded-2xl border p-4"><p className="font-black text-gray-900 mb-2">Mi historial (31 días)</p>
   {!yo.historial?.length?<p className="text-sm text-gray-500">Aún no tienes jornadas registradas.</p>:yo.historial.map((j,i)=><div key={i} className="flex justify-between text-sm py-1.5 border-b last:border-0">
    <span><b>{fechaCorta(j.fecha)}</b> · {hora(j.inicio)} – {j.fin?hora(j.fin):'…'} <span className="text-xs text-gray-400">{j.sede}</span></span>
    <span className={j.estado==='revisar'?'text-amber-700 font-bold':''}>{j.estado==='revisar'?'Por revisar':horasMin(j.minutos)}</span></div>)}</div>
 </Marco>;
}

function Marco({children}:{children:React.ReactNode}){
 return <main className="min-h-screen bg-rose-50/40 p-4"><div className="max-w-md mx-auto space-y-3">
  <div className="flex justify-between items-center"><p className="text-sm font-black text-rose-700">Ámbar Couture · Asistencia</p><Link href="/dashboard" className="text-xs font-bold text-gray-500">Ir al ERP</Link></div>
  {children}</div></main>;
}

function Solicitudes({yo,onDone}:{yo:Yo;onDone:()=>void}){
 const [f,setF]=useState({tipo:'vacaciones',desde:hoyBogota(),hasta:hoyBogota(),horas:'',nota:''}),[abrir,setAbrir]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const enviar=async()=>{setBusy(true);setError('');try{await thPost('novedad_solicitar',{...f,hasta:f.horas?f.desde:f.hasta,horas:f.horas?Number(f.horas.replace(',','.')):null});setAbrir(false);onDone();}catch(e){setError((e as Error).message);}setBusy(false);};
 const retirar=async(id:string)=>{if(!confirm('¿Retirar esta solicitud?'))return;try{await thPost('novedad_retirar',{id});onDone();}catch(e){setError((e as Error).message);}};
 return <div className="bg-white rounded-2xl border p-4 space-y-2">
  <div className="flex justify-between items-center"><p className="font-black text-gray-900">Permisos y vacaciones</p>
   <button type="button" onClick={()=>setAbrir(!abrir)} className="text-sm font-black text-rose-600">{abrir?'Cerrar':'+ Pedir'}</button></div>
  {abrir&&<div className="space-y-2">
   <select className={input} value={f.tipo} onChange={e=>setF({...f,tipo:e.target.value})}>{PEDIR.map(t=><option key={t} value={t}>{TIPOS_NOVEDAD[t]}</option>)}</select>
   <div className="grid grid-cols-2 gap-2"><label className="text-xs font-bold text-gray-600">Desde<input type="date" className={input} value={f.desde} onChange={e=>setF({...f,desde:e.target.value})}/></label>
    <label className="text-xs font-bold text-gray-600">Hasta<input type="date" className={input} value={f.horas?f.desde:f.hasta} disabled={!!f.horas} onChange={e=>setF({...f,hasta:e.target.value})}/></label></div>
   {f.tipo==='permiso_remunerado'&&<label className="text-xs font-bold text-gray-600">Por horas (opcional, un solo día)<input className={input} inputMode="decimal" placeholder="Ej.: 2" value={f.horas} onChange={e=>setF({...f,horas:e.target.value})}/></label>}
   <input className={input} placeholder="Motivo o comentario (opcional)" value={f.nota} onChange={e=>setF({...f,nota:e.target.value})}/>
   {f.tipo.startsWith('incapacidad')&&<p className="text-xs text-gray-500">Entrega el soporte de la incapacidad a la líder de tu sede.</p>}
   <button type="button" disabled={busy} onClick={()=>void enviar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Enviando…':'Enviar solicitud'}</button></div>}
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  {!yo.novedades?.length?<p className="text-sm text-gray-500">No tienes solicitudes recientes.</p>:yo.novedades.map(n=><div key={n.id} className="text-sm py-1.5 border-b last:border-0 flex justify-between gap-2">
   <span><b>{TIPOS_NOVEDAD[n.tipo]||n.tipo}</b> · {fechaCorta(n.desde)}{n.hasta!==n.desde?` al ${fechaCorta(n.hasta)}`:''}{n.horas?` · ${n.horas} h`:''}{n.nota_decision?<span className="block text-xs text-gray-500">{n.nota_decision}</span>:null}</span>
   <span className="flex gap-2 items-start"><span className={`text-xs font-black rounded-lg px-2 py-0.5 ${ESTADO_SOLICITUD[n.estado]?.[1]||''}`}>{ESTADO_SOLICITUD[n.estado]?.[0]||n.estado}</span>
    {n.estado==='pendiente'&&<button type="button" onClick={()=>void retirar(n.id)} className="text-xs font-black text-gray-500">Retirar</button>}</span></div>)}
 </div>;
}

function Extras({yo,onDone}:{yo:Yo;onDone:()=>void}){
 const [nota,setNota]=useState<Record<string,string>>({});
 if(!yo.extras?.length)return null;
 const guardar=async(id:string)=>{try{await thPost('extra_nota',{id,nota:nota[id]||''});onDone();}catch(e){alert((e as Error).message);}};
 return <div className="bg-white rounded-2xl border p-4 space-y-2"><p className="font-black text-gray-900">Mis horas extra</p>
  <p className="text-xs text-gray-500">El sistema las detecta al cerrar tu jornada (tiempo trabajado por encima de tu turno). La líder decide cuánto se paga como extra.</p>
  {yo.extras.map(x=><div key={x.id} className="text-sm py-1.5 border-b last:border-0 space-y-1">
   <div className="flex justify-between"><span><b>{fechaCorta(x.fecha)}</b> · {horasMin(x.detectados)}{x.estado==='aprobada'?` · aprobadas ${horasMin(x.aprobados)}`:''}</span>
    <span className={`text-xs font-black rounded-lg px-2 py-0.5 ${ESTADO_SOLICITUD[x.estado]?.[1]||''}`}>{ESTADO_SOLICITUD[x.estado]?.[0]||x.estado}</span></div>
   {x.nota_decision&&<p className="text-xs text-gray-500">{x.nota_decision}</p>}
   {x.estado==='pendiente'&&<div className="flex gap-2"><input className={input} placeholder="Comentario para la líder (opcional)" defaultValue={x.nota_empleado||''} onChange={e=>setNota({...nota,[x.id]:e.target.value})}/>
    <button type="button" onClick={()=>void guardar(x.id)} className="px-3 rounded-xl border text-xs font-black text-gray-600">Guardar</button></div>}
  </div>)}</div>;
}

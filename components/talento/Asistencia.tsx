'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import QRCode from 'qrcode';
import {thGet,thPost,hora,fechaCorta,horasMin,minAHora,TIPOS_NOVEDAD} from '@/lib/talento/cliente';

/** Recursos humanos › Control de asistencia (Talento humano, traído de Nexora): lo que gestiona la líder de la sede (o el franquiciado)
 *  y administración: asistencia de hoy, solicitudes por aprobar, horarios, sedes y QR, celulares, correcciones y reporte. */
type Sede={id:string;nombre:string};
type Fila={empleado_id:string;nombre:string;cargo:string;sede:string;sede_id:string;estado:string;novedad:string|null;turno:{inicio:string;fin:string;sede:string;nombre:string}|null;
 entrada:string|null;salida:string|null;minutos:number;tarde:number;marcada:boolean;exigir_celular:boolean;jornadas:{id:string;inicio:string;fin:string|null;estado:string;sede:string}[]};
type Panel={fecha:string;festivo:string|null;tolerancia:number;filas:Fila[];sedes:Sede[];
 pendientes:{novedades:{id:string;empleado_id:string;nombre:string;tipo:string;desde:string;hasta:string;horas:number|null;nota:string|null}[];
  extras:{id:string;empleado_id:string;nombre:string;fecha:string;detectados:number;nota_empleado:string|null}[];
  celulares:{id:string;empleado_id:string;nombre:string;etiqueta:string;created_at:string}[];
  revisar:{id:string;empleado_id:string;nombre:string;sede:string;inicio:string;nota_revision:string|null}[]};
 celulares:{id:string;empleado_id:string;nombre:string;etiqueta:string;estado:string;ultimo_uso_at:string|null}[];
 intentos:{id:string;nombre:string;sede:string;motivo:string;detalle:Record<string,unknown>|null;at:string}[]};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white';
const boton='px-3 py-1.5 rounded-xl text-xs font-black';
const ESTADO:Record<string,[string,string]>={en_jornada:['En jornada','bg-emerald-100 text-emerald-800'],tarde:['Llegó tarde','bg-amber-100 text-amber-800'],termino:['Terminó','bg-sky-100 text-sky-800'],
 ausente:['No ha llegado','bg-rose-100 text-rose-800'],por_llegar:['Por llegar','bg-gray-100 text-gray-700'],descanso:['Descanso','bg-gray-100 text-gray-500'],novedad:['Novedad','bg-violet-100 text-violet-800'],
 revisar:['Por revisar','bg-amber-100 text-amber-800'],sin_horario:['Sin horario','bg-gray-100 text-gray-500']};
const INTENTO:Record<string,string>={OUTSIDE_RADIUS:'Fuera del área de la sede',LOW_ACCURACY:'Ubicación imprecisa (GPS)',LOCATION_DENIED:'No compartió la ubicación',DEVICE_NOT_BOUND:'Celular no vinculado',
 DEVICE_PENDING:'Celular pendiente de aprobar',DEVICE_REVOKED:'Celular desvinculado',INVALID_QR:'QR no válido',QR_REVOKED:'QR vencido',SEDE_SIN_UBICACION:'Sede sin ubicación',SIN_SEDE:'Sin sede con QR',DUPLICADA:'Marcación repetida',OTRO:'Otro motivo'};
const hoyBogota=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const lunes=(iso:string)=>{const d=new Date(`${iso}T12:00:00Z`),w=(d.getUTCDay()+6)%7;return new Date(d.getTime()-w*86400000).toISOString().slice(0,10);};
const masDias=(iso:string,n:number)=>new Date(Date.parse(`${iso}T12:00:00Z`)+n*86400000).toISOString().slice(0,10);
const DIAS=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];

export default function Asistencia({finanzas}:{finanzas:boolean}){
 const [tab,setTab]=useState<'hoy'|'solicitudes'|'horarios'|'sedes'|'reporte'>('hoy'),[panel,setPanel]=useState<Panel|null>(null),[fecha,setFecha]=useState(hoyBogota()),[error,setError]=useState('');
 const cargar=useCallback(async()=>{try{setPanel(await thGet<Panel>('panel',{fecha}));setError('');}catch(e){setError((e as Error).message);}},[fecha]);
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[cargar]);
 const p=panel?.pendientes,nPend=p?p.novedades.length+p.extras.length+p.celulares.length+p.revisar.length:0;
 return <div className="space-y-4">
  <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 text-sm text-rose-900">Cada persona marca su entrada y su salida desde su celular en <b>erp.ambarcouture.com/dashboard/marcar</b> (o escaneando el QR de la sede).
   La líder de la sede aprueba aquí celulares, horas extra y permisos, y corrige marcaciones olvidadas.</div>
  <div className="flex gap-2 overflow-x-auto pb-1">{([['hoy','Asistencia del día'],['solicitudes',`Por aprobar${nPend?` (${nPend})`:''}`],['horarios','Horarios y turnos'],['sedes','Sedes, QR y celulares'],['reporte','Reporte']] as const).map(([k,l])=>
   <button key={k} type="button" onClick={()=>setTab(k)} className={`shrink-0 px-4 py-2 rounded-xl text-sm font-black ${tab===k?'bg-rose-600 text-white':'bg-white border text-gray-600'}`}>{l}</button>)}</div>
  {error&&<p role="alert" className="text-red-600 text-sm font-bold">{error}</p>}
  {tab==='hoy'&&<Hoy panel={panel} fecha={fecha} setFecha={setFecha} onDone={()=>void cargar()}/>}
  {tab==='solicitudes'&&<Solicitudes panel={panel} onDone={()=>void cargar()}/>}
  {tab==='horarios'&&<Horarios/>}
  {tab==='sedes'&&<Sedes panel={panel} finanzas={finanzas} onDone={()=>void cargar()}/>}
  {tab==='reporte'&&<Reporte/>}
 </div>;
}

function Hoy({panel,fecha,setFecha,onDone}:{panel:Panel|null;fecha:string;setFecha:(v:string)=>void;onDone:()=>void}){
 const [sede,setSede]=useState(''),[agregar,setAgregar]=useState<Fila|null>(null);
 if(!panel)return <p className="text-sm text-gray-500">Cargando…</p>;
 const filas=panel.filas.filter(f=>!sede||f.sede_id===sede),cuenta=(e:string)=>filas.filter(f=>f.estado===e).length;
 return <div className="space-y-3">
  <div className="flex flex-wrap gap-2 items-center bg-white border rounded-2xl p-2">
   <input type="date" className={input} value={fecha} max={hoyBogota()} onChange={e=>e.target.value&&setFecha(e.target.value)}/>
   <select className={input} value={sede} onChange={e=>setSede(e.target.value)}><option value="">Todas mis sedes</option>{panel.sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
   {panel.festivo&&<span className="text-xs font-black text-violet-700 bg-violet-50 rounded-lg px-2 py-1">Festivo: {panel.festivo}</span>}
   <span className="text-xs text-gray-500 ml-auto">Tolerancia de llegada: {panel.tolerancia} min</span>
  </div>
  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{([['en_jornada','En jornada'],['tarde','Llegaron tarde'],['ausente','No han llegado'],['termino','Terminaron'],['revisar','Por revisar']] as const).map(([k,l])=>
   <div key={k} className="bg-white border rounded-2xl p-3"><p className="text-xs font-bold text-gray-500">{l}</p><p className="text-2xl font-black text-gray-900">{cuenta(k)}</p></div>)}</div>
  <div className="bg-white border rounded-2xl p-4 overflow-x-auto">
   {!filas.length?<p className="text-sm text-gray-500">No hay empleadas activas en Nómina para estas sedes. Administración las agrega en Nómina › Empleadas (con su usuario del ERP).</p>:
   <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-2">Persona</th><th>Estado</th><th>Turno</th><th>Entrada</th><th>Salida</th><th>Horas</th><th/></tr></thead>
    <tbody>{filas.map(f=><tr key={f.empleado_id} className="border-t align-top">
     <td className="py-2"><b>{f.nombre}</b><span className="block text-xs text-gray-400">{f.cargo} · {f.sede}</span></td>
     <td><span className={`text-xs font-black rounded-lg px-2 py-0.5 ${ESTADO[f.estado]?.[1]||''}`}>{ESTADO[f.estado]?.[0]||f.estado}</span>{f.tarde>0&&<span className="block text-xs text-amber-700">{f.tarde} min tarde</span>}
      {f.novedad&&<span className="block text-xs text-violet-700">{TIPOS_NOVEDAD[f.novedad]||f.novedad}</span>}{f.marcada&&<span className="block text-xs text-amber-700">Ubicación al límite u otra sede</span>}</td>
     <td>{f.turno?<>{hora(f.turno.inicio)}–{hora(f.turno.fin)}<span className="block text-xs text-gray-400">{f.turno.nombre}</span></>:'—'}</td>
     <td>{hora(f.entrada)}</td><td>{hora(f.salida)}</td><td>{horasMin(f.minutos)}</td>
     <td className="text-right"><button type="button" onClick={()=>setAgregar(f)} className={`${boton} border text-gray-600`}>Agregar jornada</button></td></tr>)}</tbody></table>}
  </div>
  {!!panel.intentos.length&&<div className="bg-white border rounded-2xl p-4"><p className="font-black text-gray-900 mb-1">Intentos rechazados (7 días)</p>
   <p className="text-xs text-gray-500 mb-2">No crean marcación. Si se repiten, revisa la ubicación de la sede o el celular de la persona.</p>
   {panel.intentos.map(i=><p key={i.id} className="text-sm py-1 border-b last:border-0"><b>{i.nombre||'—'}</b> · {INTENTO[i.motivo]||i.motivo}{i.detalle&&typeof i.detalle.distancia==='number'?` (a ${i.detalle.distancia} m; radio ${i.detalle.radio} m)`:''} · <span className="text-xs text-gray-500">{new Date(i.at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}{i.sede?` · ${i.sede}`:''}</span></p>)}</div>}
  {agregar&&<AgregarJornada fila={agregar} sedes={panel.sedes} onClose={()=>setAgregar(null)} onDone={()=>{setAgregar(null);onDone();}}/>}
 </div>;
}

function AgregarJornada({fila,sedes,onClose,onDone}:{fila:Fila;sedes:Sede[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({fecha:hoyBogota(),entrada:'',salida:'',sede_id:fila.sede_id,motivo:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const guardar=async()=>{setBusy(true);setError('');try{await thPost('agregar_jornada',{...f,empleado_id:fila.empleado_id});onDone();}catch(e){setError((e as Error).message);}setBusy(false);};
 return <Modal titulo={`Agregar jornada · ${fila.nombre}`} onClose={onClose}>
  <p className="text-xs text-gray-500">Para un día que no se marcó (celular dañado, sin batería). Queda como corrección con tu nombre y el motivo; nunca borra marcaciones.</p>
  <div className="grid grid-cols-2 gap-2">
   <label className="text-xs font-bold text-gray-600">Fecha<input type="date" className={`${input} w-full`} max={hoyBogota()} value={f.fecha} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Sede<select className={`${input} w-full`} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Entrada<input type="time" className={`${input} w-full`} value={f.entrada} onChange={e=>setF({...f,entrada:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Salida<input type="time" className={`${input} w-full`} value={f.salida} onChange={e=>setF({...f,salida:e.target.value})}/></label>
  </div>
  <input className={`${input} w-full`} placeholder="Motivo (obligatorio)" value={f.motivo} onChange={e=>setF({...f,motivo:e.target.value})}/>
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  <button type="button" disabled={busy||f.motivo.trim().length<5||!f.entrada||!f.salida} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">Guardar jornada</button>
 </Modal>;
}

function Solicitudes({panel,onDone}:{panel:Panel|null;onDone:()=>void}){
 const [extra,setExtra]=useState<Record<string,string>>({}),[salida,setSalida]=useState<{id:string;nombre:string}|null>(null),[error,setError]=useState('');
 if(!panel)return <p className="text-sm text-gray-500">Cargando…</p>;
 const p=panel.pendientes;
 const accion=async(a:string,b:Record<string,unknown>)=>{setError('');try{await thPost(a,b);onDone();}catch(e){setError((e as Error).message);}};
 const motivo=(t:string)=>{const m=prompt(t);return m&&m.trim().length>=5?m.trim():null;};
 return <div className="space-y-3">{error&&<p className="text-sm font-bold text-red-600">{error}</p>}
  <Bloque titulo={`Permisos, vacaciones e incapacidades (${p.novedades.length})`} vacio="No hay solicitudes pendientes.">{p.novedades.map(n=><div key={n.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
   <span><b>{n.nombre}</b> · {TIPOS_NOVEDAD[n.tipo]||n.tipo} · {fechaCorta(n.desde)}{n.hasta!==n.desde?` al ${fechaCorta(n.hasta)}`:''}{n.horas?` · ${n.horas} h`:''}{n.nota&&<span className="block text-xs text-gray-500">{n.nota}</span>}</span>
   <span className="flex gap-2"><button type="button" className={`${boton} bg-emerald-600 text-white`} onClick={()=>void accion('novedad_decidir',{id:n.id,aprobar:true})}>Aprobar</button>
    <button type="button" className={`${boton} border text-rose-700`} onClick={()=>{const m=motivo('Motivo del rechazo (mínimo 5 caracteres):');if(m)void accion('novedad_decidir',{id:n.id,aprobar:false,nota:m});}}>Rechazar</button></span></div>)}</Bloque>
  <Bloque titulo={`Horas extra (${p.extras.length})`} vacio="No hay horas extra por decidir." accion={<button type="button" className={`${boton} border text-gray-600`} onClick={()=>void accion('extra_revisar',{})}>Revisar jornadas pasadas</button>}>
   <p className="text-xs text-gray-500 mb-1">Se detectan al cerrar la jornada: tiempo trabajado por encima del turno. Rechazar no borra el tiempo registrado: solo define cuánto se paga como extra.</p>
   {p.extras.map(x=><div key={x.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
   <span><b>{x.nombre}</b> · {fechaCorta(x.fecha)} · detectadas {horasMin(x.detectados)}{x.nota_empleado&&<span className="block text-xs text-gray-500">«{x.nota_empleado}»</span>}</span>
   <span className="flex gap-2 items-center"><input className={`${input} w-20`} inputMode="numeric" placeholder="min" value={extra[x.id]??String(x.detectados)} onChange={e=>setExtra({...extra,[x.id]:e.target.value.replace(/\D/g,'')})}/>
    <button type="button" className={`${boton} bg-emerald-600 text-white`} onClick={()=>void accion('extra_decidir',{id:x.id,aprobados:Number(extra[x.id]??x.detectados)})}>Aprobar minutos</button>
    <button type="button" className={`${boton} border text-rose-700`} onClick={()=>{const m=motivo('Motivo del rechazo (mínimo 5 caracteres):');if(m)void accion('extra_decidir',{id:x.id,aprobados:0,nota:m});}}>Rechazar</button></span></div>)}</Bloque>
  <Bloque titulo={`Celulares por aprobar (${p.celulares.length})`} vacio="No hay celulares por aprobar.">{p.celulares.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
   <span><b>{c.nombre}</b> · {c.etiqueta} · <span className="text-xs text-gray-500">pedido el {new Date(c.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</span></span>
   <span className="flex gap-2"><button type="button" className={`${boton} bg-emerald-600 text-white`} onClick={()=>void accion('dispositivo',{id:c.id,decision:'aprobar'})}>Aprobar (reemplaza el anterior)</button>
    <button type="button" className={`${boton} border text-rose-700`} onClick={()=>{const m=motivo('Motivo (mínimo 5 caracteres):');if(m)void accion('dispositivo',{id:c.id,decision:'revocar',motivo:m});}}>Rechazar</button></span></div>)}</Bloque>
  <Bloque titulo={`Jornadas por revisar (${p.revisar.length})`} vacio="No hay jornadas sin salida.">{p.revisar.map(j=><div key={j.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
   <span><b>{j.nombre}</b> · entró el {new Date(j.inicio).toLocaleString('es-CO',{timeZone:'America/Bogota'})} ({j.sede})<span className="block text-xs text-gray-500">{j.nota_revision}</span></span>
   <button type="button" className={`${boton} bg-rose-600 text-white`} onClick={()=>setSalida({id:j.id,nombre:j.nombre})}>Registrar salida olvidada</button></div>)}</Bloque>
  {salida&&<SalidaOlvidada j={salida} onClose={()=>setSalida(null)} onDone={()=>{setSalida(null);onDone();}}/>}
 </div>;
}

function SalidaOlvidada({j,onClose,onDone}:{j:{id:string;nombre:string};onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({hora:'',dia_siguiente:false,motivo:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const guardar=async()=>{setBusy(true);setError('');try{await thPost('corregir_salida',{...f,jornada_id:j.id});onDone();}catch(e){setError((e as Error).message);}setBusy(false);};
 return <Modal titulo={`Salida olvidada · ${j.nombre}`} onClose={onClose}>
  <p className="text-xs text-gray-500">La marcación de entrada no se borra: se agrega la salida con tu nombre y el motivo.</p>
  <label className="text-xs font-bold text-gray-600">Hora de salida<input type="time" className={`${input} w-full`} value={f.hora} onChange={e=>setF({...f,hora:e.target.value})}/></label>
  <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={f.dia_siguiente} onChange={e=>setF({...f,dia_siguiente:e.target.checked})}/>Salió al día siguiente</label>
  <input className={`${input} w-full`} placeholder="Motivo (obligatorio)" value={f.motivo} onChange={e=>setF({...f,motivo:e.target.value})}/>
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  <button type="button" disabled={busy||!f.hora||f.motivo.trim().length<5} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">Guardar salida</button>
 </Modal>;
}

type Plantilla={id:string;nombre:string;inicio_min:number;fin_min:number;descanso_min:number;descanso_pagado:boolean;activa:boolean};
type VistaHorarios={desde:string;dias:string[];festivos:(string|null)[];plantillas:Plantilla[];sedes:Sede[];cambios:{id:string;empleado_id:string;fecha:string;tipo:string;plantilla_id:string|null;sede_id:string|null;nota:string|null}[];
 empleados:{id:string;nombre:string;sede_id:string;horarios:{id:string;nombre:string;ciclo_dias:number;desde:string;hasta:string|null;th_horario_dias:{dia:number;plantilla_id:string;sede_id:string}[]}[];semana:{inicio:string;fin:string;nombre:string;sede:string;cambio:boolean}[][]}[]};

function Horarios(){
 const [desde,setDesde]=useState(()=>lunes(hoyBogota())),[v,setV]=useState<VistaHorarios|null>(null),[error,setError]=useState('');
 const [plantilla,setPlantilla]=useState<Partial<Plantilla>&{inicio?:string;fin?:string}|null>(null),[horario,setHorario]=useState<VistaHorarios['empleados'][number]|null>(null),[cambio,setCambio]=useState<{emp:VistaHorarios['empleados'][number];fecha:string}|null>(null);
 const cargar=useCallback(async()=>{try{setV(await thGet<VistaHorarios>('horarios',{desde}));setError('');}catch(e){setError((e as Error).message);}},[desde]);
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[cargar]);
 if(error)return <p className="text-sm font-bold text-red-600">{error}</p>;
 if(!v)return <p className="text-sm text-gray-500">Cargando…</p>;
 return <div className="space-y-3">
  <div className="bg-white border rounded-2xl p-4 space-y-2"><div className="flex justify-between items-center"><p className="font-black text-gray-900">Turnos (plantillas)</p>
   <button type="button" className={`${boton} bg-rose-600 text-white`} onClick={()=>setPlantilla({nombre:'',inicio:'09:00',fin:'19:00',descanso_min:60,descanso_pagado:false,activa:true})}>+ Nuevo turno</button></div>
   <p className="text-xs text-gray-500">Las tiendas abren de lunes a sábado de 9:00 a. m. a 7:00 p. m. Si el fin es antes del inicio, el turno termina al día siguiente.</p>
   <div className="flex flex-wrap gap-2">{v.plantillas.map(p=><button key={p.id} type="button" onClick={()=>setPlantilla({...p,inicio:minAHora(p.inicio_min),fin:minAHora(p.fin_min)})} className={`text-xs rounded-xl border px-3 py-1.5 ${p.activa?'':'opacity-50'}`}>
    <b>{p.nombre}</b> · {minAHora(p.inicio_min)}–{minAHora(p.fin_min)}{p.descanso_min?` · descanso ${p.descanso_min} min${p.descanso_pagado?' pagado':''}`:''}</button>)}
    {!v.plantillas.length&&<p className="text-sm text-gray-500">Crea el primer turno (por ejemplo «Tienda 9 a 7»).</p>}</div></div>
  <div className="flex flex-wrap gap-2 items-center"><button type="button" className={`${boton} border bg-white`} onClick={()=>setDesde(masDias(desde,-14))}>← Anterior</button>
   <span className="text-sm font-bold text-gray-700">Del {fechaCorta(v.dias[0])} al {fechaCorta(v.dias[13])}</span>
   <button type="button" className={`${boton} border bg-white`} onClick={()=>setDesde(masDias(desde,14))}>Siguiente →</button></div>
  <div className="bg-white border rounded-2xl p-2 overflow-x-auto"><table className="text-xs"><thead><tr><th className="text-left p-2 min-w-40">Persona</th>
   {v.dias.map((d,i)=><th key={d} className={`p-1 min-w-24 ${v.festivos[i]||i%7===6?'text-rose-600':''}`} title={v.festivos[i]||''}>{DIAS[i%7]} {d.slice(8)}{v.festivos[i]?' ★':''}</th>)}</tr></thead>
   <tbody>{v.empleados.map(e=><tr key={e.id} className="border-t align-top"><td className="p-2"><b>{e.nombre}</b>
    <button type="button" className="block text-rose-600 font-black mt-1" onClick={()=>setHorario(e)}>{e.horarios.length?'Cambiar horario':'Asignar horario'}</button></td>
    {e.semana.map((t,i)=><td key={i} className="p-1"><button type="button" onClick={()=>setCambio({emp:e,fecha:v.dias[i]})} className={`w-full text-left rounded-lg px-1.5 py-1 ${t.length?t.some(x=>x.cambio)?'bg-amber-50':'bg-rose-50':'bg-gray-50 text-gray-400'}`}>
     {t.length?t.map((x,j)=><span key={j} className="block">{hora(x.inicio)}–{hora(x.fin)}<span className="block text-[10px] text-gray-500">{x.sede}</span></span>):'Descanso'}</button></td>)}</tr>)}</tbody></table>
   {!v.empleados.length&&<p className="text-sm text-gray-500 p-2">No hay empleadas activas en Nómina para tus sedes.</p>}
   <p className="text-[11px] text-gray-500 p-2">Toca un día para un cambio puntual (otro turno, otra sede o descanso). En amarillo: cambios puntuales. ★ festivo.</p></div>
  {plantilla&&<FormPlantilla p={plantilla} onClose={()=>setPlantilla(null)} onDone={()=>{setPlantilla(null);void cargar();}}/>}
  {horario&&<FormHorario e={horario} v={v} onClose={()=>setHorario(null)} onDone={()=>{setHorario(null);void cargar();}}/>}
  {cambio&&<FormCambio c={cambio} v={v} onClose={()=>setCambio(null)} onDone={()=>{setCambio(null);void cargar();}}/>}
 </div>;
}

function FormPlantilla({p,onClose,onDone}:{p:Partial<Plantilla>&{inicio?:string;fin?:string};onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState(p),[error,setError]=useState('');
 const guardar=async()=>{setError('');try{await thPost('plantilla_guardar',f);onDone();}catch(e){setError((e as Error).message);}};
 return <Modal titulo={p.id?'Editar turno':'Nuevo turno'} onClose={onClose}>
  <input className={`${input} w-full`} placeholder="Nombre (ej.: Tienda 9 a 7)" value={f.nombre||''} onChange={e=>setF({...f,nombre:e.target.value})}/>
  <div className="grid grid-cols-2 gap-2"><label className="text-xs font-bold text-gray-600">Inicio<input type="time" className={`${input} w-full`} value={f.inicio||''} onChange={e=>setF({...f,inicio:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Fin<input type="time" className={`${input} w-full`} value={f.fin||''} onChange={e=>setF({...f,fin:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Descanso (min)<input className={`${input} w-full`} inputMode="numeric" value={String(f.descanso_min??0)} onChange={e=>setF({...f,descanso_min:Number(e.target.value.replace(/\D/g,''))})}/></label>
   <label className="flex gap-2 items-center text-sm mt-5"><input type="checkbox" checked={!!f.descanso_pagado} onChange={e=>setF({...f,descanso_pagado:e.target.checked})}/>Descanso pagado</label></div>
  {p.id&&<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={f.activa!==false} onChange={e=>setF({...f,activa:e.target.checked})}/>Activo</label>}
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  <button type="button" onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Guardar turno</button>
 </Modal>;
}

function FormHorario({e,v,onClose,onDone}:{e:VistaHorarios['empleados'][number];v:VistaHorarios;onClose:()=>void;onDone:()=>void}){
 const activos=v.plantillas.filter(p=>p.activa),vig=e.horarios.find(h=>!h.hasta)||e.horarios[0];
 const [ciclo,setCiclo]=useState(vig?.ciclo_dias||7),[desde,setDesde]=useState(()=>masDias(hoyBogota(),1)),[error,setError]=useState('');
 const [dias,setDias]=useState<Record<number,{plantilla_id:string;sede_id:string}>>(()=>{const m:Record<number,{plantilla_id:string;sede_id:string}>={};
  if(vig)for(const d of vig.th_horario_dias)m[d.dia]={plantilla_id:d.plantilla_id,sede_id:d.sede_id};
  else if(activos[0])for(let i=0;i<6;i++)m[i]={plantilla_id:activos[0].id,sede_id:e.sede_id};return m;});
 const guardar=async()=>{setError('');try{await thPost('horario_guardar',{empleado_id:e.id,ciclo,desde,dias:Object.entries(dias).filter(([k,x])=>Number(k)<ciclo&&x.plantilla_id).map(([k,x])=>({dia:Number(k),...x}))});onDone();}catch(x){setError((x as Error).message);}};
 return <Modal titulo={`Horario de ${e.nombre}`} onClose={onClose}>
  <p className="text-xs text-gray-500">El horario nuevo empieza en la fecha que elijas; el anterior termina el día antes (el pasado no cambia). El día 1 del ciclo es esa fecha.</p>
  <div className="grid grid-cols-2 gap-2"><label className="text-xs font-bold text-gray-600">Empieza<input type="date" className={`${input} w-full`} value={desde} onChange={x=>setDesde(x.target.value)}/></label>
   <label className="text-xs font-bold text-gray-600">Tipo<select className={`${input} w-full`} value={ciclo} onChange={x=>setCiclo(Number(x.target.value))}><option value={7}>Semanal</option><option value={14}>Rotativo de 14 días</option></select></label></div>
  <div className="space-y-1 max-h-80 overflow-y-auto">{Array.from({length:ciclo},(_,i)=><div key={i} className="grid grid-cols-[70px_1fr_1fr] gap-2 items-center text-xs">
   <span className="font-bold">Día {i+1}</span>
   <select className={input} value={dias[i]?.plantilla_id||''} onChange={x=>setDias({...dias,[i]:{plantilla_id:x.target.value,sede_id:dias[i]?.sede_id||e.sede_id}})}><option value="">Descanso</option>{activos.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
   <select className={input} value={dias[i]?.sede_id||e.sede_id} disabled={!dias[i]?.plantilla_id} onChange={x=>setDias({...dias,[i]:{...dias[i],sede_id:x.target.value}})}>{v.sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>)}</div>
  {ciclo===7&&<p className="text-[11px] text-gray-500">Si la fecha de inicio es lunes, el día 1 es lunes.</p>}
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  <button type="button" onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Guardar horario</button>
 </Modal>;
}

function FormCambio({c,v,onClose,onDone}:{c:{emp:VistaHorarios['empleados'][number];fecha:string};v:VistaHorarios;onClose:()=>void;onDone:()=>void}){
 const previos=v.cambios.filter(x=>x.empleado_id===c.emp.id&&x.fecha===c.fecha);
 const [f,setF]=useState({tipo:'turno',plantilla_id:v.plantillas.find(p=>p.activa)?.id||'',sede_id:c.emp.sede_id,nota:''}),[error,setError]=useState('');
 const guardar=async()=>{setError('');try{await thPost('cambio_guardar',{...f,empleado_id:c.emp.id,fecha:c.fecha});onDone();}catch(e){setError((e as Error).message);}};
 const anular=async(id:string)=>{setError('');try{await thPost('cambio_anular',{id});onDone();}catch(e){setError((e as Error).message);}};
 return <Modal titulo={`${c.emp.nombre} · ${fechaCorta(c.fecha)}`} onClose={onClose}>
  {previos.map(x=><p key={x.id} className="text-sm flex justify-between">Cambio puntual: {x.tipo==='descanso'?'Descanso':v.plantillas.find(p=>p.id===x.plantilla_id)?.nombre}<button type="button" className="text-xs font-black text-rose-700" onClick={()=>void anular(x.id)}>Quitar cambio</button></p>)}
  <select className={`${input} w-full`} value={f.tipo} onChange={e=>setF({...f,tipo:e.target.value})}><option value="turno">Otro turno u otra sede</option><option value="descanso">Descanso ese día</option></select>
  {f.tipo==='turno'&&<div className="grid grid-cols-2 gap-2"><select className={input} value={f.plantilla_id} onChange={e=>setF({...f,plantilla_id:e.target.value})}>{v.plantillas.filter(p=>p.activa).map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
   <select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}>{v.sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>}
  <input className={`${input} w-full`} placeholder="Nota (opcional)" value={f.nota} onChange={e=>setF({...f,nota:e.target.value})}/>
  {error&&<p className="text-xs font-bold text-red-600">{error}</p>}
  <button type="button" onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Guardar cambio puntual</button>
 </Modal>;
}

type VistaConfig={config:{tolerancia_min:number;precision_max_m:number;exigir_celular:boolean;exoneracion_114:boolean;horas_extra_min:number};finanzas:boolean;
 sedes:{id:string;nombre:string;latitud:number|null;longitud:number|null;radio_m:number;qr:{codigo:string;version:number;created_at:string}|null}[]};
function Sedes({panel,finanzas,onDone}:{panel:Panel|null;finanzas:boolean;onDone:()=>void}){
 const [v,setV]=useState<VistaConfig|null>(null),[error,setError]=useState(''),[aviso,setAviso]=useState('');
 const cargar=useCallback(async()=>{try{setV(await thGet<VistaConfig>('config'));setError('');}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[cargar]);
 const ubicar=(s:VistaConfig['sedes'][number])=>{setError('');if(!navigator.geolocation)return setError('Este equipo no da ubicación.');
  navigator.geolocation.getCurrentPosition(async p=>{if(p.coords.accuracy>100&&!confirm(`La ubicación tiene una precisión de ${Math.round(p.coords.accuracy)} m. ¿Guardarla igual?`))return;
   try{await thPost('sede_ubicacion',{sede_id:s.id,latitud:p.coords.latitude,longitud:p.coords.longitude,radio_m:s.radio_m});setAviso(`Ubicación de ${s.nombre} guardada.`);void cargar();}catch(e){setError((e as Error).message);}},
   ()=>setError('No se pudo leer la ubicación: permite el acceso a la ubicación en el navegador.'),{enableHighAccuracy:true,timeout:20000,maximumAge:0});};
 const radio=async(s:VistaConfig['sedes'][number])=>{const r=prompt('Radio permitido en metros (20 a 2.000):',String(s.radio_m));if(!r)return;
  try{await thPost('sede_ubicacion',{sede_id:s.id,latitud:s.latitud,longitud:s.longitud,radio_m:Number(r)});void cargar();}catch(e){setError((e as Error).message);}};
 const rotar=async(s:VistaConfig['sedes'][number])=>{if(s.qr&&!confirm(`¿Rotar el QR de ${s.nombre}? El actual deja de servir al instante y debes imprimir el nuevo.`))return;
  try{await thPost('qr_rotar',{sede_id:s.id});void cargar();}catch(e){setError((e as Error).message);}};
 const imprimir=async(s:VistaConfig['sedes'][number])=>{if(!s.qr)return;const url=`${window.location.origin}/dashboard/marcar?q=${s.qr.codigo}`,img=await QRCode.toDataURL(url,{width:640,margin:1});
  const w=window.open('','_blank');if(!w)return;w.document.write(`<html><head><title>QR ${s.nombre}</title></head><body style="font-family:sans-serif;text-align:center;padding:40px">
   <h1 style="color:#be123c">Ámbar Couture · ${s.nombre}</h1><p style="font-size:20px">Escanea para registrar tu <b>entrada</b> y tu <b>salida</b></p><img src="${img}" style="width:420px"/><p>Versión ${s.qr.version} · ${new Date().toLocaleDateString('es-CO')}</p>
   <script>setTimeout(()=>print(),400)</script></body></html>`);w.document.close();};
 const celular=async(id:string,decision:'revocar')=>{const m=prompt('Motivo para desvincular (mínimo 5 caracteres):');if(!m||m.trim().length<5)return;try{await thPost('dispositivo',{id,decision,motivo:m});onDone();}catch(e){setError((e as Error).message);}};
 if(!v)return error?<p className="text-sm font-bold text-red-600">{error}</p>:<p className="text-sm text-gray-500">Cargando…</p>;
 return <div className="space-y-3">{error&&<p className="text-sm font-bold text-red-600">{error}</p>}{aviso&&<p className="text-sm font-bold text-emerald-700">{aviso}</p>}
  <Bloque titulo="Sedes y QR" vacio="">
   <p className="text-xs text-gray-500 mb-2">1) Estando en la sede, toca <b>Usar mi ubicación actual</b>. 2) <b>Generar QR</b> e <b>Imprimir QR</b>, y pégalo en la entrada. Si el QR se filtra o se daña, <b>Rotar QR</b>.</p>
   {v.sedes.map(s=><div key={s.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
    <span><b>{s.nombre}</b><span className="block text-xs text-gray-500">{s.latitud!=null?`Ubicación ${Number(s.latitud).toFixed(5)}, ${Number(s.longitud).toFixed(5)} · radio ${s.radio_m} m`:'Sin ubicación: nadie puede marcar aquí todavía'}{s.qr?` · QR versión ${s.qr.version}`:' · sin QR'}</span></span>
    <span className="flex flex-wrap gap-2"><button type="button" className={`${boton} border`} onClick={()=>ubicar(s)}>Usar mi ubicación actual</button>
     {s.latitud!=null&&<button type="button" className={`${boton} border`} onClick={()=>void radio(s)}>Radio</button>}
     <button type="button" className={`${boton} border`} onClick={()=>void rotar(s)}>{s.qr?'Rotar QR':'Generar QR'}</button>
     {s.qr&&<button type="button" className={`${boton} bg-rose-600 text-white`} onClick={()=>void imprimir(s)}>Imprimir QR</button>}</span></div>)}</Bloque>
  <Bloque titulo="Celulares vinculados" vacio="Aún nadie ha vinculado su celular.">{(panel?.celulares||[]).map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm">
   <span><b>{c.nombre}</b> · {c.etiqueta} · {c.estado==='activo'?'Activo':'Pendiente'}{c.ultimo_uso_at&&<span className="text-xs text-gray-500"> · último uso {new Date(c.ultimo_uso_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</span>}</span>
   <button type="button" className={`${boton} border text-rose-700`} onClick={()=>void celular(c.id,'revocar')}>Desvincular</button></div>)}</Bloque>
  <Bloque titulo="Marcar sin celular vinculado" vacio="">
   <p className="text-xs text-gray-500 mb-2">Solo para quien no tiene celular propio: marca con su usuario desde cualquier equipo, pero siempre dentro de la sede (ubicación).</p>
   {(panel?.filas||[]).map(f=><label key={f.empleado_id} className="flex gap-2 items-center text-sm py-1"><input type="checkbox" checked={!f.exigir_celular} onChange={async e=>{try{await thPost('empleado_celular',{empleado_id:f.empleado_id,exigir:!e.target.checked});onDone();}catch(x){setError((x as Error).message);}}}/>{f.nombre}</label>)}</Bloque>
  {finanzas&&<ConfigGeneral c={v.config} onDone={()=>void cargar()}/>}
 </div>;
}

function ConfigGeneral({c,onDone}:{c:VistaConfig['config'];onDone:()=>void}){
 const [f,setF]=useState(c),[msg,setMsg]=useState('');
 const guardar=async()=>{setMsg('');try{await thPost('config_guardar',f);setMsg('Guardado.');onDone();}catch(e){setMsg((e as Error).message);}};
 const num=(k:'tolerancia_min'|'precision_max_m'|'horas_extra_min',l:string)=><label className="text-xs font-bold text-gray-600">{l}<input className={`${input} w-full`} inputMode="numeric" value={String(f[k])} onChange={e=>setF({...f,[k]:Number(e.target.value.replace(/\D/g,''))})}/></label>;
 return <Bloque titulo="Configuración (administración y contabilidad)" vacio="">
  <div className="grid sm:grid-cols-3 gap-2">{num('tolerancia_min','Tolerancia de llegada tarde (min)')}{num('precision_max_m','Precisión mínima del GPS (m)')}{num('horas_extra_min','Horas extra desde (min)')}</div>
  <label className="flex gap-2 items-center text-sm mt-2"><input type="checkbox" checked={f.exigir_celular} onChange={e=>setF({...f,exigir_celular:e.target.checked})}/>Exigir celular vinculado para marcar</label>
  <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={f.exoneracion_114} onChange={e=>setF({...f,exoneracion_114:e.target.checked})}/>La empresa aplica la exoneración del art. 114-1 del E.T. (confírmalo con la contadora)</label>
  <div className="flex gap-2 items-center mt-2"><button type="button" onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Guardar configuración</button>{msg&&<span className="text-xs font-bold text-gray-600">{msg}</span>}</div>
 </Bloque>;
}

type FilaReporte={nombre:string;cargo:string;sede:string;dias:number;minutos:number;programado:number;tardanzas:number;ausencias:number;dias_novedad:number;por_revisar:number;extra_detectada:number;extra_aprobada:number;extra_pendiente:number;sin_horario:boolean};
function Reporte(){
 const h=hoyBogota(),[desde,setDesde]=useState(`${h.slice(0,7)}-01`),[hasta,setHasta]=useState(h),[filas,setFilas]=useState<FilaReporte[]|null>(null),[error,setError]=useState('');
 const ver=async()=>{setError('');try{setFilas((await thGet<{filas:FilaReporte[]}>('reporte',{desde,hasta})).filas);}catch(e){setError((e as Error).message);}};
 const total=useMemo(()=>filas?filas.reduce((a,f)=>({m:a.m+f.minutos,t:a.t+f.tardanzas,au:a.au+f.ausencias,x:a.x+f.extra_aprobada}),{m:0,t:0,au:0,x:0}):null,[filas]);
 const excel=async()=>{if(!filas)return;const {default:writeXlsxFile}=await import('write-excel-file');
  const cab=['Persona','Cargo','Sede','Días con jornada','Horas trabajadas','Horas programadas','Llegadas tarde','Ausencias','Días de novedad','Jornadas por revisar','Extra detectada (h)','Extra aprobada (h)','Extra pendiente (h)'].map(value=>({value,fontWeight:'bold' as const}));
  const h2=(m:number)=>Math.round(m/6)/10;
  await writeXlsxFile([cab,...filas.map(f=>[f.nombre,f.cargo,f.sede,f.dias,h2(f.minutos),h2(f.programado),f.tardanzas,f.ausencias,f.dias_novedad,f.por_revisar,h2(f.extra_detectada),h2(f.extra_aprobada),h2(f.extra_pendiente)].map(value=>({value})))] as never,{fileName:`asistencia-${desde}-a-${hasta}.xlsx`});};
 return <div className="space-y-3">
  <div className="flex flex-wrap gap-2 items-center bg-white border rounded-2xl p-2">
   <label className="text-xs font-bold text-gray-600 flex gap-1 items-center">Desde<input type="date" className={input} value={desde} onChange={e=>setDesde(e.target.value)}/></label>
   <label className="text-xs font-bold text-gray-600 flex gap-1 items-center">Hasta<input type="date" className={input} value={hasta} onChange={e=>setHasta(e.target.value)}/></label>
   <button type="button" onClick={()=>void ver()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Ver reporte</button>
   {filas&&<button type="button" onClick={()=>void excel()} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-700 ml-auto">Descargar Excel</button>}</div>
  {error&&<p className="text-sm font-bold text-red-600">{error}</p>}
  {filas&&total&&<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{([['Horas trabajadas',horasMin(total.m)],['Llegadas tarde',String(total.t)],['Ausencias sin novedad',String(total.au)],['Extra aprobada',horasMin(total.x)]] as const).map(([l,x])=>
   <div key={l} className="bg-white border rounded-2xl p-3"><p className="text-xs font-bold text-gray-500">{l}</p><p className="text-xl font-black text-gray-900">{x}</p></div>)}</div>}
  {filas&&<div className="bg-white border rounded-2xl p-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-2">Persona</th><th>Días</th><th>Trabajado</th><th>Programado</th><th>Tarde</th><th>Ausencias</th><th>Novedad</th><th>Extra aprobada</th><th>Extra pendiente</th></tr></thead>
   <tbody>{filas.map((f,i)=><tr key={i} className="border-t"><td className="py-2"><b>{f.nombre}</b><span className="block text-xs text-gray-400">{f.sede}{f.sin_horario?' · sin horario':''}</span></td><td>{f.dias}</td><td>{horasMin(f.minutos)}</td><td>{horasMin(f.programado)}</td>
    <td>{f.tardanzas}</td><td>{f.ausencias}</td><td>{f.dias_novedad}</td><td>{horasMin(f.extra_aprobada)}</td><td>{f.extra_pendiente?horasMin(f.extra_pendiente):'—'}</td></tr>)}</tbody></table></div>}
 </div>;
}

function Bloque({titulo,vacio,accion,children}:{titulo:string;vacio:string;accion?:React.ReactNode;children:React.ReactNode}){
 const hay=Array.isArray(children)?children.flat().some(Boolean):!!children;
 return <div className="bg-white border rounded-2xl p-4"><div className="flex justify-between items-center mb-2"><p className="font-black text-gray-900">{titulo}</p>{accion}</div>{hay?children:<p className="text-sm text-gray-500">{vacio}</p>}</div>;
}
function Modal({titulo,children,onClose}:{titulo:string;children:React.ReactNode;onClose:()=>void}){
 return <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" onClick={onClose}><div className="bg-white rounded-2xl p-5 w-full max-w-lg max-h-[92vh] overflow-y-auto space-y-3" onClick={e=>e.stopPropagation()}>
  <h3 className="font-black text-lg">{titulo}</h3>{children}</div></div>;
}

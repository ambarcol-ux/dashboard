'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {FileSignature} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import RrhhModal,{rrhhInput as input,fechaCo,hoyBogota} from '@/components/rrhh/RrhhModal';
import {supabase} from '@/lib/supabase';
import {TIPOS_CONTRATO,CONTRATO_CON_FIN,estadoContrato,type TipoContrato} from '@/lib/rrhh';
import {subirDocumentoRrhh,abrirDocumentoRrhh} from '@/lib/rrhh-files';

type Emp={id:string;nombre:string;documento:string;cargo:string;sede_id:string;activo:boolean;fecha_ingreso:string|null;tipo_contrato:TipoContrato|null;contrato_inicio:string|null;
 contrato_fin:string|null;periodo_prueba_fin:string|null;contrato_path:string|null;terminado_fecha:string|null;terminado_motivo:string|null};
type Evento={id:string;empleado_id:string;tipo:'inicio'|'prorroga'|'otrosi'|'terminacion';fecha:string;fin_nuevo:string|null;descripcion:string|null;archivo_path:string|null};
const EVENTOS={inicio:'Inicio',prorroga:'Prórroga',otrosi:'Otrosí',terminacion:'Terminación'};
const TONOS={ok:'bg-emerald-100 text-emerald-800',aviso:'bg-amber-100 text-amber-800',alerta:'bg-red-100 text-red-800',gris:'bg-gray-100 text-gray-600'};
const ACEPTA='application/pdf,image/jpeg,image/png,image/webp';

/** Recursos humanos › Contratos laborales: contract of each Nómina employee (type, dates, trial period, signed file), extensions,
 *  amendments and termination, with alerts before the end date. Administration and accounting only. */
export default function ContratosLaboralesPage(){
 return <SupplierShell activePage="contratos_laborales" crumb="Recursos humanos / Contratos laborales" title="Contratos laborales" icon={<FileSignature/>} adminOnly permiso="panel.contratos_laborales"
  description="Tipo de contrato, fechas, periodo de prueba y contrato firmado de cada empleada, con prórrogas, otrosíes y terminación. Avisa 45 días antes de que venza un contrato.">
  {()=><Contratos/>}
 </SupplierShell>;
}

function Contratos(){
 const [emps,setEmps]=useState<Emp[]>([]),[eventos,setEventos]=useState<Evento[]>([]),[sedes,setSedes]=useState<{id:string;nombre:string}[]>([]),[error,setError]=useState('');
 const [verTerminados,setVerTerminados]=useState(false),[editar,setEditar]=useState<Emp|null>(null),[evento,setEvento]=useState<{e:Emp;tipo:'prorroga'|'otrosi'|'terminacion'}|null>(null),[historial,setHistorial]=useState<Emp|null>(null);
 const hoy=hoyBogota();
 const load=useCallback(async()=>{
  const [{data:e,error:x},{data:v},{data:s}]=await Promise.all([
   supabase.from('nomina_empleados').select('id,nombre,documento,cargo,sede_id,activo,fecha_ingreso,tipo_contrato,contrato_inicio,contrato_fin,periodo_prueba_fin,contrato_path,terminado_fecha,terminado_motivo').order('nombre'),
   supabase.from('rrhh_contrato_eventos').select('id,empleado_id,tipo,fecha,fin_nuevo,descripcion,archivo_path').order('fecha'),
   supabase.from('sedes').select('id,nombre').order('nombre'),
  ]);
  if(x)setError(x.message);else setError('');
  setEmps((e||[]) as Emp[]);setEventos((v||[]) as Evento[]);setSedes((s||[]) as {id:string;nombre:string}[]);
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const sede=(id:string)=>sedes.find(s=>s.id===id)?.nombre||'—';
 const lista=emps.filter(e=>verTerminados||(e.activo&&!e.terminado_fecha));
 const abrir=async(ruta:string)=>{try{await abrirDocumentoRrhh(ruta);}catch(e){setError(e instanceof Error?e.message:'No se pudo abrir.');}};
 const listo=()=>{setEditar(null);setEvento(null);void load();};
 return <div className="space-y-4">
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex flex-wrap items-center justify-between gap-2">
   <p className="text-xs text-gray-500">Las empleadas se crean en <Link href="/dashboard/nomina" className="underline font-bold">Nómina › Empleadas</Link>. Aquí se registra su contrato.</p>
   <label className="flex gap-2 items-center text-xs font-bold text-gray-600"><input type="checkbox" checked={verTerminados} onChange={e=>setVerTerminados(e.target.checked)}/>Ver también terminados e inactivas</label>
  </div>
  {!lista.length?<p className="bg-white rounded-2xl border p-4 text-sm text-gray-500">No hay empleadas. Agrégalas primero en Nómina › Empleadas.</p>:
  <div className="grid gap-3 md:grid-cols-2">{lista.map(e=>{const st=estadoContrato(e,hoy);const ev=eventos.filter(x=>x.empleado_id===e.id);
   return <div key={e.id} className="bg-white rounded-2xl border p-4 space-y-2">
    <div className="flex items-start justify-between gap-2"><div><p className="font-black text-gray-900">{e.nombre}</p><p className="text-xs text-gray-500">{e.cargo} · {sede(e.sede_id)} · CC {e.documento}</p></div>
     <span className={`px-2 py-1 rounded-full text-[11px] font-black text-right ${TONOS[st.tono]}`}>{st.texto}</span></div>
    {e.tipo_contrato&&<p className="text-sm text-gray-700"><b>{TIPOS_CONTRATO[e.tipo_contrato]}</b> · desde {fechaCo(e.contrato_inicio)}{e.contrato_fin?` hasta ${fechaCo(e.contrato_fin)}`:''}{e.periodo_prueba_fin?` · prueba hasta ${fechaCo(e.periodo_prueba_fin)}`:''}</p>}
    {e.terminado_motivo&&<p className="text-xs text-gray-500">Motivo: {e.terminado_motivo}</p>}
    <div className="flex flex-wrap gap-2 text-xs font-black">
     {!e.terminado_fecha&&<button type="button" onClick={()=>setEditar(e)} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white">{e.tipo_contrato?'Editar contrato':'Registrar contrato'}</button>}
     {!e.terminado_fecha&&e.tipo_contrato&&e.contrato_fin&&<button type="button" onClick={()=>setEvento({e,tipo:'prorroga'})} className="px-3 py-1.5 rounded-lg border text-gray-700">Prórroga</button>}
     {!e.terminado_fecha&&e.tipo_contrato&&<button type="button" onClick={()=>setEvento({e,tipo:'otrosi'})} className="px-3 py-1.5 rounded-lg border text-gray-700">Otrosí</button>}
     {!e.terminado_fecha&&e.tipo_contrato&&<button type="button" onClick={()=>setEvento({e,tipo:'terminacion'})} className="px-3 py-1.5 rounded-lg border text-red-700">Terminar contrato</button>}
     {e.contrato_path&&<button type="button" onClick={()=>void abrir(e.contrato_path!)} className="px-3 py-1.5 rounded-lg border text-gray-700">Ver contrato firmado</button>}
     {ev.length>0&&<button type="button" onClick={()=>setHistorial(e)} className="px-3 py-1.5 rounded-lg border text-gray-700">Historial ({ev.length})</button>}
    </div>
   </div>;})}</div>}
  {editar&&<FormContrato e={editar} onClose={()=>setEditar(null)} onDone={listo}/>}
  {evento&&<FormEvento e={evento.e} tipo={evento.tipo} onClose={()=>setEvento(null)} onDone={listo}/>}
  {historial&&<RrhhModal titulo={`Historial del contrato · ${historial.nombre}`} onClose={()=>setHistorial(null)}>
   {eventos.filter(x=>x.empleado_id===historial.id).map(x=><div key={x.id} className="border-b last:border-0 py-2 text-sm">
    <p className="font-black text-gray-900">{EVENTOS[x.tipo]} · {fechaCo(x.fecha)}{x.fin_nuevo?` · nuevo fin ${fechaCo(x.fin_nuevo)}`:''}</p>
    {x.descripcion&&<p className="text-xs text-gray-600">{x.descripcion}</p>}
    {x.archivo_path&&<button type="button" onClick={()=>void abrir(x.archivo_path!)} className="text-xs font-black text-rose-600 underline">Ver documento</button>}
   </div>)}
  </RrhhModal>}
 </div>;
}

function FormContrato({e,onClose,onDone}:{e:Emp;onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({tipo:(e.tipo_contrato||'termino_fijo') as TipoContrato,inicio:e.contrato_inicio||e.fecha_ingreso||'',fin:e.contrato_fin||'',prueba:e.periodo_prueba_fin||''});
 const [archivo,setArchivo]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const conFin=CONTRATO_CON_FIN.includes(f.tipo)||f.tipo==='obra_labor';
 const guardar=async()=>{setBusy(true);setError('');
  try{
   const ruta=archivo?await subirDocumentoRrhh(e.id,archivo):null;
   const {error:x}=await supabase.rpc('rrhh_contrato_guardar',{p_empleado:e.id,p:{tipo_contrato:f.tipo,contrato_inicio:f.inicio,contrato_fin:conFin?f.fin||null:null,periodo_prueba_fin:f.prueba||null,contrato_path:ruta}});
   if(x)throw x;onDone();
  }catch(x){setError(x instanceof Error?x.message:'No se pudo guardar.');}
  setBusy(false);};
 return <RrhhModal titulo={`Contrato · ${e.nombre}`} onClose={onClose}>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Tipo de contrato<select className={input} value={f.tipo} onChange={x=>setF({...f,tipo:x.target.value as TipoContrato})}>{Object.entries(TIPOS_CONTRATO).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Fecha de inicio<input type="date" className={input} value={f.inicio} onChange={x=>setF({...f,inicio:x.target.value})}/></label>
   {conFin&&<label className="text-xs font-bold text-gray-600">Fecha de fin{f.tipo==='obra_labor'?' (opcional)':''}<input type="date" className={input} value={f.fin} min={f.inicio} onChange={x=>setF({...f,fin:x.target.value})}/></label>}
   <label className="text-xs font-bold text-gray-600">Fin del periodo de prueba (opcional, máximo 2 meses)<input type="date" className={input} value={f.prueba} min={f.inicio} onChange={x=>setF({...f,prueba:x.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Contrato firmado (PDF o foto){e.contrato_path?' · ya hay uno; sube otro solo para reemplazarlo':''}<input type="file" accept={ACEPTA} className="block mt-1 text-sm" onChange={x=>setArchivo(x.target.files?.[0]||null)}/></label>
  </div>
  {f.tipo==='termino_fijo'&&<p className="text-xs text-gray-500">Término fijo: si no se avisa por escrito con 30 días de anticipación que no se renueva, se prorroga solo por el mismo tiempo. El ERP avisa 45 días antes.</p>}
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!f.inicio||(CONTRATO_CON_FIN.includes(f.tipo)&&!f.fin)} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </RrhhModal>;
}

function FormEvento({e,tipo,onClose,onDone}:{e:Emp;tipo:'prorroga'|'otrosi'|'terminacion';onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({fecha:hoyBogota(),fin:'',desc:''}),[archivo,setArchivo]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const titulo={prorroga:'Prórroga',otrosi:'Otrosí',terminacion:'Terminar contrato'}[tipo];
 const guardar=async()=>{setBusy(true);setError('');
  try{
   const ruta=archivo?await subirDocumentoRrhh(e.id,archivo):null;
   const {error:x}=await supabase.rpc('rrhh_contrato_evento',{p_empleado:e.id,p:{tipo,fecha:f.fecha,fin_nuevo:tipo==='prorroga'?f.fin:null,descripcion:f.desc,archivo_path:ruta}});
   if(x)throw x;onDone();
  }catch(x){setError(x instanceof Error?x.message:'No se pudo guardar.');}
  setBusy(false);};
 const ok=!!f.fecha&&(tipo==='prorroga'?!!f.fin:f.desc.trim().length>=5);
 return <RrhhModal titulo={`${titulo} · ${e.nombre}`} onClose={onClose}>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">{tipo==='terminacion'?'Último día de trabajo':'Fecha del documento'}<input type="date" className={input} value={f.fecha} onChange={x=>setF({...f,fecha:x.target.value})}/></label>
   {tipo==='prorroga'&&<label className="text-xs font-bold text-gray-600">Nueva fecha de fin (hoy vence el {fechaCo(e.contrato_fin)})<input type="date" className={input} value={f.fin} min={e.contrato_fin||undefined} onChange={x=>setF({...f,fin:x.target.value})}/></label>}
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">{tipo==='otrosi'?'Qué cambia (ej.: nuevo sueldo, cargo u horario)':tipo==='terminacion'?'Motivo (ej.: vencimiento del plazo, renuncia, mutuo acuerdo)':'Nota (opcional)'}
    <input className={input} value={f.desc} onChange={x=>setF({...f,desc:x.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Documento firmado (opcional, PDF o foto)<input type="file" accept={ACEPTA} className="block mt-1 text-sm" onChange={x=>setArchivo(x.target.files?.[0]||null)}/></label>
  </div>
  {tipo==='otrosi'&&<p className="text-xs text-gray-500">Si el otrosí cambia el sueldo o el cargo, actualízalo también en Nómina › Empleadas.</p>}
  {tipo==='terminacion'&&<p className="text-xs text-red-700 font-bold">La empleada queda inactiva en Nómina. Liquida su último periodo y sus prestaciones antes de pagarle.</p>}
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!ok} onClick={()=>void guardar()} className={`px-4 py-2 rounded-xl text-white text-sm font-black disabled:opacity-40 ${tipo==='terminacion'?'bg-red-600':'bg-rose-600'}`}>{busy?'Guardando…':'Guardar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </RrhhModal>;
}

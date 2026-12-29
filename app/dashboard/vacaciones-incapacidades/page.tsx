'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {CalendarHeart} from 'lucide-react';
import Link from 'next/link';
import SupplierShell from '@/components/suppliers/SupplierShell';
import RrhhModal,{rrhhInput as input,fechaCo,hoyBogota} from '@/components/rrhh/RrhhModal';
import {supabase} from '@/lib/supabase';
import {TIPOS_AUSENCIA,diasCruce,diasEntre,diasHabiles,saldoVacaciones,type Ausencia,type TipoAusencia} from '@/lib/rrhh';
import {subirDocumentoRrhh,abrirDocumentoRrhh} from '@/lib/rrhh-files';

type Emp={id:string;nombre:string;cargo:string;sede_id:string;activo:boolean;fecha_ingreso:string|null;contrato_inicio:string|null;terminado_fecha:string|null};
type Fila=Ausencia&{entidad:string|null;soporte_path:string|null;nota:string|null;anulado_motivo:string|null};
const ACEPTA='application/pdf,image/jpeg,image/png,image/webp';
const finMes=(mes:string)=>{const [y,m]=mes.split('-').map(Number);return `${mes}-${String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0')}`;};

/** Recursos humanos › Vacaciones e incapacidades: absences of each Nómina employee with their support, vacation balance and a
 *  monthly calendar per store. Unpaid licences are discounted in Nómina. Administration and accounting only. */
export default function AusenciasPage(){
 return <SupplierShell activePage="ausencias" crumb="Recursos humanos / Vacaciones e incapacidades" title="Vacaciones e incapacidades" icon={<CalendarHeart/>} adminOnly permiso="panel.ausencias"
  description="Vacaciones, incapacidades y licencias de cada empleada con su soporte, el saldo de vacaciones y el calendario de ausencias por sede. Las licencias no remuneradas se descuentan solas en Nómina.">
  {()=><Ausencias/>}
 </SupplierShell>;
}

function Ausencias(){
 const [tab,setTab]=useState<'registro'|'saldos'|'calendario'>('registro'),[emps,setEmps]=useState<Emp[]>([]),[filas,setFilas]=useState<Fila[]>([]),[sedes,setSedes]=useState<{id:string;nombre:string}[]>([]);
 const [pendientes,setPendientes]=useState(0),[error,setError]=useState(''),[editar,setEditar]=useState<Partial<Fila>|null>(null),[anular,setAnular]=useState<Fila|null>(null),[verAnuladas,setVerAnuladas]=useState(false);
 const hoy=hoyBogota(),[mes,setMes]=useState(hoy.slice(0,7));
 const load=useCallback(async()=>{
  const [{data:e,error:x},{data:a},{count:pend},{data:s}]=await Promise.all([
   supabase.from('nomina_empleados').select('id,nombre,cargo,sede_id,activo,fecha_ingreso,contrato_inicio,terminado_fecha').order('nombre'),
   supabase.from('rrhh_ausencias').select('id,empleado_id,tipo,desde,hasta,dias_habiles,remunerada,entidad,soporte_path,nota,anulado_at,anulado_motivo').eq('estado','aprobada').order('desde',{ascending:false}),
   // Solicitudes de la empleada aún sin decidir (se aprueban en Control de asistencia › Por aprobar).
   supabase.from('rrhh_ausencias').select('id',{count:'exact',head:true}).eq('estado','pendiente').is('anulado_at',null),
   supabase.from('sedes').select('id,nombre').order('nombre'),
  ]);
  if(x)setError(x.message);else setError('');
  setEmps((e||[]) as Emp[]);setPendientes(pend||0);setFilas((a||[]) as Fila[]);setSedes((s||[]) as {id:string;nombre:string}[]);
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const emp=(id:string)=>emps.find(e=>e.id===id);
 const sede=(id:string)=>sedes.find(s=>s.id===id)?.nombre||'—';
 const activas=emps.filter(e=>e.activo&&!e.terminado_fecha);
 const abrir=async(r:string)=>{try{await abrirDocumentoRrhh(r);}catch(e){setError(e instanceof Error?e.message:'No se pudo abrir.');}};
 return <div className="space-y-4">
  {pendientes>0&&<Link href="/dashboard/horarios" className="block bg-amber-50 border border-amber-200 rounded-2xl p-3 text-sm font-bold text-amber-900">{pendientes} solicitud(es) de permisos o vacaciones pedidas desde el celular esperan aprobación en Control de asistencia › Por aprobar →</Link>}
  <div className="flex flex-wrap gap-2">{([['registro','Registro'],['saldos','Saldo de vacaciones'],['calendario','Calendario del mes']] as const).map(([k,l])=>
   <button key={k} type="button" onClick={()=>setTab(k)} className={`px-4 py-2 rounded-xl text-sm font-black ${tab===k?'bg-rose-600 text-white':'bg-white border text-gray-600'}`}>{l}</button>)}</div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  {tab==='registro'&&<div className="bg-white rounded-2xl border p-4 space-y-3">
   <div className="flex flex-wrap justify-between items-center gap-2"><p className="font-black text-gray-900">Ausencias registradas</p>
    <div className="flex items-center gap-3"><label className="flex gap-2 items-center text-xs font-bold text-gray-600"><input type="checkbox" checked={verAnuladas} onChange={e=>setVerAnuladas(e.target.checked)}/>Ver anuladas</label>
     <button type="button" disabled={!activas.length} onClick={()=>setEditar({empleado_id:activas[0]?.id,tipo:'vacaciones',desde:hoy,hasta:hoy})} className="px-3 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">+ Registrar ausencia</button></div></div>
   {!filas.filter(f=>verAnuladas||!f.anulado_at).length?<p className="text-sm text-gray-500">Aún no hay ausencias registradas.</p>:
   <div className="space-y-2">{filas.filter(f=>verAnuladas||!f.anulado_at).map(f=>{const e=emp(f.empleado_id);return <div key={f.id} className={`flex flex-wrap items-center justify-between gap-2 border-b last:border-0 py-2 ${f.anulado_at?'opacity-50':''}`}>
    <div className="min-w-0"><p className="text-sm font-black text-gray-900">{e?.nombre||'—'} <span className="text-xs font-bold text-gray-400">· {e?sede(e.sede_id):''}</span></p>
     <p className="text-xs text-gray-600"><span className={`px-2 py-0.5 rounded-full font-black ${TIPOS_AUSENCIA[f.tipo].color}`}>{TIPOS_AUSENCIA[f.tipo].label}</span> {fechaCo(f.desde)} al {fechaCo(f.hasta)} · {diasEntre(f.desde,f.hasta)+1} días{f.dias_habiles?` (${f.dias_habiles} hábiles)`:''}{f.remunerada?'':' · no remunerada'}{f.entidad?` · ${f.entidad}`:''}{f.nota?` · ${f.nota}`:''}{f.anulado_at?` · anulada: ${f.anulado_motivo}`:''}</p></div>
    <div className="flex gap-2 text-xs font-black">{f.soporte_path&&<button type="button" onClick={()=>void abrir(f.soporte_path!)} className="px-3 py-1.5 rounded-lg border text-gray-700">Ver soporte</button>}
     {!f.anulado_at&&<><button type="button" onClick={()=>setEditar(f)} className="px-3 py-1.5 rounded-lg border text-gray-700">Editar</button><button type="button" onClick={()=>setAnular(f)} className="px-3 py-1.5 rounded-lg border text-red-700">Anular</button></>}</div>
   </div>;})}</div>}
  </div>}
  {tab==='saldos'&&<div className="bg-white rounded-2xl border p-4 overflow-x-auto">
   <p className="text-xs text-gray-500 mb-2">15 días hábiles por año trabajado, proporcional desde la fecha de ingreso (o el inicio del contrato), menos las vacaciones ya registradas. Un saldo negativo es un adelanto de vacaciones.</p>
   <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-2">Empleada</th><th>Sede</th><th>Ingreso</th><th className="text-right">Causados</th><th className="text-right">Tomados</th><th className="text-right">Saldo</th></tr></thead>
    <tbody>{activas.map(e=>{const ing=e.fecha_ingreso||e.contrato_inicio;const s=saldoVacaciones(ing,hoy,filas,e.id);return <tr key={e.id} className="border-t">
     <td className="py-2 font-bold">{e.nombre}</td><td>{sede(e.sede_id)}</td><td>{ing?fechaCo(ing):<span className="text-red-600 font-bold">Falta la fecha de ingreso</span>}</td>
     <td className="text-right">{s.causados}</td><td className="text-right">{s.tomados}</td><td className={`text-right font-black ${s.saldo>=15?'text-amber-700':s.saldo<0?'text-red-700':'text-gray-900'}`}>{s.saldo}</td></tr>;})}</tbody></table>
   <p className="text-xs text-gray-500 mt-2">En ámbar: ya tiene un año o más de vacaciones pendientes; conviene programarlas.</p>
  </div>}
  {tab==='calendario'&&<Calendario mes={mes} setMes={setMes} emps={activas} filas={filas.filter(f=>!f.anulado_at)} sedes={sedes}/>}
  {editar&&<FormAusencia f0={editar} emps={activas} filas={filas} onClose={()=>setEditar(null)} onDone={()=>{setEditar(null);void load();}}/>}
  {anular&&<FormAnular f={anular} nombre={emp(anular.empleado_id)?.nombre||''} onClose={()=>setAnular(null)} onDone={()=>{setAnular(null);void load();}}/>}
 </div>;
}

function Calendario({mes,setMes,emps,filas,sedes}:{mes:string;setMes:(m:string)=>void;emps:Emp[];filas:Fila[];sedes:{id:string;nombre:string}[]}){
 const d0=`${mes}-01`,d1=finMes(mes),n=Number(d1.slice(8));
 const dias=Array.from({length:n},(_,i)=>`${mes}-${String(i+1).padStart(2,'0')}`);
 const grupos=sedes.map(s=>({s,e:emps.filter(e=>e.sede_id===s.id)})).filter(g=>g.e.length);
 const de=(id:string,d:string)=>filas.find(f=>f.empleado_id===id&&f.desde<=d&&f.hasta>=d);
 const delMes=filas.filter(f=>diasCruce(f.desde,f.hasta,d0,d1)>0);
 return <div className="bg-white rounded-2xl border p-4 space-y-3">
  <label className="text-xs font-bold text-gray-600 inline-block">Mes<input type="month" className={input} value={mes} onChange={e=>e.target.value&&setMes(e.target.value)}/></label>
  {!delMes.length&&<p className="text-sm text-gray-500">Nadie tiene ausencias registradas este mes.</p>}
  <div className="overflow-x-auto">{grupos.map(({s,e})=><table key={s.id} className="text-[10px] mb-4"><thead><tr><th className="text-left text-xs font-black text-gray-900 pr-2 min-w-36">{s.nombre}</th>
   {dias.map(d=><th key={d} className={`w-6 text-center font-bold ${new Date(d+'T12:00:00Z').getUTCDay()===0?'text-gray-300':'text-gray-500'}`}>{Number(d.slice(8))}</th>)}</tr></thead>
   <tbody>{e.map(x=><tr key={x.id}><td className="pr-2 py-0.5 text-xs font-bold text-gray-700 whitespace-nowrap">{x.nombre}</td>
    {dias.map(d=>{const a=de(x.id,d);return <td key={d} title={a?TIPOS_AUSENCIA[a.tipo].label:''} className={`h-5 border border-white ${a?TIPOS_AUSENCIA[a.tipo].color:'bg-gray-50'}`}>{a?'●':''}</td>;})}</tr>)}</tbody></table>)}</div>
  <div className="flex flex-wrap gap-2 text-[11px]">{Object.values(TIPOS_AUSENCIA).map(t=><span key={t.label} className={`px-2 py-0.5 rounded-full font-bold ${t.color}`}>{t.label}</span>)}</div>
 </div>;
}

function FormAusencia({f0,emps,filas,onClose,onDone}:{f0:Partial<Fila>;emps:Emp[];filas:Fila[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({id:f0.id||'',empleado_id:f0.empleado_id||'',tipo:(f0.tipo||'vacaciones') as TipoAusencia,desde:f0.desde||'',hasta:f0.hasta||'',habiles:f0.dias_habiles?String(f0.dias_habiles):'',entidad:f0.entidad||'',nota:f0.nota||''});
 const [archivo,setArchivo]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const sugerido=useMemo(()=>f.desde&&f.hasta&&f.hasta>=f.desde?diasHabiles(f.desde,f.hasta):0,[f.desde,f.hasta]);
 const e=emps.find(x=>x.id===f.empleado_id);
 const saldo=e?saldoVacaciones(e.fecha_ingreso||e.contrato_inicio,hoyBogota(),filas.filter(x=>x.id!==f.id),e.id).saldo:0;
 const incap=f.tipo==='incapacidad_eps'||f.tipo==='incapacidad_arl';
 const guardar=async()=>{setBusy(true);setError('');
  try{
   const ruta=archivo?await subirDocumentoRrhh(f.empleado_id,archivo):null;
   const {error:x}=await supabase.rpc('rrhh_ausencia_guardar',{p:{id:f.id||null,empleado_id:f.empleado_id,tipo:f.tipo,desde:f.desde,hasta:f.hasta,dias_habiles:f.tipo==='vacaciones'?Number(f.habiles||sugerido):null,entidad:f.entidad,soporte_path:ruta,nota:f.nota}});
   if(x)throw x;onDone();
  }catch(x){setError(x instanceof Error?x.message:'No se pudo guardar.');}
  setBusy(false);};
 return <RrhhModal titulo={f.id?'Editar ausencia':'Registrar ausencia'} onClose={onClose}>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">Empleada<select className={input} value={f.empleado_id} onChange={x=>setF({...f,empleado_id:x.target.value})}>{emps.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Tipo<select className={input} value={f.tipo} onChange={x=>setF({...f,tipo:x.target.value as TipoAusencia})}>{Object.entries(TIPOS_AUSENCIA).map(([k,t])=><option key={k} value={k}>{t.label}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Desde<input type="date" className={input} value={f.desde} onChange={x=>setF({...f,desde:x.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Hasta (incluido)<input type="date" className={input} value={f.hasta} min={f.desde} onChange={x=>setF({...f,hasta:x.target.value})}/></label>
   {f.tipo==='vacaciones'&&<label className="text-xs font-bold text-gray-600">Días hábiles que toma (lunes a sábado sin festivos: {sugerido})<input type="number" min={1} className={input} value={f.habiles} placeholder={String(sugerido)} onChange={x=>setF({...f,habiles:x.target.value})}/></label>}
   {incap&&<label className="text-xs font-bold text-gray-600">{f.tipo==='incapacidad_arl'?'ARL':'EPS'}<input className={input} value={f.entidad} onChange={x=>setF({...f,entidad:x.target.value})}/></label>}
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Nota (opcional)<input className={input} value={f.nota} onChange={x=>setF({...f,nota:x.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Soporte (incapacidad, solicitud firmada… PDF o foto){f0.soporte_path?' · ya hay uno; sube otro solo para reemplazarlo':''}<input type="file" accept={ACEPTA} className="block mt-1 text-sm" onChange={x=>setArchivo(x.target.files?.[0]||null)}/></label>
  </div>
  {f.tipo==='vacaciones'&&e&&<p className={`text-xs font-bold ${saldo-Number(f.habiles||sugerido)<0?'text-red-700':'text-gray-500'}`}>Saldo antes de estas vacaciones: {saldo} días hábiles{saldo-Number(f.habiles||sugerido)<0?' · quedaría como adelanto':''}.</p>}
  {incap&&<p className="text-xs text-gray-500">{f.tipo==='incapacidad_eps'?'Enfermedad general: los 2 primeros días los paga la empresa y desde el 3.º la EPS (al menos 66,67 %). Contabilidad hace el cobro a la EPS con este soporte.':'Accidente o enfermedad laboral: la ARL paga el 100 % desde el día siguiente al accidente.'}</p>}
  {f.tipo==='licencia_no_remunerada'&&<p className="text-xs text-orange-700 font-bold">Estos días se descuentan solos en la nómina del periodo.</p>}
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!f.empleado_id||!f.desde||!f.hasta||f.hasta<f.desde} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </RrhhModal>;
}

function FormAnular({f,nombre,onClose,onDone}:{f:Fila;nombre:string;onClose:()=>void;onDone:()=>void}){
 const [motivo,setMotivo]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const ir=async()=>{setBusy(true);const {error:x}=await supabase.rpc('rrhh_ausencia_anular',{p_id:f.id,p_motivo:motivo});setBusy(false);if(x)setError(x.message);else onDone();};
 return <RrhhModal titulo={`Anular · ${TIPOS_AUSENCIA[f.tipo].label} de ${nombre}`} onClose={onClose}>
  <label className="block text-xs font-bold text-gray-600">Motivo<input className={input} value={motivo} onChange={e=>setMotivo(e.target.value)}/></label>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||motivo.trim().length<5} onClick={()=>void ir()} className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-black disabled:opacity-40">{busy?'Anulando…':'Anular'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </RrhhModal>;
}

'use client';
import MoneyInput from '@/components/MoneyInput';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {HandCoins} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import {supabase} from '@/lib/supabase';
import {CASH_METHODS,accountsFor,accountLabel,needsAccount,type CashAccount} from '@/lib/cash';
import {TIPOS_AUSENCIA,diasCruce,diasNoRemunerados,type Ausencia} from '@/lib/rrhh';
import PrenominaLegal,{ParametrosLegales,recargosDe} from '@/components/talento/PrenominaLegal';
import {NOMINA_TIPOS,calcularLinea,diasPeriodo,nominaCsv,totalesNomina,type NominaEmpleado,type NominaLinea,type NominaTipo} from '@/lib/nomina';

type Sede={id:string;nombre:string};
type Empleado=NominaEmpleado&{fecha_ingreso:string|null;notas:string|null;activo:boolean;horas_semanales:number|null;arl_clase:string;salario_integral:boolean};
type Periodo={id:string;mes:string;tipo:NominaTipo;desde:string;hasta:string;smmlv:number;auxilio_transporte:number;estado:'borrador'|'aprobada'|'pagada';pago_fecha:string|null};
type Fila=NominaLinea&{nombre:string;documento:string;cargo:string;sede_id:string;sueldo_basico:number};
type Entrada={dias:string;otros:string;otras:string;nota:string};
type Anticipo={id:string;sede_id:string;fecha:string;valor:number;descripcion:string};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
const celda='border border-gray-200 rounded-lg px-2 py-1 text-xs w-24 bg-white text-right';
const cop=(n:number)=>`$${Math.round(n||0).toLocaleString('es-CO')}`;
const hoyBogota=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const ESTADOS={borrador:['Borrador','bg-amber-100 text-amber-800'],aprobada:['Aprobada','bg-sky-100 text-sky-800'],pagada:['Pagada','bg-emerald-100 text-emerald-800']} as const;
const NUEVA={id:'',nombre:'',documento:'',cargo:'Asesora',sede_id:'',sueldo_basico:'',auxilio:'auto',fecha_ingreso:'',usuario_id:'',notas:'',activo:true,horas_semanales:'',arl_clase:'I',salario_integral:false};

/** Recursos humanos › Nómina: employees, monthly or fortnightly payroll in the format of the owner's spreadsheet and its payment
 *  (one expense per store in Cierres de caja, category «Nómina / anticipos»). Administration and accounting only. */
export default function NominaPage(){
 return <SupplierShell activePage="nomina" crumb="Recursos humanos / Nómina" title="Nómina" icon={<HandCoins/>} adminOnly permiso="panel.nomina"
  description="Empleadas, liquidación mensual o quincenal (básico, auxilio de transporte, prestaciones, salud y pensión) y pago de la nómina, que queda como egreso de cada sede en Cierres de caja.">
  {()=><Nomina/>}
 </SupplierShell>;
}

function Nomina(){
 const [tab,setTab]=useState<'liquidacion'|'empleadas'|'parametros'>('liquidacion'),[sedes,setSedes]=useState<Sede[]>([]),[empleados,setEmpleados]=useState<Empleado[]>([]);
 const [perfiles,setPerfiles]=useState<{id:string;nombre:string}[]>([]),[cuentas,setCuentas]=useState<CashAccount[]>([]),[error,setError]=useState('');
 const load=useCallback(async()=>{
  const [{data:e,error:x},{data:s},{data:p},{data:k}]=await Promise.all([
   supabase.from('nomina_empleados').select('id,usuario_id,nombre,documento,cargo,sede_id,sueldo_basico,auxilio_transporte,fecha_ingreso,activo,notas,horas_semanales,arl_clase,salario_integral').order('nombre'),
   supabase.from('sedes').select('id,nombre').order('nombre'),
   supabase.from('profiles').select('id,nombre').eq('activo',true).order('nombre'),
   supabase.rpc('cuentas_dinero_lista'),
  ]);
  if(x)setError(x.message);else setError('');
  setEmpleados(((e||[]) as Empleado[]).map(r=>({...r,sueldo_basico:Number(r.sueldo_basico)})));setSedes((s||[]) as Sede[]);
  setPerfiles(((p||[]) as {id:string;nombre:string|null}[]).map(r=>({id:r.id,nombre:r.nombre||'Sin nombre'})));setCuentas((Array.isArray(k)?k:[]) as CashAccount[]);
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 return <div className="space-y-4">
  <div className="flex gap-2">{([['liquidacion','Liquidación'],['empleadas',`Empleadas (${empleados.filter(e=>e.activo).length})`],['parametros','Parámetros legales']] as const).map(([k,l])=>
   <button key={k} type="button" onClick={()=>setTab(k)} className={`px-4 py-2 rounded-xl text-sm font-black ${tab===k?'bg-rose-600 text-white':'bg-white border text-gray-600'}`}>{l}</button>)}</div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  {tab==='parametros'?<ParametrosLegales/>:tab==='empleadas'?<Empleadas empleados={empleados} sedes={sedes} perfiles={perfiles} onDone={()=>void load()}/>
   :<Liquidacion empleados={empleados} sedes={sedes} cuentas={cuentas}/>}
 </div>;
}

function Empleadas({empleados,sedes,perfiles,onDone}:{empleados:Empleado[];sedes:Sede[];perfiles:{id:string;nombre:string}[];onDone:()=>void}){
 const [editar,setEditar]=useState<typeof NUEVA|null>(null);
 const sede=(id:string)=>sedes.find(s=>s.id===id)?.nombre||'—';
 return <div className="bg-white rounded-2xl border p-4 space-y-3">
  <div className="flex justify-between items-center"><p className="font-black text-gray-900">Empleadas en nómina</p>
   <button type="button" onClick={()=>setEditar({...NUEVA,sede_id:sedes[0]?.id||''})} className="px-3 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">+ Nueva empleada</button></div>
  {!empleados.length?<p className="text-sm text-gray-500">Aún no hay empleadas. Agrega cada una con su documento, cargo, sede y sueldo básico.</p>:
  <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-2">Nombre</th><th>Documento</th><th>Cargo</th><th>Sede</th><th className="text-right">Sueldo básico</th><th>Auxilio</th><th/></tr></thead>
   <tbody>{empleados.map(e=><tr key={e.id} className={`border-t ${e.activo?'':'opacity-50'}`}><td className="py-2 font-bold">{e.nombre}{!e.activo&&' (inactiva)'}</td><td>{e.documento}</td><td>{e.cargo}</td><td>{sede(e.sede_id)}</td>
    <td className="text-right">{cop(e.sueldo_basico)}</td><td>{e.auxilio_transporte==null?'Automático':e.auxilio_transporte?'Sí':'No'}</td>
    <td className="text-right"><button type="button" className="text-rose-600 font-black text-xs" onClick={()=>setEditar({id:e.id,nombre:e.nombre,documento:e.documento,cargo:e.cargo,sede_id:e.sede_id,sueldo_basico:String(Math.round(e.sueldo_basico)),
     auxilio:e.auxilio_transporte==null?'auto':e.auxilio_transporte?'si':'no',fecha_ingreso:e.fecha_ingreso||'',usuario_id:e.usuario_id||'',notas:e.notas||'',activo:e.activo,
     horas_semanales:e.horas_semanales==null?'':String(Number(e.horas_semanales)),arl_clase:e.arl_clase||'I',salario_integral:!!e.salario_integral})}>Editar</button></td></tr>)}</tbody></table></div>}
  {editar&&<FormEmpleada f0={editar} sedes={sedes} perfiles={perfiles} onClose={()=>setEditar(null)} onDone={()=>{setEditar(null);onDone();}}/>}
 </div>;
}

function FormEmpleada({f0,sedes,perfiles,onClose,onDone}:{f0:typeof NUEVA;sedes:Sede[];perfiles:{id:string;nombre:string}[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState(f0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const guardar=async()=>{setBusy(true);setError('');
  const {error:e}=await supabase.rpc('nomina_empleado_guardar',{p:{id:f.id||null,nombre:f.nombre,documento:f.documento,cargo:f.cargo,sede_id:f.sede_id,sueldo_basico:Number(f.sueldo_basico),
   auxilio_transporte:f.auxilio==='auto'?null:f.auxilio==='si',fecha_ingreso:f.fecha_ingreso||null,usuario_id:f.usuario_id||null,notas:f.notas,activo:f.activo,
   horas_semanales:f.horas_semanales?Number(String(f.horas_semanales).replace(',','.')):null,arl_clase:f.arl_clase,salario_integral:f.salario_integral}});
  setBusy(false);if(e)setError(e.message);else onDone();};
 return <Modal titulo={f.id?`Editar · ${f0.nombre}`:'Nueva empleada'} onClose={onClose}>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">Nombre<input className={input} value={f.nombre} onChange={e=>setF({...f,nombre:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">N.º de documento<input className={input} inputMode="numeric" value={f.documento} onChange={e=>setF({...f,documento:e.target.value.replace(/[^\dA-Za-z]/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">Cargo<input className={input} value={f.cargo} onChange={e=>setF({...f,cargo:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Sede<select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Sueldo básico mensual<MoneyInput className={input} value={f.sueldo_basico} onChange={e=>setF({...f,sueldo_basico:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Auxilio de transporte<select className={input} value={f.auxilio} onChange={e=>setF({...f,auxilio:e.target.value})}>
    <option value="auto">Automático (hasta 2 salarios mínimos)</option><option value="si">Sí, siempre</option><option value="no">No</option></select></label>
   <label className="text-xs font-bold text-gray-600">Fecha de ingreso (opcional)<input type="date" className={input} value={f.fecha_ingreso} onChange={e=>setF({...f,fecha_ingreso:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Usuario del ERP (para tomar los días de Control de asistencia)<select className={input} value={f.usuario_id} onChange={e=>setF({...f,usuario_id:e.target.value})}>
    <option value="">Sin usuario</option>{perfiles.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Horas semanales del contrato (vacío = jornada máxima legal)<input className={input} inputMode="decimal" value={f.horas_semanales} onChange={e=>setF({...f,horas_semanales:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Clase de riesgo ARL<select className={input} value={f.arl_clase} onChange={e=>setF({...f,arl_clase:e.target.value})}>{['I','II','III','IV','V'].map(c=><option key={c} value={c}>Riesgo {c}</option>)}</select></label>
   <label className="flex gap-2 items-center text-sm font-bold text-gray-700 sm:col-span-2"><input type="checkbox" checked={f.salario_integral} onChange={e=>setF({...f,salario_integral:e.target.checked})}/>Salario integral (la pre-nómina legal no lo estima)</label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Notas (opcional)<input className={input} value={f.notas} onChange={e=>setF({...f,notas:e.target.value})}/></label>
   {f.id&&<label className="flex gap-2 items-center text-sm font-bold text-gray-700 sm:col-span-2"><input type="checkbox" checked={f.activo} onChange={e=>setF({...f,activo:e.target.checked})}/>Activa (desmárcala cuando se retire; su historial se conserva)</label>}
  </div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||f.nombre.trim().length<2||f.documento.length<3||!f.sede_id||!Number(f.sueldo_basico)} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

function Liquidacion({empleados,sedes,cuentas}:{empleados:Empleado[];sedes:Sede[];cuentas:CashAccount[]}){
 const [mes,setMes]=useState(()=>hoyBogota().slice(0,7)),[tipo,setTipo]=useState<NominaTipo>('mensual'),[periodo,setPeriodo]=useState<Periodo|null>(null);
 const [entradas,setEntradas]=useState<Record<string,Entrada>>({}),[guardadas,setGuardadas]=useState<Fila[]>([]),[anticipos,setAnticipos]=useState<Anticipo[]>([]),[ausencias,setAusencias]=useState<Ausencia[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[aviso,setAviso]=useState(''),[pagar,setPagar]=useState(false);
 const sede=(id:string)=>sedes.find(s=>s.id===id)?.nombre||'—';
 const abrir=useCallback(async()=>{
  setBusy(true);setError('');setAviso('');
  const {data:id,error:e}=await supabase.rpc('nomina_periodo_crear',{p_mes:mes,p_tipo:tipo});
  if(e){setError(e.message);setBusy(false);return;}
  const [{data:p},{data:l}]=await Promise.all([
   supabase.from('nomina_periodos').select('id,mes,tipo,desde,hasta,smmlv,auxilio_transporte,estado,pago_fecha').eq('id',id).single(),
   supabase.from('nomina_lineas').select('*').eq('periodo_id',id).order('nombre'),
  ]);
  const per={...(p as Periodo),smmlv:Number(p?.smmlv),auxilio_transporte:Number(p?.auxilio_transporte)};setPeriodo(per);
  const filas=((l||[]) as Record<string,unknown>[]).map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v)&&!['documento'].includes(k)?Number(v):v]))) as unknown as Fila[];
  setGuardadas(filas);
  const {data:au}=await supabase.from('rrhh_ausencias').select('id,empleado_id,tipo,desde,hasta,dias_habiles,remunerada').is('anulado_at',null).eq('estado','aprobada').lte('desde',per.hasta).gte('hasta',per.desde);
  const aus=(au||[]) as Ausencia[];setAusencias(aus);
  const ent:Record<string,Entrada>={};
  if(filas.length)for(const f of filas)ent[f.empleado_id]={dias:String(f.dias),otros:String(Math.round(f.otros_devengos)),otras:String(Math.round(f.otras_deducciones)),nota:f.nota||''};
  else{
   const {data:a}=await supabase.rpc('nomina_dias_asistencia',{p_desde:per.desde,p_hasta:per.hasta});
   const dias=new Map(((a||[]) as {usuario_id:string;dias:number}[]).map(x=>[x.usuario_id,x.dias]));
   for(const e of empleados.filter(x=>x.activo)){const tope=diasPeriodo(per.tipo),base=Math.min(tope,e.usuario_id&&dias.has(e.usuario_id)?Number(dias.get(e.usuario_id)):tope),nr=diasNoRemunerados(aus,e.id,per.desde,per.hasta,tope);
    ent[e.id]={dias:String(Math.max(0,base-nr)),otros:'0',otras:'0',nota:nr?`${nr} día(s) de licencia no remunerada`:''};}
   if(Object.keys(ent).length)setAviso('Días tomados de Control de asistencia (o el periodo completo si la empleada no tiene usuario del ERP), menos las licencias no remuneradas de Vacaciones e incapacidades. Revísalos y toca Guardar.');
  }
  setEntradas(ent);
  const {data:m}=await supabase.from('caja_movimientos').select('id,sede_id,fecha,valor,descripcion').eq('categoria','Nómina / anticipos').eq('tipo','egreso').is('anulado_at',null).is('origen',null).gte('fecha',per.desde).lte('fecha',per.hasta).order('fecha');
  setAnticipos(((m||[]) as Anticipo[]).map(x=>({...x,valor:Number(x.valor)})));
  setBusy(false);
 },[mes,tipo,empleados]);
 const editable=periodo?.estado==='borrador';
 const filas:Fila[]=useMemo(()=>{
  if(!periodo)return [];
  if(!editable)return guardadas;
  return Object.entries(entradas).map(([id,x])=>{
   const e=empleados.find(r=>r.id===id)||guardadas.find(g=>g.empleado_id===id) as unknown as Empleado|undefined;if(!e)return null;
   const emp:NominaEmpleado={id,nombre:e.nombre,documento:e.documento,cargo:e.cargo,sede_id:e.sede_id,sueldo_basico:Number(e.sueldo_basico),auxilio_transporte:'auxilio_transporte' in e?e.auxilio_transporte:null};
   return {...calcularLinea(emp,{dias:Number(x.dias),otros_devengos:Number(x.otros),otras_deducciones:Number(x.otras),nota:x.nota},{smmlv:periodo.smmlv,auxilio:periodo.auxilio_transporte,tipo:periodo.tipo}),
    nombre:e.nombre,documento:e.documento,cargo:e.cargo,sede_id:e.sede_id,sueldo_basico:Number(e.sueldo_basico)};
  }).filter(Boolean).sort((a,b)=>a!.nombre.localeCompare(b!.nombre)) as Fila[];
 },[periodo,editable,entradas,empleados,guardadas]);
 const total=totalesNomina(filas);
 const porSede=sedes.map(s=>({s,t:totalesNomina(filas.filter(f=>f.sede_id===s.id))})).filter(x=>x.t.personas);
 const faltan=editable?empleados.filter(e=>e.activo&&!entradas[e.id]):[];
 const set=(id:string,k:keyof Entrada,v:string)=>setEntradas(x=>({...x,[id]:{...x[id],[k]:v}}));
 const guardar=async()=>{
  if(!periodo)return;setBusy(true);setError('');
  const {error:e}=await supabase.rpc('nomina_lineas_guardar',{p_periodo:periodo.id,p_lineas:filas.map(({nombre:_n,documento:_d,cargo:_c,sede_id:_s,sueldo_basico:_b,...l})=>{void _n;void _d;void _c;void _s;void _b;return l;})});
  setBusy(false);if(e)setError(e.message);else{setAviso('Nómina guardada.');void abrir();}
 };
 const estado=async(nuevo:'borrador'|'aprobada')=>{
  if(!periodo)return;setBusy(true);setError('');
  const {error:e}=await supabase.rpc('nomina_periodo_estado',{p_periodo:periodo.id,p_estado:nuevo});
  setBusy(false);if(e)setError(e.message);else void abrir();
 };
 const descargar=()=>{
  const blob=new Blob([nominaCsv(filas.map(f=>({...f,sede:sede(f.sede_id)})))],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`nomina-${periodo?.mes}-${periodo?.tipo}.csv`;a.click();URL.revokeObjectURL(a.href);
 };
 return <div className="space-y-4">
  <div className="bg-white rounded-2xl border p-4 flex flex-wrap gap-3 items-end">
   <label className="text-xs font-bold text-gray-600">Mes<input type="month" className={input} value={mes} onChange={e=>{setMes(e.target.value);setPeriodo(null);}}/></label>
   <label className="text-xs font-bold text-gray-600">Periodo<select className={input} value={tipo} onChange={e=>{setTipo(e.target.value as NominaTipo);setPeriodo(null);}}>{Object.entries(NOMINA_TIPOS).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
   <button type="button" disabled={busy||!mes} onClick={()=>void abrir()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy&&!periodo?'Abriendo…':'Abrir nómina'}</button>
   {periodo&&<span className={`px-3 py-1 rounded-full text-xs font-black ${ESTADOS[periodo.estado][1]}`}>{ESTADOS[periodo.estado][0]}{periodo.pago_fecha?` el ${periodo.pago_fecha.split('-').reverse().join('/')}`:''}</span>}
  </div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  {aviso&&<p className="text-emerald-700 text-sm font-bold">{aviso}</p>}
  {periodo&&<>
   <p className="text-xs text-gray-500">Del {periodo.desde.split('-').reverse().join('/')} al {periodo.hasta.split('-').reverse().join('/')} · salario mínimo {cop(periodo.smmlv)} · auxilio de transporte {cop(periodo.auxilio_transporte)} (se cambian en Configuración base › Parámetros).
    Cesantías 8,33 %, intereses 1 % mensual, prima 8,33 % y vacaciones 4,17 % son provisiones: no se descuentan del neto. Salud y pensión: 4 % cada una.</p>
   {!filas.length?<p className="bg-white rounded-2xl border p-4 text-sm text-gray-500">No hay empleadas en esta nómina. Agrégalas en la pestaña Empleadas.</p>:
   <div className="bg-white rounded-2xl border p-3 overflow-x-auto">
    <table className="text-xs whitespace-nowrap"><thead><tr className="text-gray-500 text-left">
     <th className="p-2">Nombre</th><th>Documento</th><th>Cargo</th><th>Sede</th><th className="text-right p-2">Sueldo</th><th className="p-2">Días</th><th className="text-right p-2">Básico</th><th className="text-right p-2">Aux. transp.</th>
     <th className="p-2">Otros devengos</th><th className="text-right p-2">Devengado</th><th className="text-right p-2">Cesantías</th><th className="text-right p-2">Int. ces.</th><th className="text-right p-2">Prima</th><th className="text-right p-2">Vacaciones</th>
     <th className="text-right p-2">Salud</th><th className="text-right p-2">Pensión</th><th className="p-2">Otras deducciones</th><th className="text-right p-2">Total deduc.</th><th className="text-right p-2">Neto a pagar</th><th className="p-2">Nota</th>{editable&&<th/>}</tr></thead>
     <tbody>{filas.map(f=><tr key={f.empleado_id} className="border-t">
      <td className="p-2 font-bold">{f.nombre}{ausencias.filter(a=>a.empleado_id===f.empleado_id).map(a=><span key={a.id} title={`${a.desde.split('-').reverse().join('/')} al ${a.hasta.split('-').reverse().join('/')}`} className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-black ${TIPOS_AUSENCIA[a.tipo].color}`}>{TIPOS_AUSENCIA[a.tipo].label} · {diasCruce(a.desde,a.hasta,periodo.desde,periodo.hasta)} d</span>)}</td><td>{f.documento}</td><td>{f.cargo}</td><td>{sede(f.sede_id)}</td><td className="text-right p-2">{cop(f.sueldo_basico)}</td>
      <td className="p-2">{editable?<input type="number" min={0} max={diasPeriodo(periodo.tipo)} className={`${celda} w-14`} value={entradas[f.empleado_id]?.dias} onChange={e=>set(f.empleado_id,'dias',e.target.value)}/>:f.dias}</td>
      <td className="text-right p-2">{cop(f.basico)}</td><td className="text-right p-2">{cop(f.aux_transporte)}</td>
      <td className="p-2">{editable?<MoneyInput className={celda} value={entradas[f.empleado_id]?.otros} onChange={e=>set(f.empleado_id,'otros',e.target.value)}/>:cop(f.otros_devengos)}</td>
      <td className="text-right p-2 font-bold">{cop(f.devengado)}</td><td className="text-right p-2">{cop(f.cesantias)}</td><td className="text-right p-2">{cop(f.int_cesantias)}</td><td className="text-right p-2">{cop(f.prima)}</td><td className="text-right p-2">{cop(f.vacaciones)}</td>
      <td className="text-right p-2">{cop(f.salud)}</td><td className="text-right p-2">{cop(f.pension)}</td>
      <td className="p-2">{editable?<MoneyInput className={celda} value={entradas[f.empleado_id]?.otras} onChange={e=>set(f.empleado_id,'otras',e.target.value)}/>:cop(f.otras_deducciones)}</td>
      <td className="text-right p-2">{cop(f.total_deducciones)}</td><td className="text-right p-2 font-black text-gray-900">{cop(f.neto)}</td>
      <td className="p-2">{editable?<input className="border border-gray-200 rounded-lg px-2 py-1 text-xs w-36" placeholder="Ej.: anticipo 05/12" value={entradas[f.empleado_id]?.nota} onChange={e=>set(f.empleado_id,'nota',e.target.value)}/>:f.nota}</td>
      {editable&&<td className="p-2"><button type="button" className="text-gray-400 font-black" title="Quitar de esta nómina" onClick={()=>setEntradas(x=>{const y={...x};delete y[f.empleado_id];return y;})}>✕</button></td>}
     </tr>)}
     <tr className="border-t-2 font-black text-gray-900"><td className="p-2" colSpan={6}>Total ({total.personas})</td><td className="text-right p-2">{cop(total.basico)}</td><td className="text-right p-2">{cop(total.aux_transporte)}</td><td className="text-right p-2">{cop(total.otros_devengos)}</td>
      <td className="text-right p-2">{cop(total.devengado)}</td><td className="text-right p-2">{cop(total.cesantias)}</td><td className="text-right p-2">{cop(total.int_cesantias)}</td><td className="text-right p-2">{cop(total.prima)}</td><td className="text-right p-2">{cop(total.vacaciones)}</td>
      <td className="text-right p-2">{cop(total.salud)}</td><td className="text-right p-2">{cop(total.pension)}</td><td className="text-right p-2">{cop(total.otras_deducciones)}</td><td className="text-right p-2">{cop(total.total_deducciones)}</td><td className="text-right p-2">{cop(total.neto)}</td><td colSpan={2}/></tr>
     </tbody></table>
   </div>}
   {faltan.length>0&&<p className="text-xs text-gray-600">Empleadas activas que no están en esta nómina: {faltan.map(e=><button key={e.id} type="button" className="ml-1 underline font-bold text-rose-600" onClick={()=>setEntradas(x=>({...x,[e.id]:{dias:String(diasPeriodo(periodo.tipo)),otros:'0',otras:'0',nota:''}}))}>+ {e.nombre}</button>)}</p>}
   {anticipos.length>0&&<div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs space-y-1"><p className="font-black text-amber-900">Bonos y anticipos registrados en Cierres de caja en este periodo (súmalos en «Otros devengos» o descuéntalos en «Otras deducciones» según corresponda)</p>
    {anticipos.map(a=><p key={a.id}>{a.fecha.split('-').reverse().join('/')} · {sede(a.sede_id)} · {cop(a.valor)} · {a.descripcion}</p>)}</div>}
   {porSede.length>0&&<div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">{porSede.map(({s,t})=><div key={s.id} className="bg-white border rounded-2xl p-3">
    <p className="font-black text-gray-900">{s.nombre}</p><p className="text-xs text-gray-500">{t.personas} empleada(s)</p>
    <p className="text-sm">Neto a pagar <b>{cop(t.neto)}</b></p><p className="text-xs text-gray-500">Prestaciones del periodo {cop(t.cesantias+t.int_cesantias+t.prima+t.vacaciones)}</p></div>)}</div>}
   <div className="flex flex-wrap gap-2">
    {editable&&<button type="button" disabled={busy||!filas.length} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar'}</button>}
    {editable&&guardadas.length>0&&<button type="button" disabled={busy} onClick={()=>void estado('aprobada')} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-sm font-black disabled:opacity-40">Aprobar nómina</button>}
    {periodo.estado==='aprobada'&&<><button type="button" disabled={busy} onClick={()=>setPagar(true)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-black disabled:opacity-40">Registrar pago</button>
     <button type="button" disabled={busy} onClick={()=>void estado('borrador')} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Volver a borrador</button></>}
    {filas.length>0&&<button type="button" onClick={descargar} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Descargar Excel (CSV)</button>}
   </div>
   {editable&&guardadas.length>0&&<p className="text-xs text-gray-500">Guarda los cambios antes de aprobar.</p>}
   <PrenominaLegal periodo={periodo} editable={editable} sedeNombre={sede} onUsar={pre=>{setEntradas(x=>{const y={...x};for(const p of pre){const prev=y[p.empleado_id];
    y[p.empleado_id]={dias:String(p.dias_pagados),otros:String(Math.round(recargosDe(p))),otras:prev?.otras||'0',nota:[prev?.nota,recargosDe(p)?'Recargos y extras de la pre-nómina legal':''].filter(Boolean).join(' · ')};}return y;});
    setAviso('Días y recargos de la pre-nómina legal llevados a la liquidación. Revísalos y toca Guardar.');}}/>
   {pagar&&<FormPago periodo={periodo} porSede={porSede} cuentas={cuentas} onClose={()=>setPagar(false)} onDone={()=>{setPagar(false);setAviso('Pago registrado en Cierres de caja.');void abrir();}}/>}
  </>}
 </div>;
}

function FormPago({periodo,porSede,cuentas,onClose,onDone}:{periodo:Periodo;porSede:{s:Sede;t:{neto:number}}[];cuentas:CashAccount[];onClose:()=>void;onDone:()=>void}){
 const [fecha,setFecha]=useState(hoyBogota()),[medio,setMedio]=useState('Transferencia'),[ctas,setCtas]=useState<Record<string,string>>({}),[archivo,setArchivo]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const sedes=porSede.filter(x=>x.t.neto>0);
 const opciones=(id:string)=>accountsFor(medio,cuentas,id),pide=(id:string)=>needsAccount(medio,opciones(id));
 const listo=!!archivo&&sedes.every(x=>!pide(x.s.id)||ctas[x.s.id]);
 const registrar=async()=>{
  if(!archivo)return;setBusy(true);setError('');
  try{
   const {data:s}=await supabase.auth.getSession();
   const r=await fetch('/api/finanzas/nomina/comprobante',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${s.session?.access_token||''}`},body:JSON.stringify({periodo_id:periodo.id,tipo:archivo.type})});
   const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo subir el comprobante.');
   const rutas:Record<string,string>={};
   for(const u of d.subidas as {sede_id:string;ruta:string;token:string}[]){
    const {error:up}=await supabase.storage.from('comprobantes_caja').uploadToSignedUrl(u.ruta,u.token,archivo,{contentType:archivo.type});if(up)throw up;rutas[u.sede_id]=u.ruta;
   }
   const {error:e}=await supabase.rpc('nomina_pagar',{p_periodo:periodo.id,p:{fecha,medio,rutas,cuentas:medio==='Efectivo'?{}:ctas}});
   if(e)throw e;onDone();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo registrar el pago.');}
  setBusy(false);
 };
 return <Modal titulo={`Registrar pago · nómina ${NOMINA_TIPOS[periodo.tipo].toLowerCase()} ${periodo.mes.split('-').reverse().join('/')}`} onClose={onClose}>
  <p className="text-xs text-gray-500">Queda un egreso por sede en Cierres de caja (categoría «Nómina / anticipos») con el comprobante. La fecha debe ser de hoy o de los últimos días, y ese día de caja debe estar abierto en cada sede.</p>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">Fecha del pago<input type="date" className={input} value={fecha} max={hoyBogota()} onChange={e=>setFecha(e.target.value)}/></label>
   <label className="text-xs font-bold text-gray-600">Medio<select className={input} value={medio} onChange={e=>{setMedio(e.target.value);setCtas({});}}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
  </div>
  <div className="space-y-2">{sedes.map(({s,t})=><div key={s.id} className="flex flex-wrap items-center gap-2 text-sm"><span className="font-bold w-32">{s.nombre}</span><span>{cop(t.neto)}</span>
   {medio!=='Efectivo'&&opciones(s.id).length>0&&<select className="border border-gray-200 rounded-xl px-2 py-1 text-xs bg-white" value={ctas[s.id]||''} onChange={e=>setCtas({...ctas,[s.id]:e.target.value})}>
    <option value="">{pide(s.id)?'¿De qué cuenta salió?':'Sin cuenta'}</option>{opciones(s.id).map(o=><option key={o.id} value={o.id}>{accountLabel(o)}</option>)}</select>}</div>)}</div>
  <label className="block text-xs font-bold text-gray-600">Comprobante del pago (foto o PDF, obligatorio; sirve para todas las sedes)<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="block mt-1 text-sm" onChange={e=>setArchivo(e.target.files?.[0]||null)}/></label>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!listo} onClick={()=>void registrar()} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-black disabled:opacity-40">{busy?'Registrando…':'Registrar pago'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

function Modal({titulo,children,onClose}:{titulo:string;children:React.ReactNode;onClose:()=>void}){
 return <div className="fixed inset-0 z-[120] bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
  <div className="bg-white rounded-2xl p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3" onClick={e=>e.stopPropagation()}>
   <p className="font-black text-lg text-gray-900">{titulo}</p>{children}
  </div>
 </div>;
}

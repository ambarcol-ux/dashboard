import {randomUUID} from 'node:crypto';
import {evaluateLocation,distanceMeters} from '@/lib/talento/geo';
import {holidayOn} from '@/lib/talento/festivos';
import {currentOrNextShift,localDate,shiftsOn,zonedTimeToUtc} from '@/lib/talento/horario';
import {estimatePayroll,type NoveltyKind,type ParamRow,type SessionInput,type Warning} from '@/lib/talento/prenomina';
import {TZ,ErrorTalento,actorDe,cargarHorarios,config,detectarExtra,empleado,empleadosEnAlcance,enAlcance,exigirFinanzas,exigirGestor,hashToken,hoy,masDias,minutos,sedesMapa,servicio,type Actor,type Db} from '@/lib/talento/servidor';
export const dynamic='force-dynamic';

/** Talento humano (traído de Nexora al ERP, 29/12/2026). La empleada marca entrada y salida con el QR de su sede, su ubicación y su
 *  celular vinculado; la líder (o el franquiciado) gestiona su sede: celulares, QR, horarios, horas extra, permisos y correcciones;
 *  administración y contabilidad además calculan la pre-nómina legal y validan los parámetros. Todo queda en las tablas th_*. */
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const HHMM=/^([01]\d|2[0-3]):[0-5]\d$/;
const aMin=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
const texto=(v:unknown,min=0,max=300)=>{const s=String(v??'').trim();if(s.length<min)throw new ErrorTalento(min>=5?'Explica el motivo (mínimo 5 caracteres).':'Faltan datos.');return s.slice(0,max);};
const fechaOk=(v:unknown)=>{const s=String(v||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw new ErrorTalento('Fecha inválida.');return s;};
const uuid=(v:unknown,que='el registro')=>{const s=String(v||'');if(!/^[0-9a-f-]{36}$/i.test(s))throw new ErrorTalento(`Falta ${que}.`);return s;};

// ── Mensajes de marcación (los mismos de Nexora) ──
const MENSAJE:Record<string,string>={
 OUTSIDE_RADIUS:'Estás fuera del área de la sede. Acércate a la entrada e intenta de nuevo.',
 LOW_ACCURACY:'La ubicación del celular no es precisa. Activa el GPS, sal a un lugar despejado e intenta de nuevo.',
 LOCATION_DENIED:'Necesitamos tu ubicación solo en este momento para validar que estás en la sede. Actívala e intenta de nuevo.',
 DEVICE_NOT_BOUND:'Este celular no está vinculado a tu cuenta. Toca «Vincular este celular».',
 DEVICE_PENDING:'Este celular está pendiente de aprobación por la líder de tu sede.',
 DEVICE_REVOKED:'Este celular fue desvinculado. Pide ayuda a la líder de tu sede.',
 INVALID_QR:'Este código QR no es válido.',
 QR_REVOKED:'Este código QR ya no está vigente. Usa el QR actual de tu sede.',
 SEDE_SIN_UBICACION:'Esta sede aún no tiene su ubicación configurada. La líder la pone en Control de asistencia › Sedes y QR.',
 SIN_SEDE:'Tu empresa aún no tiene una sede con QR. Avísale a la líder de tu sede.',
 DUPLICADA:'Ya registraste una marcación hace un momento.',
 OTRO:'No se pudo registrar la marcación.',
};
async function intento(db:Db,a:Actor,motivo:string,sede:string|null,detalle:Record<string,unknown>,ua:string|null,status=400){
 await db.from('th_intentos').insert({empleado_id:a.empleado?.id||null,usuario_id:a.usuario_id,sede_id:sede,motivo,detalle,user_agent:ua?.slice(0,300)||null});
 return reply({ok:false,motivo,error:MENSAJE[motivo]||MENSAJE.OTRO},status);
}

// ── Tipos de novedad del ERP (rrhh_ausencias) → los de la pre-nómina de Nexora ──
const NOVEDAD:Record<string,NoveltyKind>={vacaciones:'VACACIONES',incapacidad_eps:'INCAPACIDAD_COMUN',incapacidad_arl:'INCAPACIDAD_LABORAL',licencia_maternidad:'LICENCIA_MATERNIDAD',
 licencia_paternidad:'LICENCIA_PATERNIDAD',luto:'LICENCIA_LUTO',calamidad:'CALAMIDAD_DOMESTICA',permiso_remunerado:'LICENCIA_REMUNERADA',licencia_no_remunerada:'LICENCIA_NO_REMUNERADA',
 ausencia_injustificada:'AUSENCIA_INJUSTIFICADA',suspension:'SUSPENSION'};
const PEDIBLES=['vacaciones','permiso_remunerado','licencia_no_remunerada','calamidad','luto','incapacidad_eps','incapacidad_arl','licencia_maternidad','licencia_paternidad'];
const CONTRATO:Record<string,'INDEFINIDO'|'FIJO'|'OBRA_LABOR'|'APRENDIZAJE'|'PRESTACION_SERVICIOS'>={indefinido:'INDEFINIDO',termino_fijo:'FIJO',obra_labor:'OBRA_LABOR',aprendizaje:'APRENDIZAJE',prestacion_servicios:'PRESTACION_SERVICIOS'};

const rangoDia=(fecha:string)=>({d0:zonedTimeToUtc(fecha,0,TZ).toISOString(),d1:zonedTimeToUtc(masDias(fecha,1),0,TZ).toISOString()});

export async function GET(request:Request){
 try{
  const db=servicio(),a=await actorDe(request),u=new URL(request.url),accion=u.searchParams.get('accion')||'yo';
  if(accion==='yo')return reply(await yo(db,a,request.headers.get('x-th-dispositivo')||'',u.searchParams.get('q')));
  if(accion==='panel'){exigirGestor(a);return reply(await panel(db,a,u.searchParams.get('fecha')||hoy()));}
  if(accion==='config'){exigirGestor(a);return reply(await verConfig(db,a));}
  if(accion==='horarios'){exigirGestor(a);return reply(await verHorarios(db,a,fechaOk(u.searchParams.get('desde')||hoy())));}
  if(accion==='reporte'){exigirGestor(a);return reply(await reporte(db,a,fechaOk(u.searchParams.get('desde')),fechaOk(u.searchParams.get('hasta'))));}
  if(accion==='prenomina'){exigirFinanzas(a);return reply(await verPrenomina(db,uuid(u.searchParams.get('periodo'),'el período')));}
  if(accion==='parametros'){exigirFinanzas(a);const {data}=await db.from('th_parametros').select('*').order('clave').order('desde');return reply({parametros:data||[]});}
  return reply({error:'Acción desconocida.'},400);
 }catch(e){return fallo(e);}
}

export async function POST(request:Request){
 try{
  const db=servicio(),a=await actorDe(request),b=await request.json().catch(()=>({})) as Record<string,unknown>,accion=String(b.accion||'');
  const ua=request.headers.get('user-agent'),token=request.headers.get('x-th-dispositivo')||'';
  switch(accion){
   case 'vincular':return reply(await vincular(db,a,token,String(b.etiqueta||''),ua));
   case 'marcar':return await marcar(db,a,b,token,ua);
   case 'novedad_solicitar':return reply(await novedadSolicitar(db,a,b));
   case 'novedad_retirar':{const e=propia(a);const {error}=await db.from('rrhh_ausencias').update({estado:'retirada',updated_at:new Date().toISOString()}).eq('id',uuid(b.id)).eq('empleado_id',e).eq('estado','pendiente');if(error)throw error;return reply({ok:true});}
   case 'extra_nota':{const e=propia(a);const {error}=await db.from('th_horas_extra').update({nota_empleado:texto(b.nota,0,300)||null}).eq('id',uuid(b.id)).eq('empleado_id',e).eq('estado','pendiente');if(error)throw error;return reply({ok:true});}
   case 'config_guardar':{exigirFinanzas(a);const n=(k:string,min:number,max:number)=>{const v=Math.round(Number(b[k]));if(!(v>=min&&v<=max))throw new ErrorTalento('Revisa los valores de configuración.');return v;};
    const {error}=await db.from('th_config').update({tolerancia_min:n('tolerancia_min',0,120),precision_max_m:n('precision_max_m',10,1000),horas_extra_min:n('horas_extra_min',1,120),exigir_celular:!!b.exigir_celular,exoneracion_114:!!b.exoneracion_114,updated_at:new Date().toISOString()}).eq('id',1);
    if(error)throw error;return reply({ok:true});}
   case 'sede_ubicacion':{const sede=uuid(b.sede_id,'la sede');exigirGestor(a,sede);const lat=Number(b.latitud),lng=Number(b.longitud),r=Math.round(Number(b.radio_m||80));
    if(!(Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0)))throw new ErrorTalento('Ubicación inválida: toca «Usar mi ubicación actual» estando en la sede.');
    if(!(r>=20&&r<=2000))throw new ErrorTalento('El radio va de 20 a 2.000 metros.');
    const {error}=await db.from('sedes').update({latitud:Math.round(lat*1e6)/1e6,longitud:Math.round(lng*1e6)/1e6,radio_m:r}).eq('id',sede);if(error)throw error;return reply({ok:true});}
   case 'qr_rotar':{const sede=uuid(b.sede_id,'la sede');exigirGestor(a,sede);return reply(await rotarQr(db,a,sede));}
   case 'dispositivo':{const {data:d}=await db.from('th_dispositivos').select('id,empleado_id,estado').eq('id',uuid(b.id)).maybeSingle();if(!d)throw new ErrorTalento('Celular no encontrado.',404);
    const e=await empleado(db,d.empleado_id);exigirGestor(a,e.sede_id);const now=new Date().toISOString();
    if(b.decision==='aprobar'){await db.from('th_dispositivos').update({estado:'revocado',revocado_at:now,motivo_revocado:'Reemplazado por otro celular aprobado'}).eq('empleado_id',e.id).eq('estado','activo').neq('id',d.id);
     const {error}=await db.from('th_dispositivos').update({estado:'activo',activado_at:now,aprobado_por:a.usuario_id}).eq('id',d.id);if(error)throw error;}
    else{const {error}=await db.from('th_dispositivos').update({estado:'revocado',revocado_at:now,motivo_revocado:texto(b.motivo,5)}).eq('id',d.id);if(error)throw error;}
    return reply({ok:true});}
   case 'empleado_celular':{const e=await empleado(db,uuid(b.empleado_id,'la empleada'));exigirGestor(a,e.sede_id);const {error}=await db.from('nomina_empleados').update({exigir_celular:!!b.exigir}).eq('id',e.id);if(error)throw error;return reply({ok:true});}
   case 'plantilla_guardar':{exigirGestor(a);return reply(await plantillaGuardar(db,b));}
   case 'horario_guardar':{const e=await empleado(db,uuid(b.empleado_id,'la empleada'));exigirGestor(a,e.sede_id);return reply(await horarioGuardar(db,a,e.id,b));}
   case 'cambio_guardar':{const e=await empleado(db,uuid(b.empleado_id,'la empleada'));exigirGestor(a,e.sede_id);const fecha=fechaOk(b.fecha),tipo=b.tipo==='descanso'?'descanso':'turno';
    if(tipo==='turno'){uuid(b.plantilla_id,'el turno');const sede=uuid(b.sede_id,'la sede');if(!enAlcance(a,sede))throw new ErrorTalento('Esa sede no es tuya.',403);}
    if(b.reemplazar!==false)await db.from('th_cambios').update({anulado_at:new Date().toISOString()}).eq('empleado_id',e.id).eq('fecha',fecha).is('anulado_at',null);
    const {error}=await db.from('th_cambios').insert({empleado_id:e.id,fecha,tipo,plantilla_id:tipo==='turno'?b.plantilla_id:null,sede_id:tipo==='turno'?b.sede_id:null,nota:texto(b.nota,0,300)||null,creado_por:a.usuario_id});
    if(error)throw error;if(fecha<=hoy())await detectarExtra(db,e.id,fecha);return reply({ok:true});}
   case 'cambio_anular':{const {data:c}=await db.from('th_cambios').select('id,empleado_id,fecha').eq('id',uuid(b.id)).maybeSingle();if(!c)throw new ErrorTalento('Cambio no encontrado.',404);
    const e=await empleado(db,c.empleado_id);exigirGestor(a,e.sede_id);await db.from('th_cambios').update({anulado_at:new Date().toISOString()}).eq('id',c.id);if(c.fecha<=hoy())await detectarExtra(db,e.id,c.fecha);return reply({ok:true});}
   case 'extra_decidir':{const {data:x}=await db.from('th_horas_extra').select('id,empleado_id,detectados,estado').eq('id',uuid(b.id)).maybeSingle();if(!x)throw new ErrorTalento('Solicitud no encontrada.',404);
    const e=await empleado(db,x.empleado_id);exigirGestor(a,e.sede_id);if(x.estado!=='pendiente')throw new ErrorTalento('Esta solicitud ya fue decidida.');
    const ap=Math.max(0,Math.min(x.detectados,Math.round(Number(b.aprobados)||0))),nota=texto(b.nota,0,300);
    if(ap===0&&nota.length<5)throw new ErrorTalento('Para rechazar, explica el motivo (mínimo 5 caracteres).');
    const {error}=await db.from('th_horas_extra').update({estado:ap>0?'aprobada':'rechazada',aprobados:ap,nota_decision:nota||null,decidido_por:a.usuario_id,decidido_at:new Date().toISOString()}).eq('id',x.id).eq('estado','pendiente');
    if(error)throw error;return reply({ok:true});}
   case 'extra_revisar':{exigirGestor(a);return reply(await revisarExtras(db,a));}
   case 'novedad_decidir':{const {data:n}=await db.from('rrhh_ausencias').select('id,empleado_id,estado').eq('id',uuid(b.id)).maybeSingle();if(!n)throw new ErrorTalento('Solicitud no encontrada.',404);
    const e=await empleado(db,n.empleado_id);exigirGestor(a,e.sede_id);if(n.estado!=='pendiente')throw new ErrorTalento('Esta solicitud ya fue decidida.');
    const nota=texto(b.nota,0,300);if(!b.aprobar&&nota.length<5)throw new ErrorTalento('Para rechazar, explica el motivo (mínimo 5 caracteres).');
    const {error}=await db.from('rrhh_ausencias').update({estado:b.aprobar?'aprobada':'rechazada',nota_decision:nota||null,decidido_por:a.usuario_id,decidido_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',n.id).eq('estado','pendiente');
    if(error)throw error;return reply({ok:true});}
   case 'corregir_salida':return reply(await corregirSalida(db,a,b));
   case 'agregar_jornada':return reply(await agregarJornada(db,a,b));
   case 'prenomina_calcular':{exigirFinanzas(a);return reply(await calcularPrenomina(db,a,uuid(b.periodo_id,'el período')));}
   case 'parametro_validar':{exigirFinanzas(a);const {error}=await db.from('th_parametros').update({verificado_at:hoy(),verificado_por:a.usuario_id}).eq('id',uuid(b.id));if(error)throw error;return reply({ok:true});}
   case 'parametro_nuevo':{exigirFinanzas(a);return reply(await parametroNuevo(db,a,b));}
  }
  return reply({error:'Acción desconocida.'},400);
 }catch(e){return fallo(e);}
}

function fallo(e:unknown){
 if(e instanceof ErrorTalento)return reply({error:e.message},e.status);
 const m=e&&typeof e==='object'&&'message' in e?String((e as {message:string}).message):'Error inesperado.';
 console.error('talento',e);return reply({error:m},500);
}
function propia(a:Actor){if(!a.empleado)throw new ErrorTalento('Tu usuario no está en Nómina › Empleadas. Pide a administración que te agregue y te asigne tu usuario del ERP.',403);return a.empleado.id;}

// ───────────────────────────── Empleada ─────────────────────────────

async function dispositivoDe(db:Db,emp:string,token:string){
 if(token.length<20)return null;
 const {data}=await db.from('th_dispositivos').select('id,estado,etiqueta').eq('empleado_id',emp).eq('token_hash',hashToken(token)).maybeSingle();
 return data as {id:string;estado:string;etiqueta:string}|null;
}
async function qrDe(db:Db,codigo:string){
 if(!/^[A-Za-z0-9_-]{12,64}$/.test(codigo))return {error:'INVALID_QR' as const};
 const {data}=await db.from('th_qr').select('id,sede_id,revocado_at,sedes(id,nombre,activo,latitud,longitud,radio_m)').eq('codigo',codigo).maybeSingle();
 const q=data as unknown as {id:string;sede_id:string;revocado_at:string|null;sedes:{id:string;nombre:string;activo:boolean;latitud:number|null;longitud:number|null;radio_m:number}}|null;
 if(!q||!q.sedes?.activo)return {error:'INVALID_QR' as const};
 if(q.revocado_at)return {error:'QR_REVOKED' as const,sede:q.sedes};
 return {error:null,qr:q,sede:q.sedes};
}

async function yo(db:Db,a:Actor,token:string,q:string|null){
 const base={finanzas:a.finanzas,gestiona:a.gestiona};
 if(!a.empleado)return {...base,empleado:null};
 const e=a.empleado,cfg=await config(db),ahora=new Date(),fecha=hoy();
 const [disp,{count:activos},{data:ab},hor,{data:js},{data:nov},{data:ex},qr,sedes]=await Promise.all([
  dispositivoDe(db,e.id,token),
  db.from('th_dispositivos').select('id',{count:'exact',head:true}).eq('empleado_id',e.id).eq('estado','activo'),
  db.from('th_jornadas').select('inicio,sede_id').eq('empleado_id',e.id).eq('estado','abierta').maybeSingle(),
  cargarHorarios(db,[e.id],masDias(fecha,-1),fecha),
  db.from('th_jornadas').select('id,inicio,fin,estado,sede_id').eq('empleado_id',e.id).gte('inicio',zonedTimeToUtc(masDias(fecha,-31),0,TZ).toISOString()).order('inicio',{ascending:false}),
  db.from('rrhh_ausencias').select('id,tipo,desde,hasta,horas,estado,nota,nota_decision').eq('empleado_id',e.id).is('anulado_at',null).gte('hasta',masDias(fecha,-90)).order('desde',{ascending:false}),
  db.from('th_horas_extra').select('id,fecha,detectados,aprobados,estado,nota_empleado,nota_decision').eq('empleado_id',e.id).neq('estado','cancelada').gte('fecha',masDias(fecha,-60)).order('fecha',{ascending:false}),
  q?qrDe(db,q):Promise.resolve(null),
  sedesMapa(db),
 ]);
 const abierta=ab as {inicio:string;sede_id:string}|null,olvidada=!!abierta&&ahora.getTime()-new Date(abierta.inicio).getTime()>16*3600000;
 const turno=currentOrNextShift(hor.patrones.get(e.id)||[],ahora,TZ,hor.cambios.get(e.id)||[]);
 return {...base,empleado:{id:e.id,nombre:e.nombre,sede:sedes.get(e.sede_id)?.nombre||''},
  exige:cfg.exigir_celular&&e.exigir_celular,dispositivo:disp?{estado:disp.estado,etiqueta:disp.etiqueta}:null,otroActivo:!disp&&(activos||0)>0,
  siguiente:abierta&&!olvidada?'salida':'entrada',abierta:abierta&&!olvidada?{inicio:abierta.inicio,sede:sedes.get(abierta.sede_id)?.nombre||''}:null,
  turno:turno?{inicio:turno.start,fin:turno.end,sede:turno.siteName,nombre:turno.templateName}:null,festivo:holidayOn(fecha)?.name||null,
  qr:qr?(qr.error?{valido:false,error:MENSAJE[qr.error]}:{valido:true,sede:qr.sede.nombre}):null,
  historial:((js||[]) as {id:string;inicio:string;fin:string|null;estado:string;sede_id:string}[]).map(j=>({fecha:localDate(new Date(j.inicio),TZ),inicio:j.inicio,fin:j.fin,estado:j.estado,sede:sedes.get(j.sede_id)?.nombre||'',minutos:j.fin?minutos(j.inicio,j.fin):null})),
  novedades:nov||[],extras:ex||[]};
}

async function vincular(db:Db,a:Actor,token:string,etiqueta:string,ua:string|null){
 const emp=propia(a);if(token.length<20)throw new ErrorTalento('Este navegador no pudo crear su identificación. Recarga la página e intenta de nuevo.');
 const ya=await dispositivoDe(db,emp,token);if(ya)return {ok:true,estado:ya.estado};
 const {count}=await db.from('th_dispositivos').select('id',{count:'exact',head:true}).eq('empleado_id',emp).eq('estado','activo');
 // El primer celular queda activo; uno nuevo, cuando ya hay otro activo, espera la aprobación de la líder (evita marcar por otra persona).
 const estado=(count||0)===0?'activo':'pendiente';
 const {error}=await db.from('th_dispositivos').insert({empleado_id:emp,token_hash:hashToken(token),etiqueta:(etiqueta.trim()||'Celular').slice(0,120),user_agent:ua?.slice(0,300)||null,estado,activado_at:estado==='activo'?new Date().toISOString():null});
 if(error)throw error;return {ok:true,estado};
}

async function marcar(db:Db,a:Actor,b:Record<string,unknown>,token:string,ua:string|null){
 const e=a.empleado;if(!e)throw new ErrorTalento(propia(a));
 const idem=String(b.idem||'');if(!/^[0-9a-f-]{36}$/i.test(idem))return intento(db,a,'OTRO',null,{entrada:'idem'},ua);
 const {data:ya}=await db.from('th_marcaciones').select('tipo,at,empleado_id,sede_id').eq('idem',idem).maybeSingle();
 if(ya){if(ya.empleado_id!==e.id)return intento(db,a,'OTRO',null,{idem:'colision'},ua);return reply({ok:true,tipo:ya.tipo,at:ya.at,repetida:true});}
 const p=b.posicion as {lat:number;lng:number;accuracy:number}|null|undefined;
 const pos=p&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lng))?{lat:Number(p.lat),lng:Number(p.lng),accuracy:Math.max(0,Number(p.accuracy)||0)}:null;
 // 1. QR (escaneado) o, desde la app, la sede con QR vigente más cercana (o la habitual si no hay ubicación).
 let qrId:string,sede:{id:string;nombre:string;latitud:number|null;longitud:number|null;radio_m:number};
 if(b.q){const r=await qrDe(db,String(b.q));if(r.error)return intento(db,a,r.error,r.sede?.id||null,{q:String(b.q).slice(0,64)},ua);qrId=r.qr.id;sede=r.sede;}
 else{
  const {data:qs}=await db.from('th_qr').select('id,sede_id,sedes!inner(id,nombre,activo,latitud,longitud,radio_m)').is('revocado_at',null);
  const lista=((qs||[]) as unknown as {id:string;sede_id:string;sedes:typeof sede&{activo:boolean}}[]).filter(x=>x.sedes.activo);
  if(!lista.length)return intento(db,a,'SIN_SEDE',null,{},ua);
  const dist=(x:typeof lista[number])=>x.sedes.latitud==null||x.sedes.longitud==null||!pos?Infinity:distanceMeters(pos,{lat:Number(x.sedes.latitud),lng:Number(x.sedes.longitud)});
  const elegido=pos?lista.reduce((m,x)=>dist(x)<dist(m)?x:m):(lista.find(x=>x.sede_id===e.sede_id)||lista[0]);
  qrId=elegido.id;sede=elegido.sedes;
 }
 // 2. Celular vinculado.
 const cfg=await config(db),exige=cfg.exigir_celular&&e.exigir_celular,disp=await dispositivoDe(db,e.id,token);
 if(exige){
  if(!disp)return intento(db,a,'DEVICE_NOT_BOUND',sede.id,{},ua);
  if(disp.estado==='revocado')return intento(db,a,'DEVICE_REVOKED',sede.id,{dispositivo:disp.id},ua);
  if(disp.estado==='pendiente')return intento(db,a,'DEVICE_PENDING',sede.id,{dispositivo:disp.id},ua);
 }
 // 3. Ubicación dentro del radio de la sede.
 if(sede.latitud==null||sede.longitud==null)return intento(db,a,'SEDE_SIN_UBICACION',sede.id,{},ua);
 const geo=evaluateLocation(pos,{lat:Number(sede.latitud),lng:Number(sede.longitud),radiusMeters:sede.radio_m},cfg.precision_max_m);
 if(!geo.ok)return intento(db,a,geo.status==='UNAVAILABLE'?'LOCATION_DENIED':geo.status==='LOW_ACCURACY'?'LOW_ACCURACY':'OUTSIDE_RADIUS',sede.id,{distancia:geo.distance,precision:pos?.accuracy??null,radio:sede.radio_m},ua);
 // 4. Registro atómico (hora del servidor, duplicados, jornada abierta u olvidada).
 const {data:r,error}=await db.rpc('th_registrar_marcacion',{p:{empleado_id:e.id,sede_id:sede.id,qr_id:qrId,dispositivo_id:disp?.estado==='activo'?disp.id:null,lat:pos!.lat,lng:pos!.lng,
  precision_m:Math.round(pos!.accuracy),distancia_m:geo.distance,revisar:geo.flagged,idem,user_agent:ua}});
 if(error)throw error;
 const res=r as {ok:boolean;motivo?:string;tipo?:string;at?:string;inicio?:string;minutos?:number;revisar?:boolean;olvidada?:boolean};
 if(!res.ok)return intento(db,a,res.motivo||'OTRO',sede.id,{},ua);
 if(res.tipo==='salida'&&res.inicio)await detectarExtra(db,e.id,localDate(new Date(res.inicio),TZ)).catch(x=>console.error('detectarExtra',x));
 return reply({...res,sede:sede.nombre});
}

async function novedadSolicitar(db:Db,a:Actor,b:Record<string,unknown>){
 const emp=propia(a),tipo=String(b.tipo||'');if(!PEDIBLES.includes(tipo))throw new ErrorTalento('Elige el tipo de solicitud.');
 const desde=fechaOk(b.desde),hasta=fechaOk(b.hasta||b.desde);if(hasta<desde)throw new ErrorTalento('La fecha final no puede ser antes de la inicial.');
 const horas=b.horas==null||b.horas===''?null:Number(b.horas);
 if(horas!=null&&!(horas>0&&horas<=24&&desde===hasta))throw new ErrorTalento('Un permiso por horas es de un solo día y de 0,5 a 24 horas.');
 const {data:cruce}=await db.from('rrhh_ausencias').select('id').eq('empleado_id',emp).is('anulado_at',null).in('estado',['pendiente','aprobada']).lte('desde',hasta).gte('hasta',desde).limit(1);
 if(cruce?.length)throw new ErrorTalento('Ya tienes una solicitud o novedad en esas fechas.');
 const {error}=await db.from('rrhh_ausencias').insert({empleado_id:emp,tipo,desde,hasta,horas,remunerada:!['licencia_no_remunerada'].includes(tipo),nota:texto(b.nota,0,300)||null,estado:'pendiente',solicitada_por:a.usuario_id,creado_por:a.usuario_id});
 if(error)throw error;return {ok:true};
}

// ───────────────────────────── Gestión de la sede ─────────────────────────────

async function panel(db:Db,a:Actor,fecha:string){
 const ahora=new Date(),cfg=await config(db),emps=await empleadosEnAlcance(db,a),ids=emps.map(e=>e.id),sedes=await sedesMapa(db),{d0,d1}=rangoDia(fecha);
 const enIds=ids.length?ids:['00000000-0000-0000-0000-000000000000'];
 const [hor,{data:js},{data:nov},{data:pend},{data:disp},{data:ext},{data:ints},{data:rev}]=await Promise.all([
  cargarHorarios(db,ids,masDias(fecha,-1),fecha),
  db.from('th_jornadas').select('id,empleado_id,sede_id,inicio,fin,estado,nota_revision,entrada:th_marcaciones!th_jornadas_entrada_id_fkey(estado),salida:th_marcaciones!th_jornadas_salida_id_fkey(estado)').in('empleado_id',enIds).or(`and(inicio.gte.${d0},inicio.lt.${d1}),estado.eq.abierta,and(fin.gte.${d0},fin.lt.${d1})`).order('inicio'),
  db.from('rrhh_ausencias').select('empleado_id,tipo,horas').in('empleado_id',enIds).is('anulado_at',null).eq('estado','aprobada').lte('desde',fecha).gte('hasta',fecha),
  db.from('rrhh_ausencias').select('id,empleado_id,tipo,desde,hasta,horas,nota,created_at').in('empleado_id',enIds).is('anulado_at',null).eq('estado','pendiente').order('desde'),
  db.from('th_dispositivos').select('id,empleado_id,etiqueta,estado,created_at,ultimo_uso_at').in('empleado_id',enIds).neq('estado','revocado').order('created_at',{ascending:false}),
  db.from('th_horas_extra').select('id,empleado_id,fecha,detectados,nota_empleado').in('empleado_id',enIds).eq('estado','pendiente').order('fecha'),
  db.from('th_intentos').select('id,empleado_id,sede_id,motivo,detalle,at').in('empleado_id',enIds).gte('at',new Date(ahora.getTime()-7*86400000).toISOString()).order('at',{ascending:false}).limit(30),
  db.from('th_jornadas').select('id,empleado_id,sede_id,inicio,nota_revision').in('empleado_id',enIds).eq('estado','revisar').order('inicio',{ascending:false}),
 ]);
 type J={id:string;empleado_id:string;sede_id:string;inicio:string;fin:string|null;estado:string;nota_revision:string|null;entrada:{estado:string}|null;salida:{estado:string}|null};
 const jornadas=(js||[]) as unknown as J[],novs=(nov||[]) as {empleado_id:string;tipo:string;horas:number|null}[];
 const nombre=(id:string)=>emps.find(e=>e.id===id)?.nombre||'';
 const filas=emps.map(e=>{
  const pats=hor.patrones.get(e.id)||[],cam=hor.cambios.get(e.id)||[];
  const turnos=shiftsOn(pats,fecha,TZ,cam),turno=(fecha===hoy()?currentOrNextShift(pats,ahora,TZ,cam):null)||turnos[0]||null;
  const mias=jornadas.filter(j=>j.empleado_id===e.id),abierta=mias.find(j=>j.estado==='abierta'),revisar=mias.find(j=>j.estado==='revisar');
  const primera=mias[0]?.inicio||null,ultimaSalida=[...mias].reverse().find(j=>j.fin)?.fin||null;
  const trabajado=mias.reduce((s,j)=>s+Math.max(0,minutos(j.inicio,j.fin||ahora)),0);
  const tarde=turno&&primera?minutos(turno.start,primera):0,esTarde=!!turno&&!!primera&&tarde>cfg.tolerancia_min;
  const novedad=novs.find(n=>n.empleado_id===e.id&&n.horas==null);
  let estado:'revisar'|'en_jornada'|'tarde'|'termino'|'ausente'|'por_llegar'|'descanso'|'novedad'|'sin_horario';
  if(revisar)estado='revisar';else if(abierta)estado=esTarde?'tarde':'en_jornada';else if(mias.length)estado=esTarde?'tarde':'termino';
  else if(novedad)estado='novedad';else if(!pats.length&&!cam.length)estado='sin_horario';else if(!turnos.length)estado='descanso';
  else estado=ahora.getTime()>turnos[0].start.getTime()+cfg.tolerancia_min*60000?'ausente':'por_llegar';
  return {empleado_id:e.id,nombre:e.nombre,cargo:e.cargo,sede:sedes.get(e.sede_id)?.nombre||'',sede_id:e.sede_id,estado,novedad:novedad?.tipo||null,
   turno:turno?{inicio:turno.start,fin:turno.end,sede:turno.siteName,nombre:turno.templateName}:null,entrada:primera,salida:abierta?null:ultimaSalida,
   minutos:trabajado,tarde:esTarde?tarde:0,marcada:mias.some(j=>j.entrada?.estado==='revisar'||j.salida?.estado==='revisar'),exigir_celular:e.exigir_celular,
   jornadas:mias.map(j=>({id:j.id,inicio:j.inicio,fin:j.fin,estado:j.estado,sede:sedes.get(j.sede_id)?.nombre||''}))};
 });
 return {fecha,festivo:holidayOn(fecha)?.name||null,tolerancia:cfg.tolerancia_min,filas,
  pendientes:{
   novedades:((pend||[]) as {empleado_id:string}[]).map(n=>({...n,nombre:nombre(n.empleado_id)})),
   extras:((ext||[]) as {empleado_id:string}[]).map(x=>({...x,nombre:nombre(x.empleado_id)})),
   celulares:((disp||[]) as {empleado_id:string;estado:string}[]).filter(d=>d.estado==='pendiente').map(d=>({...d,nombre:nombre(d.empleado_id)})),
   revisar:((rev||[]) as {empleado_id:string;sede_id:string}[]).map(j=>({...j,nombre:nombre(j.empleado_id),sede:sedes.get(j.sede_id)?.nombre||''})),
  },
  celulares:((disp||[]) as {empleado_id:string}[]).map(d=>({...d,nombre:nombre(d.empleado_id)})),
  intentos:((ints||[]) as {empleado_id:string|null;sede_id:string|null}[]).map(i=>({...i,nombre:i.empleado_id?nombre(i.empleado_id):'',sede:i.sede_id?sedes.get(i.sede_id)?.nombre||'':''})),
  sedes:[...sedes.values()].filter(s=>s.activo&&enAlcance(a,s.id)).map(s=>({id:s.id,nombre:s.nombre}))};
}

async function verConfig(db:Db,a:Actor){
 const [cfg,sedes,{data:qrs},{data:pl}]=await Promise.all([config(db),sedesMapa(db),db.from('th_qr').select('sede_id,codigo,version,created_at').is('revocado_at',null),db.from('th_plantillas').select('*').order('inicio_min')]);
 const q=new Map(((qrs||[]) as {sede_id:string;codigo:string;version:number;created_at:string}[]).map(x=>[x.sede_id,x]));
 return {config:cfg,finanzas:a.finanzas,plantillas:pl||[],sedes:[...sedes.values()].filter(s=>s.activo&&enAlcance(a,s.id)).map(s=>({...s,qr:q.get(s.id)||null}))};
}

async function rotarQr(db:Db,a:Actor,sede:string){
 const {data:v}=await db.from('th_qr').select('version').eq('sede_id',sede).order('version',{ascending:false}).limit(1);
 const version=((v||[])[0]?.version||0)+1,codigo=randomUUID().replace(/-/g,'')+randomUUID().replace(/-/g,'').slice(0,8);
 await db.from('th_qr').update({revocado_at:new Date().toISOString()}).eq('sede_id',sede).is('revocado_at',null);
 const {error}=await db.from('th_qr').insert({sede_id:sede,codigo,version,creado_por:a.usuario_id});if(error)throw error;
 return {ok:true,codigo,version};
}

async function plantillaGuardar(db:Db,b:Record<string,unknown>){
 const nombre=texto(b.nombre,2,60),ini=String(b.inicio||''),fin=String(b.fin||'');
 if(!HHMM.test(ini)||!HHMM.test(fin))throw new ErrorTalento('Escribe la hora de inicio y de fin (HH:MM).');
 const i=aMin(ini);let f=aMin(fin);if(f<=i)f+=1440;
 const fila={nombre,inicio_min:i,fin_min:f,descanso_min:Math.max(0,Math.min(240,Math.round(Number(b.descanso_min)||0))),descanso_pagado:!!b.descanso_pagado,activa:b.activa!==false};
 const {error}=b.id?await db.from('th_plantillas').update(fila).eq('id',uuid(b.id)):await db.from('th_plantillas').insert(fila);
 if(error)throw error.code==='23505'?new ErrorTalento('Ya hay un turno con ese nombre.'):error;return {ok:true};
}

async function horarioGuardar(db:Db,a:Actor,emp:string,b:Record<string,unknown>){
 const ciclo=Number(b.ciclo)===14?14:7,desde=fechaOk(b.desde);
 const dias=(Array.isArray(b.dias)?b.dias:[]) as {dia:number;plantilla_id:string;sede_id:string}[];
 const limpios=dias.filter(d=>Number.isInteger(Number(d.dia))&&Number(d.dia)>=0&&Number(d.dia)<ciclo&&d.plantilla_id&&d.sede_id).map(d=>({dia:Number(d.dia),plantilla_id:uuid(d.plantilla_id,'el turno'),sede_id:uuid(d.sede_id,'la sede')}));
 if(!limpios.length)throw new ErrorTalento('Asigna al menos un turno en la semana.');
 for(const d of limpios)if(!enAlcance(a,d.sede_id))throw new ErrorTalento('Una de las sedes no es tuya.',403);
 const {data:futuro}=await db.from('th_horarios').select('desde').eq('empleado_id',emp).gte('desde',desde).limit(1);
 if(futuro?.length)throw new ErrorTalento(`Ya hay un horario que empieza el ${futuro[0].desde.split('-').reverse().join('/')}. Elige una fecha posterior.`);
 // El horario anterior termina el día antes: el pasado no cambia.
 await db.from('th_horarios').update({hasta:masDias(desde,-1)}).eq('empleado_id',emp).lt('desde',desde).or(`hasta.is.null,hasta.gte.${desde}`);
 const {data:h,error}=await db.from('th_horarios').insert({empleado_id:emp,nombre:texto(b.nombre,0,60)||(ciclo===14?'Rotativo 14 días':'Semanal'),ciclo_dias:ciclo,ancla:desde,desde,creado_por:a.usuario_id}).select('id').single();
 if(error)throw error;
 const {error:e2}=await db.from('th_horario_dias').insert(limpios.map(d=>({...d,horario_id:h.id})));if(e2)throw e2;
 return {ok:true};
}

async function verHorarios(db:Db,a:Actor,desde:string){
 const emps=await empleadosEnAlcance(db,a),ids=emps.map(e=>e.id),hasta=masDias(desde,13);
 const [hor,{data:hs},{data:cs},{data:pl},sedes]=await Promise.all([
  cargarHorarios(db,ids,desde,hasta),
  db.from('th_horarios').select('id,empleado_id,nombre,ciclo_dias,desde,hasta,th_horario_dias(dia,plantilla_id,sede_id)').in('empleado_id',ids.length?ids:['00000000-0000-0000-0000-000000000000']).order('desde',{ascending:false}),
  db.from('th_cambios').select('id,empleado_id,fecha,tipo,plantilla_id,sede_id,nota').in('empleado_id',ids.length?ids:['00000000-0000-0000-0000-000000000000']).is('anulado_at',null).gte('fecha',desde).lte('fecha',hasta),
  db.from('th_plantillas').select('*').order('inicio_min'),sedesMapa(db)]);
 const dias=Array.from({length:14},(_,i)=>masDias(desde,i));
 return {desde,dias,festivos:dias.map(d=>holidayOn(d)?.name||null),plantillas:pl||[],cambios:cs||[],
  sedes:[...sedes.values()].filter(s=>s.activo&&enAlcance(a,s.id)).map(s=>({id:s.id,nombre:s.nombre})),
  empleados:emps.map(e=>({id:e.id,nombre:e.nombre,sede_id:e.sede_id,horarios:((hs||[]) as {empleado_id:string}[]).filter(h=>h.empleado_id===e.id),
   semana:dias.map(d=>shiftsOn(hor.patrones.get(e.id)||[],d,TZ,hor.cambios.get(e.id)||[]).map(t=>({inicio:t.start,fin:t.end,nombre:t.templateName,sede:t.siteName,cambio:!!t.override})))}))};
}

async function revisarExtras(db:Db,a:Actor){
 const emps=await empleadosEnAlcance(db,a);if(!emps.length)return {ok:true,revisadas:0};
 const {data}=await db.from('th_jornadas').select('empleado_id,inicio').in('empleado_id',emps.map(e=>e.id)).eq('estado','cerrada').gte('inicio',zonedTimeToUtc(masDias(hoy(),-31),0,TZ).toISOString());
 const claves=new Set(((data||[]) as {empleado_id:string;inicio:string}[]).map(j=>`${j.empleado_id}|${localDate(new Date(j.inicio),TZ)}`));
 let n=0;for(const k of claves){const [e,f]=k.split('|');if(await detectarExtra(db,e,f))n++;}
 return {ok:true,revisadas:claves.size,con_extra:n};
}

async function corregirSalida(db:Db,a:Actor,b:Record<string,unknown>){
 const {data:j}=await db.from('th_jornadas').select('id,empleado_id,sede_id,inicio,estado,entrada_id').eq('id',uuid(b.jornada_id,'la jornada')).maybeSingle();
 if(!j)throw new ErrorTalento('Jornada no encontrada.',404);
 const e=await empleado(db,j.empleado_id);exigirGestor(a,e.sede_id);
 if(j.estado==='cerrada')throw new ErrorTalento('Esta jornada ya está cerrada.');
 const hora=String(b.hora||''),motivo=texto(b.motivo,5);if(!HHMM.test(hora))throw new ErrorTalento('Escribe la hora de salida (HH:MM).');
 const dia=localDate(new Date(j.inicio),TZ),fin=zonedTimeToUtc(dia,aMin(hora)+(b.dia_siguiente?1440:0),TZ);
 if(fin.getTime()<=new Date(j.inicio).getTime())throw new ErrorTalento('La salida debe ser posterior a la entrada.');
 if(fin.getTime()>Date.now())throw new ErrorTalento('La salida no puede estar en el futuro.');
 if(fin.getTime()-new Date(j.inicio).getTime()>24*3600000)throw new ErrorTalento('Una jornada no puede superar 24 horas.');
 const {data:m,error}=await db.from('th_marcaciones').insert({empleado_id:j.empleado_id,sede_id:j.sede_id,tipo:'salida',at:fin.toISOString(),origen:'manual',creado_por:a.usuario_id,motivo,corrige_id:j.entrada_id,idem:`manual-${randomUUID()}`}).select('id').single();
 if(error)throw error;
 const {error:e2}=await db.from('th_jornadas').update({salida_id:m.id,fin:fin.toISOString(),estado:'cerrada',nota_revision:`Salida registrada por ${a.finanzas?'administración':'la líder'}: ${motivo}`}).eq('id',j.id);if(e2)throw e2;
 await detectarExtra(db,j.empleado_id,dia);return {ok:true};
}

async function agregarJornada(db:Db,a:Actor,b:Record<string,unknown>){
 const e=await empleado(db,uuid(b.empleado_id,'la empleada'));exigirGestor(a,e.sede_id);
 const sede=uuid(b.sede_id,'la sede');if(!enAlcance(a,sede))throw new ErrorTalento('Esa sede no es tuya.',403);
 const fecha=fechaOk(b.fecha),ent=String(b.entrada||''),sal=String(b.salida||''),motivo=texto(b.motivo,5);
 if(!HHMM.test(ent)||!HHMM.test(sal))throw new ErrorTalento('Escribe la hora de entrada y de salida (HH:MM).');
 const i=aMin(ent);let f=aMin(sal);if(f<=i)f+=1440;
 const inicio=zonedTimeToUtc(fecha,i,TZ),fin=zonedTimeToUtc(fecha,f,TZ);
 if(fin.getTime()>Date.now())throw new ErrorTalento('La jornada no puede terminar en el futuro.');
 const {data:cruce}=await db.from('th_jornadas').select('id').eq('empleado_id',e.id).lt('inicio',fin.toISOString()).or(`fin.gt.${inicio.toISOString()},fin.is.null`).limit(1);
 if(cruce?.length)throw new ErrorTalento('Ya existe una jornada registrada en ese horario.');
 const base={empleado_id:e.id,sede_id:sede,origen:'manual',creado_por:a.usuario_id,motivo};
 const {data:m1,error:x1}=await db.from('th_marcaciones').insert({...base,tipo:'entrada',at:inicio.toISOString(),idem:`manual-${randomUUID()}`}).select('id').single();if(x1)throw x1;
 const {data:m2,error:x2}=await db.from('th_marcaciones').insert({...base,tipo:'salida',at:fin.toISOString(),idem:`manual-${randomUUID()}`}).select('id').single();if(x2)throw x2;
 const {error:x3}=await db.from('th_jornadas').insert({empleado_id:e.id,sede_id:sede,entrada_id:m1.id,salida_id:m2.id,inicio:inicio.toISOString(),fin:fin.toISOString(),estado:'cerrada',nota_revision:`Jornada registrada por ${a.finanzas?'administración':'la líder'}: ${motivo}`});
 if(x3)throw x3;await detectarExtra(db,e.id,fecha);return {ok:true};
}

async function reporte(db:Db,a:Actor,desde:string,hasta:string){
 if(hasta<desde)throw new ErrorTalento('La fecha final no puede ser antes de la inicial.');
 if((Date.parse(hasta)-Date.parse(desde))/86400000>92)throw new ErrorTalento('El reporte es de máximo 3 meses.');
 const cfg=await config(db),emps=await empleadosEnAlcance(db,a),ids=emps.map(e=>e.id),en=ids.length?ids:['00000000-0000-0000-0000-000000000000'],sedes=await sedesMapa(db);
 const [hor,{data:js},{data:ex},{data:nov}]=await Promise.all([cargarHorarios(db,ids,desde,hasta),
  db.from('th_jornadas').select('empleado_id,inicio,fin,estado').in('empleado_id',en).gte('inicio',zonedTimeToUtc(desde,0,TZ).toISOString()).lt('inicio',zonedTimeToUtc(masDias(hasta,1),0,TZ).toISOString()),
  db.from('th_horas_extra').select('empleado_id,detectados,aprobados,estado').in('empleado_id',en).gte('fecha',desde).lte('fecha',hasta).neq('estado','cancelada'),
  db.from('rrhh_ausencias').select('empleado_id,desde,hasta,horas').in('empleado_id',en).is('anulado_at',null).eq('estado','aprobada').lte('desde',hasta).gte('hasta',desde)]);
 const jornadas=(js||[]) as {empleado_id:string;inicio:string;fin:string|null;estado:string}[],extras=(ex||[]) as {empleado_id:string;detectados:number;aprobados:number|null;estado:string}[];
 const novs=(nov||[]) as {empleado_id:string;desde:string;hasta:string;horas:number|null}[],h=hoy();
 const dias:string[]=[];for(let d=desde;d<=hasta;d=masDias(d,1))dias.push(d);
 return {desde,hasta,filas:emps.map(e=>{
  const mias=jornadas.filter(j=>j.empleado_id===e.id),pats=hor.patrones.get(e.id)||[],cam=hor.cambios.get(e.id)||[];
  let tardanzas=0,ausencias=0,programado=0,diasNovedad=0;
  for(const d of dias){const t=shiftsOn(pats,d,TZ,cam);programado+=t.reduce((s,x)=>s+(x.endMin-x.startMin-(x.breakPaid?0:x.breakMinutes)),0);
   const delDia=mias.filter(j=>localDate(new Date(j.inicio),TZ)===d).sort((x,y)=>x.inicio.localeCompare(y.inicio));
   const nov=novs.some(n=>n.empleado_id===e.id&&n.horas==null&&n.desde<=d&&n.hasta>=d);if(nov)diasNovedad++;
   if(t.length&&delDia.length&&minutos(t[0].start,delDia[0].inicio)>cfg.tolerancia_min)tardanzas++;
   if(t.length&&!delDia.length&&!nov&&d<h)ausencias++;}
  const x=extras.filter(r=>r.empleado_id===e.id);
  return {nombre:e.nombre,cargo:e.cargo,sede:sedes.get(e.sede_id)?.nombre||'',dias:new Set(mias.map(j=>localDate(new Date(j.inicio),TZ))).size,
   minutos:mias.reduce((s,j)=>s+(j.fin?minutos(j.inicio,j.fin):0),0),programado,tardanzas,ausencias,dias_novedad:diasNovedad,
   por_revisar:mias.filter(j=>j.estado!=='cerrada').length,extra_detectada:x.reduce((s,r)=>s+r.detectados,0),extra_aprobada:x.reduce((s,r)=>s+(r.estado==='aprobada'?r.aprobados||0:0),0),
   extra_pendiente:x.filter(r=>r.estado==='pendiente').reduce((s,r)=>s+r.detectados,0),sin_horario:!pats.length&&!cam.length};
 })};
}

// ───────────────────────────── Pre-nómina legal ─────────────────────────────

async function calcularPrenomina(db:Db,a:Actor,periodo:string){
 const {data:p}=await db.from('nomina_periodos').select('id,desde,hasta,estado').eq('id',periodo).maybeSingle();
 if(!p)throw new ErrorTalento('Período no encontrado.',404);if(p.estado!=='borrador')throw new ErrorTalento('Esta nómina ya no está en borrador: no se recalcula.');
 const cfg=await config(db),start=p.desde as string,end=p.hasta as string;
 const [{data:pr},{data:es}]=await Promise.all([db.from('th_parametros').select('clave,valor,unidad,desde,hasta,norma,fuente_url,verificado_at'),
  db.from('nomina_empleados').select('id,nombre,tipo_contrato,sueldo_basico,horas_semanales,arl_clase,salario_integral,fecha_ingreso,contrato_inicio,contrato_fin,terminado_fecha,activo')]);
 const params:ParamRow[]=((pr||[]) as {clave:string;valor:number;unidad:string;desde:string;hasta:string|null;norma:string;fuente_url:string|null;verificado_at:string|null}[])
  .map(r=>({key:r.clave,value:Number(r.valor),unit:r.unidad,validFrom:r.desde,validTo:r.hasta,legalSource:r.norma,sourceUrl:r.fuente_url,verifiedAt:r.verificado_at,companyId:null}));
 type E={id:string;nombre:string;tipo_contrato:string|null;sueldo_basico:number;horas_semanales:number|null;arl_clase:string;salario_integral:boolean;fecha_ingreso:string|null;contrato_inicio:string|null;contrato_fin:string|null;terminado_fecha:string|null;activo:boolean};
 const emps=((es||[]) as E[]).filter(e=>{const ini=e.contrato_inicio||e.fecha_ingreso||'2000-01-01',fin=e.terminado_fecha||null;return ini<=end&&(!fin||fin>=start)&&(e.activo||!!e.terminado_fecha);});
 const ids=emps.map(e=>e.id),en=ids.length?ids:['00000000-0000-0000-0000-000000000000'];
 const r0=zonedTimeToUtc(start,0,TZ).toISOString(),r1=zonedTimeToUtc(masDias(end,1),0,TZ).toISOString();
 const [hor,{data:js},{data:ex},{data:nv}]=await Promise.all([cargarHorarios(db,ids,start,end),
  db.from('th_jornadas').select('id,empleado_id,inicio,fin,estado').in('empleado_id',en).gte('inicio',r0).lt('inicio',r1).order('inicio'),
  db.from('th_horas_extra').select('empleado_id,jornada_id,fecha,detectados,aprobados,estado').in('empleado_id',en).gte('fecha',start).lte('fecha',end),
  db.from('rrhh_ausencias').select('empleado_id,tipo,desde,hasta,horas,estado').in('empleado_id',en).is('anulado_at',null).in('estado',['aprobada','pendiente']).lte('desde',end).gte('hasta',start)]);
 const jornadas=(js||[]) as {id:string;empleado_id:string;inicio:string;fin:string|null;estado:string}[];
 const extras=(ex||[]) as {empleado_id:string;jornada_id:string|null;fecha:string;detectados:number;aprobados:number|null;estado:string}[];
 const novs=(nv||[]) as {empleado_id:string;tipo:string;desde:string;hasta:string;horas:number|null;estado:string}[];
 const filas=emps.map(e=>{
  const mias=jornadas.filter(j=>j.empleado_id===e.id),cerradas=mias.filter(j=>j.estado==='cerrada'&&j.fin),misExtras=extras.filter(x=>x.empleado_id===e.id);
  const extra=new Map<string,{d:number;a:number}>();
  for(const o of misExtras){if(o.estado==='cancelada')continue;
   const t=(o.jornada_id&&cerradas.find(j=>j.id===o.jornada_id))||cerradas.filter(j=>localDate(new Date(j.inicio),TZ)===o.fecha).at(-1);if(!t)continue;
   const c=extra.get(t.id)||{d:0,a:0};c.d+=o.detectados;if(o.estado==='aprobada')c.a+=o.aprobados||0;extra.set(t.id,c);}
  const tomado=new Set<string>();
  const sesiones:SessionInput[]=cerradas.map(j=>{const d=localDate(new Date(j.inicio),TZ);let pausa=0;
   if(!tomado.has(d)){tomado.add(d);pausa=shiftsOn(hor.patrones.get(e.id)||[],d,TZ,hor.cambios.get(e.id)||[]).filter(t=>!t.breakPaid).reduce((s,t)=>s+t.breakMinutes,0);}
   const x=extra.get(j.id);return {startAt:new Date(j.inicio),endAt:new Date(j.fin!),detectedExtraMinutes:x?.d||0,approvedExtraMinutes:x?.a||0,unpaidBreakMinutes:pausa};});
  const misNov=novs.filter(n=>n.empleado_id===e.id);
  const jornadaMax=params.filter(x=>x.key==='JORNADA_MAX_SEMANAL'&&x.validFrom<=end&&(!x.validTo||x.validTo>=end)).sort((x,y)=>y.validFrom.localeCompare(x.validFrom))[0]?.value||42;
  const r=estimatePayroll({period:{start,end},
   contract:{contractType:CONTRATO[e.tipo_contrato||'indefinido']||'INDEFINIDO',salaryType:e.salario_integral?'INTEGRAL':'ORDINARIO',monthlySalary:Number(e.sueldo_basico),
    weeklyHours:Number(e.horas_semanales||jornadaMax),arlRiskClass:(e.arl_clase||'I') as 'I',startDate:e.contrato_inicio||e.fecha_ingreso||'2000-01-01',endDate:e.terminado_fecha||e.contrato_fin||null},
   sessions:sesiones,
   novelties:misNov.filter(n=>n.estado==='aprobada').map(n=>({type:n.tipo==='permiso_remunerado'&&n.horas!=null?'PERMISO':NOVEDAD[n.tipo]||'LICENCIA_REMUNERADA',startDate:n.desde,endDate:n.hasta,hours:n.horas==null?null:Number(n.horas)})),
   pending:{sessionsToReview:mias.filter(j=>j.estado!=='cerrada').length,overtimePending:misExtras.filter(x=>x.estado==='pendiente').length,noveltiesPending:misNov.filter(n=>n.estado==='pendiente').length},
   parafiscalExempt:cfg.exoneracion_114,timeZone:TZ,params});
  const avisos:Warning[]=[...r.warnings];
  if(!e.tipo_contrato)avisos.push({code:'CONTRACT_TYPE',severity:'info',message:'Sin tipo de contrato en Contratos laborales: se estimó como término indefinido.'});
  if(!e.horas_semanales)avisos.push({code:'WEEKLY_HOURS',severity:'info',message:`Sin horas semanales en su ficha: se usó la jornada máxima vigente (${jornadaMax} h).`});
  if(!mias.length)avisos.push({code:'NO_ATTENDANCE',severity:'info',message:'Sin marcaciones en el período: solo se estimó el salario por días (sin recargos ni horas extra).'});
  return {periodo_id:periodo,empleado_id:e.id,bloqueado:r.blocked,devengado:r.gross,deducciones:r.deductions,neto:r.net,costo_empleador:r.employerCost,dias_pagados:r.paidDays,
   conceptos:r.lines,advertencias:avisos,minutos:r.minutes,snapshot:r.snapshot,calculado_por:a.usuario_id,calculado_at:new Date().toISOString()};
 });
 await db.from('th_prenomina').delete().eq('periodo_id',periodo).not('empleado_id','in',`(${en.join(',')})`);
 if(filas.length){const {error}=await db.from('th_prenomina').upsert(filas,{onConflict:'periodo_id,empleado_id'});if(error)throw error;}
 return {ok:true,empleados:filas.length,bloqueados:filas.filter(f=>f.bloqueado).length};
}

async function verPrenomina(db:Db,periodo:string){
 const [{data:p},{data:f},{data:e}]=await Promise.all([db.from('nomina_periodos').select('id,mes,tipo,desde,hasta,estado').eq('id',periodo).maybeSingle(),
  db.from('th_prenomina').select('*').eq('periodo_id',periodo),db.from('nomina_empleados').select('id,nombre,documento,cargo,sede_id')]);
 const em=new Map(((e||[]) as {id:string;nombre:string;documento:string;cargo:string;sede_id:string}[]).map(x=>[x.id,x]));
 return {periodo:p,filas:((f||[]) as {empleado_id:string}[]).map(x=>({...x,empleado:em.get(x.empleado_id)||null})).sort((x,y)=>String(x.empleado?.nombre).localeCompare(String(y.empleado?.nombre)))};
}

async function parametroNuevo(db:Db,a:Actor,b:Record<string,unknown>){
 const clave=String(b.clave||''),valor=Number(b.valor),desde=fechaOk(b.desde),norma=texto(b.norma,3,300);
 const {data:ant}=await db.from('th_parametros').select('id,unidad,desde').eq('clave',clave).order('desde',{ascending:false}).limit(1);
 const previo=(ant||[])[0] as {id:string;unidad:string;desde:string}|undefined;if(!previo)throw new ErrorTalento('Parámetro desconocido.');
 if(!Number.isFinite(valor))throw new ErrorTalento('Escribe el valor.');if(desde<=previo.desde)throw new ErrorTalento('La nueva versión debe empezar después de la vigente.');
 await db.from('th_parametros').update({hasta:masDias(desde,-1)}).eq('id',previo.id).or(`hasta.is.null,hasta.gte.${desde}`);
 const {error}=await db.from('th_parametros').insert({clave,valor,unidad:previo.unidad,desde,norma,fuente_url:texto(b.fuente_url,0,300)||null,notas:texto(b.notas,0,300)||null,verificado_at:hoy(),verificado_por:a.usuario_id});
 if(error)throw error;return {ok:true};
}

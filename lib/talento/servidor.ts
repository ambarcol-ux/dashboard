import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {createHash} from 'node:crypto';
import {DEFAULT_TZ,localDate,shiftsOn,zonedTimeToUtc,type OverrideInput,type PatternInput} from '@/lib/talento/horario';

/** Talento humano (traído de Nexora, 29/12/2026): lo que /api/talento comparte. Lee y escribe con la cuenta de servicio, siempre
 *  dentro del alcance de th_actor() del usuario (finanzas: todas las sedes; líder o franquiciado: las suyas; empleada: lo suyo). */
export type Db=SupabaseClient;
export const TZ=DEFAULT_TZ;
export type Actor={usuario_id:string;finanzas:boolean;gestiona:boolean;sedes:string[]|null;empleado:{id:string;nombre:string;sede_id:string;exigir_celular:boolean}|null};
export class ErrorTalento extends Error{constructor(msg:string,public status=400){super(msg);}}

export const servicio=()=>{const k=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!k)throw new ErrorTalento('El servidor no tiene configurada la llave de servicio.',503);
 return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,k,{auth:{persistSession:false,autoRefreshToken:false}});};

export async function actorDe(request:Request):Promise<Actor>{
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))throw new ErrorTalento('Inicia sesión.',401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await userDb.rpc('th_actor');
 if(error||!data)throw new ErrorTalento('Inicia sesión.',401);
 return data as Actor;
}
/** La sede está en el alcance del gestor (finanzas ve todas). */
export const enAlcance=(a:Actor,sede:string|null|undefined)=>a.finanzas||(a.gestiona&&!!sede&&(a.sedes||[]).includes(sede));
export function exigirGestor(a:Actor,sede?:string|null){
 if(!a.gestiona)throw new ErrorTalento('Esta acción es de la líder de la sede, el franquiciado o administración.',403);
 if(sede!==undefined&&!enAlcance(a,sede))throw new ErrorTalento('Esa sede no es tuya.',403);
}
export function exigirFinanzas(a:Actor){if(!a.finanzas)throw new ErrorTalento('Solo administración y contabilidad.',403);}
export const hashToken=(t:string)=>createHash('sha256').update(t).digest('hex');
export const hoy=()=>localDate(new Date(),TZ);
export const masDias=(iso:string,n:number)=>new Date(Date.parse(`${iso}T00:00:00Z`)+n*86400000).toISOString().slice(0,10);
export const minutos=(a:string|Date,b:string|Date)=>Math.round((new Date(b).getTime()-new Date(a).getTime())/60000);

export type Empleado={id:string;nombre:string;cargo:string;sede_id:string;usuario_id:string|null;activo:boolean;terminado_fecha:string|null;exigir_celular:boolean};
export async function empleadosEnAlcance(db:Db,a:Actor):Promise<Empleado[]>{
 let q=db.from('nomina_empleados').select('id,nombre,cargo,sede_id,usuario_id,activo,terminado_fecha,exigir_celular').eq('activo',true).is('terminado_fecha',null).order('nombre');
 if(!a.finanzas)q=q.in('sede_id',a.sedes?.length?a.sedes:['00000000-0000-0000-0000-000000000000']);
 const {data,error}=await q;if(error)throw new ErrorTalento(error.message,500);return (data||[]) as Empleado[];
}
export async function empleado(db:Db,id:string):Promise<Empleado>{
 const {data}=await db.from('nomina_empleados').select('id,nombre,cargo,sede_id,usuario_id,activo,terminado_fecha,exigir_celular').eq('id',id).maybeSingle();
 if(!data)throw new ErrorTalento('Empleada no encontrada.',404);return data as Empleado;
}
export async function sedesMapa(db:Db){const {data}=await db.from('sedes').select('id,nombre,activo,latitud,longitud,radio_m').order('nombre');
 return new Map(((data||[]) as {id:string;nombre:string;activo:boolean;latitud:number|null;longitud:number|null;radio_m:number}[]).map(s=>[s.id,s]));}
export async function config(db:Db){const {data}=await db.from('th_config').select('*').eq('id',1).maybeSingle();
 return (data||{tolerancia_min:5,precision_max_m:100,exigir_celular:true,exoneracion_114:false,horas_extra_min:15}) as {tolerancia_min:number;precision_max_m:number;exigir_celular:boolean;exoneracion_114:boolean;horas_extra_min:number};}

/** Horarios (patrones semanales o de 14 días) y cambios puntuales, listos para lib/talento/horario.ts. */
export async function cargarHorarios(db:Db,empleados:string[],desde:string,hasta:string){
 const patrones=new Map<string,PatternInput[]>(),cambios=new Map<string,OverrideInput[]>();
 if(!empleados.length)return {patrones,cambios};
 const [{data:h},{data:c},sedes]=await Promise.all([
  db.from('th_horarios').select('id,empleado_id,ciclo_dias,ancla,desde,hasta,th_horario_dias(dia,sede_id,th_plantillas(nombre,inicio_min,fin_min,descanso_min,descanso_pagado))').in('empleado_id',empleados).lte('desde',hasta).or(`hasta.is.null,hasta.gte.${desde}`),
  db.from('th_cambios').select('empleado_id,fecha,tipo,sede_id,th_plantillas(nombre,inicio_min,fin_min,descanso_min,descanso_pagado)').in('empleado_id',empleados).is('anulado_at',null).gte('fecha',masDias(desde,-1)).lte('fecha',hasta),
  sedesMapa(db),
 ]);
 type Pl={nombre:string;inicio_min:number;fin_min:number;descanso_min:number;descanso_pagado:boolean};
 for(const r of (h||[]) as unknown as {empleado_id:string;ciclo_dias:number;ancla:string;desde:string;hasta:string|null;th_horario_dias:{dia:number;sede_id:string;th_plantillas:Pl}[]}[]){
  const l=patrones.get(r.empleado_id)||[];
  l.push({cycleDays:r.ciclo_dias,anchorDate:new Date(`${r.ancla}T00:00:00Z`),effectiveFrom:new Date(`${r.desde}T00:00:00Z`),effectiveTo:r.hasta?new Date(`${r.hasta}T00:00:00Z`):null,
   days:r.th_horario_dias.map(d=>({dayIndex:d.dia,siteId:d.sede_id,siteName:sedes.get(d.sede_id)?.nombre||'Sede',template:{name:d.th_plantillas.nombre,startMin:d.th_plantillas.inicio_min,endMin:d.th_plantillas.fin_min,breakMinutes:d.th_plantillas.descanso_min,breakPaid:d.th_plantillas.descanso_pagado}}))});
  patrones.set(r.empleado_id,l);
 }
 for(const r of (c||[]) as unknown as {empleado_id:string;fecha:string;tipo:string;sede_id:string|null;th_plantillas:Pl|null}[]){
  const l=cambios.get(r.empleado_id)||[],p=r.th_plantillas;
  l.push({workDate:r.fecha,status:r.tipo==='turno'?'PLANNED':'CANCELLED',start:zonedTimeToUtc(r.fecha,p?.inicio_min||0,TZ),end:zonedTimeToUtc(r.fecha,p?.fin_min||0,TZ),
   breakMinutes:p?.descanso_min||0,breakPaid:p?.descanso_pagado||false,siteId:r.sede_id||'',siteName:r.sede_id?sedes.get(r.sede_id)?.nombre||'Sede':'',templateName:p?.nombre||'Descanso'});
  cambios.set(r.empleado_id,l);
 }
 return {patrones,cambios};
}

/** Horas extra de una empleada en una fecha: registrado − programado, desde el umbral de Configuración. Idempotente; solo si tiene
 *  horario ese día (sin horario no se sabe qué es extra). La decisión de la líder nunca cambia el tiempo registrado. */
export async function detectarExtra(db:Db,emp:string,fecha:string){
 const cfg=await config(db);
 const {patrones,cambios}=await cargarHorarios(db,[emp],fecha,fecha);
 const tieneHorario=(patrones.get(emp)||[]).length>0||(cambios.get(emp)||[]).some(c=>c.workDate===fecha);
 if(!tieneHorario)return null;
 const turnos=shiftsOn(patrones.get(emp)||[],fecha,TZ,cambios.get(emp)||[]);
 const d0=zonedTimeToUtc(fecha,0,TZ).toISOString(),d1=zonedTimeToUtc(masDias(fecha,1),0,TZ).toISOString();
 const {data:js}=await db.from('th_jornadas').select('id,inicio,fin').eq('empleado_id',emp).eq('estado','cerrada').gte('inicio',d0).lt('inicio',d1).order('inicio');
 const jornadas=(js||[]) as {id:string;inicio:string;fin:string}[];if(!jornadas.length)return null;
 const trabajado=jornadas.reduce((a,j)=>a+minutos(j.inicio,j.fin),0),programado=turnos.reduce((a,t)=>a+(t.endMin-t.startMin),0);
 const detectado=Math.max(0,trabajado-programado);
 const {data:ex}=await db.from('th_horas_extra').select('id,jornada_id,detectados,estado').eq('empleado_id',emp).eq('fecha',fecha).order('created_at');
 const previas=(ex||[]) as {id:string;jornada_id:string|null;detectados:number;estado:string}[];
 const decididos=previas.filter(r=>r.estado==='aprobada'||r.estado==='rechazada').reduce((a,r)=>a+r.detectados,0);
 const pendiente=previas.find(r=>r.estado==='pendiente'),resto=detectado-decididos,ultima=jornadas[jornadas.length-1];
 if(resto<cfg.horas_extra_min){
  if(pendiente&&resto<=0)await db.from('th_horas_extra').update({estado:'cancelada',detectados:0}).eq('id',pendiente.id);
  else if(pendiente)await db.from('th_horas_extra').update({detectados:resto}).eq('id',pendiente.id);
  return null;
 }
 if(pendiente){await db.from('th_horas_extra').update({detectados:resto,jornada_id:previas.some(r=>r.jornada_id===ultima.id&&r.id!==pendiente.id)?pendiente.jornada_id:ultima.id}).eq('id',pendiente.id);return pendiente.id;}
 const {data:n}=await db.from('th_horas_extra').insert({empleado_id:emp,fecha,detectados:resto,jornada_id:previas.some(r=>r.jornada_id===ultima.id)?null:ultima.id}).select('id').single();
 return n?.id||null;
}

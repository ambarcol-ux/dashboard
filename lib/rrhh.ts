// Recursos humanos: labour contracts and absences (vacations, sick leave, licences) on top of the Nómina employees.
import {isColombianHoliday} from './first-visit-calendar';

export type TipoContrato='termino_fijo'|'indefinido'|'obra_labor'|'aprendizaje'|'prestacion_servicios';
export const TIPOS_CONTRATO:Record<TipoContrato,string>={termino_fijo:'Término fijo',indefinido:'Término indefinido',obra_labor:'Obra o labor',aprendizaje:'Aprendizaje (SENA)',prestacion_servicios:'Prestación de servicios'};
export const CONTRATO_CON_FIN:TipoContrato[]=['termino_fijo','aprendizaje','prestacion_servicios'];

export type TipoAusencia='vacaciones'|'incapacidad_eps'|'incapacidad_arl'|'licencia_maternidad'|'licencia_paternidad'|'luto'|'calamidad'|'permiso_remunerado'|'licencia_no_remunerada';
export const TIPOS_AUSENCIA:Record<TipoAusencia,{label:string;color:string}>={
 vacaciones:{label:'Vacaciones',color:'bg-sky-100 text-sky-800'},
 incapacidad_eps:{label:'Incapacidad EPS',color:'bg-rose-100 text-rose-800'},
 incapacidad_arl:{label:'Incapacidad ARL (accidente laboral)',color:'bg-red-100 text-red-800'},
 licencia_maternidad:{label:'Licencia de maternidad',color:'bg-pink-100 text-pink-800'},
 licencia_paternidad:{label:'Licencia de paternidad',color:'bg-indigo-100 text-indigo-800'},
 luto:{label:'Licencia de luto',color:'bg-gray-200 text-gray-800'},
 calamidad:{label:'Calamidad doméstica',color:'bg-amber-100 text-amber-800'},
 permiso_remunerado:{label:'Permiso remunerado',color:'bg-emerald-100 text-emerald-800'},
 licencia_no_remunerada:{label:'Licencia no remunerada',color:'bg-orange-100 text-orange-800'},
};
export type Ausencia={id:string;empleado_id:string;tipo:TipoAusencia;desde:string;hasta:string;dias_habiles:number|null;remunerada:boolean;anulado_at?:string|null};

const dia=(s:string)=>Date.UTC(Number(s.slice(0,4)),Number(s.slice(5,7))-1,Number(s.slice(8,10)));
const iso=(t:number)=>new Date(t).toISOString().slice(0,10);
export const diasEntre=(desde:string,hasta:string)=>Math.round((dia(hasta)-dia(desde))/86400000);

// Calendar days of [desde,hasta] that fall inside [d0,d1].
export function diasCruce(desde:string,hasta:string,d0:string,d1:string){
 const a=Math.max(dia(desde),dia(d0)),b=Math.min(dia(hasta),dia(d1));
 return b<a?0:Math.round((b-a)/86400000)+1;
}

// Working days for vacations: Monday to Saturday (the stores open on Saturday), without Colombian holidays.
export function diasHabiles(desde:string,hasta:string){
 let n=0;
 for(let t=dia(desde);t<=dia(hasta);t+=86400000){const d=new Date(t);if(d.getUTCDay()!==0&&!isColombianHoliday(iso(t)))n++;}
 return n;
}

// Vacations: 15 working days per year worked (proportional), minus the ones already taken.
export function saldoVacaciones(ingreso:string|null,hoy:string,ausencias:Ausencia[],empleado:string){
 const tomados=ausencias.filter(a=>a.empleado_id===empleado&&a.tipo==='vacaciones'&&!a.anulado_at).reduce((s,a)=>s+(a.dias_habiles||0),0);
 if(!ingreso||ingreso>hoy)return {causados:0,tomados,saldo:-tomados};
 const causados=Math.floor(diasEntre(ingreso,hoy)*15/365*10)/10;
 return {causados,tomados,saldo:Math.round((causados-tomados)*10)/10};
}

// Unpaid days of an employee inside a payroll period (commercial month: never more than the period days).
export function diasNoRemunerados(ausencias:Ausencia[],empleado:string,d0:string,d1:string,tope:number){
 const n=ausencias.filter(a=>a.empleado_id===empleado&&!a.remunerada&&!a.anulado_at).reduce((s,a)=>s+diasCruce(a.desde,a.hasta,d0,d1),0);
 return Math.min(tope,n);
}

export type EstadoContrato={texto:string;tono:'ok'|'aviso'|'alerta'|'gris'};
export function estadoContrato(e:{tipo_contrato:string|null;contrato_fin:string|null;periodo_prueba_fin:string|null;terminado_fecha:string|null},hoy:string):EstadoContrato{
 if(e.terminado_fecha)return {texto:`Terminado el ${e.terminado_fecha.split('-').reverse().join('/')}`,tono:'gris'};
 if(!e.tipo_contrato)return {texto:'Sin contrato registrado',tono:'alerta'};
 if(e.contrato_fin){
  const d=diasEntre(hoy,e.contrato_fin);
  if(d<0)return {texto:`Venció hace ${-d} día${d===-1?'':'s'}: prorroga o termina`,tono:'alerta'};
  if(d<=45)return {texto:`Vence en ${d} día${d===1?'':'s'}${d<=30?' · ya pasó el plazo de preaviso':''}`,tono:d<=30?'alerta':'aviso'};
 }
 if(e.periodo_prueba_fin&&e.periodo_prueba_fin>=hoy&&diasEntre(hoy,e.periodo_prueba_fin)<=15)return {texto:`Periodo de prueba termina en ${diasEntre(hoy,e.periodo_prueba_fin)} días`,tono:'aviso'};
 return {texto:'Vigente',tono:'ok'};
}

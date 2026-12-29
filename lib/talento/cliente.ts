'use client';
import {supabase} from '@/lib/supabase';

/** Llamadas de las pantallas de Talento humano a /api/talento, con la sesión y la identificación de este celular. */
const CLAVE='ambar_th_dispositivo';
export function tokenDispositivo(){
 let t=localStorage.getItem(CLAVE);
 if(!t||t.length<20){const b=new Uint8Array(32);crypto.getRandomValues(b);t=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem(CLAVE,t);}
 return t;
}
async function cabeceras(){
 const s=(await supabase.auth.getSession()).data.session;
 return {'Content-Type':'application/json',Authorization:`Bearer ${s?.access_token||''}`,'x-th-dispositivo':tokenDispositivo()};
}
export async function thGet<T=Record<string,unknown>>(accion:string,params:Record<string,string>={}):Promise<T>{
 const r=await fetch(`/api/talento?${new URLSearchParams({accion,...params})}`,{headers:await cabeceras(),cache:'no-store'});
 const d=await r.json().catch(()=>({error:'Sin respuesta del servidor.'}));if(!r.ok)throw new Error(d.error||'No se pudo cargar.');return d as T;
}
export async function thPost<T=Record<string,unknown>>(accion:string,body:Record<string,unknown>={}):Promise<T>{
 const r=await fetch('/api/talento',{method:'POST',headers:await cabeceras(),body:JSON.stringify({accion,...body})});
 const d=await r.json().catch(()=>({error:'Sin respuesta del servidor.'}));if(!r.ok)throw Object.assign(new Error(d.error||'No se pudo guardar.'),{datos:d});return d as T;
}
export const hora=(iso:string|null|undefined)=>iso?new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',hour:'numeric',minute:'2-digit'}).format(new Date(iso)):'—';
export const fechaCorta=(iso:string)=>iso.split('-').reverse().join('/');
export const horasMin=(m:number|null|undefined)=>m==null?'—':`${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')} min`;
export const minAHora=(m:number)=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
export const TIPOS_NOVEDAD:Record<string,string>={vacaciones:'Vacaciones',permiso_remunerado:'Permiso remunerado',licencia_no_remunerada:'Licencia no remunerada',calamidad:'Calamidad doméstica',
 luto:'Licencia de luto',incapacidad_eps:'Incapacidad (EPS)',incapacidad_arl:'Incapacidad laboral (ARL)',licencia_maternidad:'Licencia de maternidad',licencia_paternidad:'Licencia de paternidad',
 ausencia_injustificada:'Ausencia injustificada',suspension:'Suspensión'};
export const ESTADO_SOLICITUD:Record<string,[string,string]>={pendiente:['Pendiente','bg-amber-100 text-amber-800'],aprobada:['Aprobada','bg-emerald-100 text-emerald-800'],
 rechazada:['Rechazada','bg-rose-100 text-rose-800'],retirada:['Retirada','bg-gray-100 text-gray-600'],cancelada:['Cancelada','bg-gray-100 text-gray-600']};

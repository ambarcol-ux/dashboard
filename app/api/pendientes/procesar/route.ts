import {publicServerClient} from '@/lib/public-db';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
import type {EmailConnection} from '@/lib/email-providers';
import {avisoInterno} from '@/lib/cuentas-cobro';
export const dynamic='force-dynamic';
export const maxDuration=60;
const reply=(d:unknown,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store'}});
type Item={titulo:string;sede:string|null;vence_at:string;estado:'verde'|'amarillo'|'rojo'};
const dia=(iso:string)=>new Date(iso).toLocaleDateString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short'});

/** 8:00 a. m. (pg_cron «mi-bandeja-resumen»): each person gets what is due today or overdue; from the escalation date,
 *  whoever receives escalations gets what is overdue for more than 48 hours, with the name of who has it. */
export async function POST(request:Request){
 if(!authorizedVisitWorker(request))return reply({error:'No autorizado'},401);
 const db=publicServerClient(),origin=(process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin).replace(/\/$/,'');
 const {data,error}=await db.rpc('pendientes_resumen_diario');
 if(error)return reply({error:error.message},503);
 const r=data as {activo:boolean;personas:{email:string;nombre:string;items:Item[]}[];escalar_a:string|null;escalas:{persona:string;titulo:string;sede:string|null;horas:number}[]};
 if(!r.activo)return reply({activo:false});
 const {data:conn}=await db.rpc('integracion_correo_servidor');
 if(!conn?.secreto||!conn.activo)return reply({error:'sin conexión de correo'});
 let personas=0;
 for(const p of r.personas){
  const urgentes=p.items.filter(i=>i.estado!=='verde');if(!urgentes.length)continue;
  const rojos=urgentes.filter(i=>i.estado==='rojo').length;
  await avisoInterno(conn as EmailConnection,[p.email],rojos?`Tienes ${rojos} pendiente(s) vencido(s) · Mi bandeja`:`Pendientes que vencen hoy · Mi bandeja`,
   [`Hola, ${p.nombre.split(' ')[0]}. Esto depende de ti:`,...urgentes.slice(0,15).map(i=>`${i.estado==='rojo'?'🔴 Vencido':'🟡 Vence hoy'}: ${i.titulo}${i.sede?` (${i.sede})`:''} · plazo ${dia(i.vence_at)}`),
    ...(urgentes.length>15?[`…y ${urgentes.length-15} más.`]:[]),'Si alguno no depende de ti, en Mi bandeja toca «No depende de mí» y pásalo a quien le toca.'],`${origin}/dashboard/mi-bandeja`);
  personas++;
 }
 if(r.escalar_a&&r.escalas.length)await avisoInterno(conn as EmailConnection,[r.escalar_a],`${r.escalas.length} pendiente(s) vencido(s) hace más de 48 horas`,
  [...r.escalas.slice(0,30).map(e=>`${e.persona}: ${e.titulo}${e.sede?` (${e.sede})`:''} · vencido hace ${e.horas<48?`${e.horas} h`:`${Math.round(e.horas/24)} días`}`),
   ...(r.escalas.length>30?[`…y ${r.escalas.length-30} más.`]:[])],`${origin}/dashboard/mi-bandeja`);
 return reply({personas,escalas:r.escalas.length});
}

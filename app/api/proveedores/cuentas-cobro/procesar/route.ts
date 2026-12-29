import {publicServerClient} from '@/lib/public-db';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
import type {EmailConnection} from '@/lib/email-providers';
import {avisoInterno,cop,correosLideres,enviarCuentaProveedor} from '@/lib/cuentas-cobro';
export const dynamic='force-dynamic';
export const maxDuration=60;
const reply=(d:unknown,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store'}});

/** Cada 10 minutos (pg_cron «cuentas-cobro-proveedores»): marca lo realizado, arma las cuentas del corte del viernes 12:00 m,
 *  avisa a quien las revisa, envía al proveedor lo que quedó pendiente de envío y el sábado recuerda las que no se han firmado. */
export async function POST(request:Request){
 if(!authorizedVisitWorker(request))return reply({error:'No autorizado'},401);
 try{
  const db=publicServerClient(),origin=(process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin).replace(/\/$/,'');
  const {data:tick,error}=await db.rpc('cc_tick');
  if(error)return reply({error:error.message},503);
  const t=tick as {realizados:number;nuevas:number;avisar_validacion:{sede:string;correo:string;n:number;total:number}[];por_enviar:string[];recordar:string[]};
  const {data:conn}=await db.rpc('integracion_correo_servidor');
  if(!conn?.secreto||!conn.activo)return reply({...t,correo:'sin conexión de correo'});
  for(const a of t.avisar_validacion)await avisoInterno(conn as EmailConnection,[a.correo],`Cuentas de cobro por revisar · ${a.sede}`,
   [`Se cerró el corte del viernes: hay ${a.n} cuenta(s) de cobro de proveedores de ${a.sede} por ${cop(a.total)}.`,'Revísalas y toca «Enviar al proveedor» lo más pronto posible para que alcancen a firmar y se paguen el sábado.'],
   `${origin}/dashboard/proveedores/pagos`,a.sede);
  let enviadas=0,recordadas=0;
  for(const [ids,recordatorio] of [[t.por_enviar,false],[t.recordar,true]] as [string[],boolean][]){
   for(const id of ids){
    const {data:k}=await db.from('cuentas_cobro').select('id,token,consecutivo,neto,bruto,detalle,sede_id,proveedores(nombre,correo),sedes(nombre)').eq('id',id).maybeSingle();
    if(!k)continue;
    const p=k.proveedores as unknown as {nombre:string;correo:string|null},s=k.sedes as unknown as {nombre:string};
    try{
     if(!p?.correo)throw Error('el proveedor no tiene correo');
     await enviarCuentaProveedor(conn as EmailConnection,{token:k.token,consecutivo:k.consecutivo,neto:Number(k.neto),bruto:Number(k.bruto),proveedor:p.nombre,correo:p.correo,sede:s?.nombre||'',servicios:(k.detalle as unknown[]).length},origin,recordatorio);
     await db.from('cuentas_cobro').update(recordatorio?{recordatorio_at:new Date().toISOString()}:{enviada_at:new Date().toISOString(),envio_error:null}).eq('id',id);
     if(recordatorio){recordadas++;
      await avisoInterno(conn as EmailConnection,await correosLideres(db,k.sede_id),`Cuenta de cobro sin firmar · ${p.nombre}`,
       [`${p.nombre} no ha firmado su cuenta de cobro N.° ${k.consecutivo} por ${cop(Number(k.neto))}. Ya le llegó el recordatorio al correo.`,'Recuérdale que la firme hoy desde el enlace del correo; sin firma no se le puede pagar.'],`${origin}/dashboard/proveedores/pagos`,s?.nombre||'');}
     else enviadas++;
    }catch(e){await db.from('cuentas_cobro').update(recordatorio?{recordatorio_at:new Date().toISOString()}:{envio_error:String((e as Error).message).slice(0,300)}).eq('id',id);}
   }
  }
  return reply({...t,enviadas,recordadas});
 }catch{return reply({error:'El servicio no está disponible.'},503);}
}

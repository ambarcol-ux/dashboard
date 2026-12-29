import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply,UUID_RE} from '@/lib/public-db';
import type {EmailConnection} from '@/lib/email-providers';
import {avisoInterno,cop,correosLideres,cuentaLink,enviarCuentaProveedor} from '@/lib/cuentas-cobro';
import {sendEmail} from '@/lib/email-providers';
export const dynamic='force-dynamic';

/** Pagos a proveedores › Cuentas de cobro. La acción se valida con la sesión de quien la hace (contadora o franquiciado, por sede);
 *  el correo lo manda el servidor en el mismo momento, para que el proveedor firme lo más pronto posible. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const body=await request.json().catch(()=>({})) as {accion?:string;id?:string;motivo?:string};
 const id=String(body.id||'');
 if(!UUID_RE.test(id))return publicReply({error:'Cuenta no válida.'},400);
 const origin=(process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin).replace(/\/$/,'');
 try{
  const db=publicServerClient();
  if(body.accion==='enviar'){
   const {error}=await userDb.rpc('cuenta_cobro_enviar',{p_id:id});
   if(error)return publicReply({error:error.message},400);
  }else if(body.accion==='devolver'){
   const {error}=await userDb.rpc('cuenta_cobro_devolver',{p_id:id,p_motivo:body.motivo||''});
   if(error)return publicReply({error:error.message},400);
  }else if(body.accion!=='pagada')return publicReply({error:'Acción no válida.'},400);
  const {data:k}=await db.from('cuentas_cobro').select('id,token,consecutivo,neto,bruto,detalle,sede_id,estado,proveedores(nombre,correo),sedes(nombre)').eq('id',id).maybeSingle();
  if(!k)return publicReply({error:'Cuenta no encontrada.'},404);
  if(body.accion==='pagada'){
   // Solo quien puede pagar esa sede ve la cuenta en su lista: así se confirma que el aviso lo pide alguien autorizado.
   const {data:lista}=await userDb.rpc('cuentas_cobro_lista',{p_estado:'Pagada'});
   if(!((lista||[]) as {id:string;puede:boolean}[]).some(x=>x.id===id&&x.puede))return publicReply({error:'No autorizado.'},403);
  }
  const {data:conn}=await db.rpc('integracion_correo_servidor');
  if(!conn?.secreto||!conn.activo)return publicReply({ok:true,correo:false,aviso:'No hay conexión de correo: el correo saldrá cuando se conecte.'});
  const p=k.proveedores as unknown as {nombre:string;correo:string|null},s=k.sedes as unknown as {nombre:string};
  if(body.accion==='enviar'){
   try{
    await enviarCuentaProveedor(conn as EmailConnection,{token:k.token,consecutivo:k.consecutivo,neto:Number(k.neto),bruto:Number(k.bruto),proveedor:p.nombre,correo:String(p.correo||''),sede:s?.nombre||'',servicios:(k.detalle as unknown[]).length},origin);
    await db.from('cuentas_cobro').update({enviada_at:new Date().toISOString(),envio_error:null}).eq('id',id);
    return publicReply({ok:true,correo:true});
   }catch(e){
    await db.from('cuentas_cobro').update({envio_error:String((e as Error).message).slice(0,300)}).eq('id',id);
    return publicReply({ok:true,correo:false,aviso:`Quedó enviada, pero el correo falló (${(e as Error).message}). El ERP lo reintenta solo en los próximos minutos.`});
   }
  }
  if(body.accion==='devolver'){
   await avisoInterno(conn as EmailConnection,await correosLideres(db,k.sede_id),`Cuenta de cobro devuelta · ${p.nombre}`,
    [`La cuenta de cobro N.° ${k.consecutivo} de ${p.nombre} se devolvió a la sede para corregirla.`,`Qué corregir: ${String(body.motivo||'').trim()}`,
     'Corrige el servicio en el contrato (Proveedores del contrato) o el arreglo del vestido. En los minutos siguientes el ERP arma de nuevo la cuenta para revisión.'],
    `${origin}/dashboard`,s?.nombre||'');
   return publicReply({ok:true});
  }
  if(p?.correo){
   const link=cuentaLink(origin,k.token),texto=`Hola ${p.nombre.split(/\s+/)[0]}, se te pagó la cuenta de cobro N.° ${k.consecutivo} por ${cop(Number(k.neto))}. Tu copia firmada está aquí: ${link}`;
   await sendEmail(conn as EmailConnection,{to:p.correo,nombre:p.nombre,asunto:`Pago de tu cuenta de cobro N.° ${k.consecutivo}`,texto,
    html:`<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937"><h2>Tu cuenta de cobro N.° ${k.consecutivo} quedó pagada</h2><p>${texto.replace(link,`<a href="${link}">${link}</a>`)}</p></div>`});
  }
  return publicReply({ok:true});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

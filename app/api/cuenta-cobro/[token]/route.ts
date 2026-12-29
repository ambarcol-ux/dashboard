import {publicServerClient,publicReply,readJson,UUID_RE,validSignature} from '@/lib/public-db';
import type {EmailConnection} from '@/lib/email-providers';
import {avisoInterno,correosLideres,CUENTAS_BUCKET,cuentaCobroPdf,type CuentaPublica} from '@/lib/cuentas-cobro';
export const dynamic='force-dynamic';

const PILA_TIPOS:Record<string,string>={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};

/** El proveedor abre su cuenta de cobro con el enlace del correo (sin usuario). ?pdf=1 descarga la copia firmada. */
export async function GET(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 if(!UUID_RE.test(token))return publicReply({error:'Enlace no válido.'},400);
 try{
  const db=publicServerClient();
  const {data,error}=await db.rpc('cuenta_cobro_publica',{p_token:token});
  if(error)return publicReply({error:'No se pudo consultar la cuenta de cobro.'},503);
  if(!data)return publicReply({error:'Esta cuenta de cobro no existe o ya no está disponible.'},404);
  const k=data as CuentaPublica;
  if(new URL(request.url).searchParams.get('pdf')){
   if(!k.firmada_at)return publicReply({error:'La cuenta aún no está firmada.'},409);
   let pdf:Buffer|null=null;
   if(k.pdf_path){const {data:f}=await db.storage.from(CUENTAS_BUCKET).download(k.pdf_path);if(f)pdf=Buffer.from(await f.arrayBuffer());}
   pdf??=cuentaCobroPdf(k);
   return new Response(new Uint8Array(pdf),{headers:{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="cuenta-cobro-${k.consecutivo}.pdf"`,'Cache-Control':'no-store'}});
  }
  return publicReply({...k,firma_base64:k.firma_base64?true:null});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 if(!UUID_RE.test(token))return publicReply({error:'Enlace no válido.'},400);
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 let body:{accion?:string;nombre?:string;documento?:string;declarante?:boolean;no_obligado?:boolean;firma?:unknown;motivo?:string;pila?:{tipo?:string;base64?:string}|null};
 try{body=await readJson(request,4_400_000);}catch{return publicReply({error:'Solicitud no válida.'},400);}
 try{
  const db=publicServerClient(),origin=(process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin).replace(/\/$/,'');
  const {data:actual}=await db.rpc('cuenta_cobro_publica',{p_token:token});
  if(!actual)return publicReply({error:'Esta cuenta de cobro no existe o ya no está disponible.'},404);
  const k0=actual as CuentaPublica;
  if(body.accion==='objetar'){
   const {data,error}=await db.rpc('cuenta_cobro_objetar',{p_token:token,p_motivo:String(body.motivo||'')});
   if(error)return publicReply({error:error.message},400);
   const sede=(data as {sede_id:string}).sede_id;
   const {data:conn}=await db.rpc('integracion_correo_servidor');
   if(conn?.secreto&&conn.activo){
    const {data:s}=await db.from('sedes').select('correo_cuentas_cobro').eq('id',sede).maybeSingle();
    await avisoInterno(conn as EmailConnection,[...await correosLideres(db,sede),String(s?.correo_cuentas_cobro||'')],`${k0.proveedor.nombre} no está de acuerdo con su cuenta de cobro`,
     [`${k0.proveedor.nombre} revisó su cuenta de cobro N.° ${k0.consecutivo} y escribió: «${String(body.motivo||'').trim()}».`,
      'La sede corrige el servicio en el contrato o el arreglo del vestido; luego quien revisa toca «Devolver a la sede» y el ERP arma la cuenta de nuevo para enviarla.'],
     `${origin}/dashboard/proveedores/pagos`,k0.empresa.sede);
   }
   return publicReply({ok:true});
  }
  if(body.accion!=='firmar')return publicReply({error:'Acción no válida.'},400);
  if(!validSignature(body.firma))return publicReply({error:'Dibuja tu firma.'},400);
  let pila_path:string|null=null;
  if(body.pila?.base64){
   const ext=PILA_TIPOS[String(body.pila.tipo||'')];
   if(!ext)return publicReply({error:'La planilla debe ser PDF o imagen.'},400);
   const bytes=Buffer.from(String(body.pila.base64).replace(/^data:[^,]+,/,''),'base64');
   if(bytes.length>3*1024*1024)return publicReply({error:'La planilla supera 3 MB.'},400);
   pila_path=`${k0.proveedor.id}/pila-cuenta-${k0.consecutivo}-${k0.id}.${ext}`;
   const up=await db.storage.from(CUENTAS_BUCKET).upload(pila_path,bytes,{contentType:String(body.pila.tipo),upsert:true});
   if(up.error)return publicReply({error:'No se pudo guardar la planilla. Intenta de nuevo.'},503);
  }
  const ip=(request.headers.get('x-forwarded-for')||'').split(',')[0].trim();
  const {error}=await db.rpc('cuenta_cobro_firmar',{p_token:token,p_datos:{nombre:body.nombre,documento:body.documento,declarante:body.declarante,no_obligado:body.no_obligado,firma:body.firma,ip,pila_path}});
  if(error)return publicReply({error:error.message},400);
  // Copia fija en PDF: lo que firmó queda guardado como soporte (no bloquea la firma si falla).
  try{
   const {data:firmada}=await db.rpc('cuenta_cobro_publica',{p_token:token});
   const k=firmada as CuentaPublica,path=`${k.proveedor.id}/cuenta-cobro-${k.consecutivo}-${k.id}.pdf`;
   const up=await db.storage.from(CUENTAS_BUCKET).upload(path,cuentaCobroPdf(k),{contentType:'application/pdf',upsert:true});
   if(!up.error)await db.from('cuentas_cobro').update({pdf_path:path}).eq('id',k.id);
  }catch(e){console.error('PDF de la cuenta de cobro:',e);}
  return publicReply({ok:true});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

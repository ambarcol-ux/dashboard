import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
export const dynamic='force-dynamic';

const EXT:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};

/** Finanzas › Compras de vestidos: «subir» gives a one-time link to upload the purchase document (factura, contrato de compraventa…)
 *  into comprobantes_caja/compras-vestidos/…; «ver» opens it. Only administración or contabilidad (checked with the user's own session). */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const [{data:admin},{data:fin}]=await Promise.all([userDb.rpc('es_admin'),userDb.rpc('es_finanzas')]);
 if(admin!==true&&fin!==true)return publicReply({error:'Solo administración o contabilidad.'},403);
 const b=await request.json().catch(()=>({})) as {accion?:string;tipo?:string;path?:string};
 const storage=publicServerClient().storage.from('comprobantes_caja');
 if(b.accion==='ver'){
  const path=String(b.path||'');
  if(!path.startsWith('compras-vestidos/'))return publicReply({error:'Archivo no válido.'},400);
  const {data,error}=await storage.createSignedUrl(path,600);
  return error||!data?publicReply({error:'No se pudo abrir el soporte.'},503):publicReply({url:data.signedUrl});
 }
 const ext=EXT[String(b.tipo)];if(!ext)return publicReply({error:'Sube el soporte en JPG, PNG, WEBP o PDF.'},400);
 const ruta=`compras-vestidos/${crypto.randomUUID()}.${ext}`;
 const {data,error}=await storage.createSignedUploadUrl(ruta);
 if(error)return publicReply({error:'No se pudo preparar la subida.'},500);
 return publicReply({ok:true,ruta,token:data.token});
}

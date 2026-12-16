import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
export const dynamic='force-dynamic';

const EXT:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Recursos humanos files (signed contracts, extensions, sick-leave supports) in the private bucket documentos_rrhh, which has no
 *  storage policies: only administration and accounting (rrhh_puede) get a one-time upload link or a 5-minute link to open one. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:puede}=await userDb.rpc('rrhh_puede');
 if(puede!==true)return publicReply({error:'Solo administración y contabilidad.'},403);
 const b=await request.json().catch(()=>({})) as {accion?:string;empleado_id?:string;tipo?:string;ruta?:string};
 const bucket=publicServerClient().storage.from('documentos_rrhh');
 if(b.accion==='ver'){
  const ruta=String(b.ruta||'');
  if(!UUID.test(ruta.split('/')[0]||'')||ruta.includes('..'))return publicReply({error:'Archivo inválido.'},400);
  const {data,error}=await bucket.createSignedUrl(ruta,300);
  if(error||!data?.signedUrl)return publicReply({error:'No se pudo abrir el archivo.'},404);
  return publicReply({ok:true,url:data.signedUrl});
 }
 const ext=EXT[String(b.tipo)];if(!ext)return publicReply({error:'Sube el archivo en PDF, JPG, PNG o WEBP.'},400);
 if(!UUID.test(String(b.empleado_id||'')))return publicReply({error:'Empleada inválida.'},400);
 const ruta=`${b.empleado_id}/${crypto.randomUUID()}.${ext}`;
 const {data,error}=await bucket.createSignedUploadUrl(ruta);
 if(error)return publicReply({error:'No se pudo preparar la subida.'},500);
 return publicReply({ok:true,ruta,token:data.token});
}

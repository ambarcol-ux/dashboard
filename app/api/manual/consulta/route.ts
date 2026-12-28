import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
import {askManual,aiErrorText} from '@/lib/whatsapp-ai';

/** «Pregúntale a Ámbar» in Manuales: any signed-in user of the ERP. Read only. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth}=await userDb.auth.getUser(bearer.slice(7));
 if(!auth.user)return publicReply({error:'Inicia sesión.'},401);
 const body=await request.json().catch(()=>({})) as {pregunta?:string;pasajes?:{fuente?:string;texto?:string}[]};
 const pregunta=String(body.pregunta||'').trim().slice(0,500);
 if(pregunta.length<4)return publicReply({error:'Escribe tu pregunta.'},400);
 const pasajes=(Array.isArray(body.pasajes)?body.pasajes:[]).slice(0,30).map(p=>({fuente:String(p?.fuente||'').slice(0,160),texto:String(p?.texto||'').slice(0,700)})).filter(p=>p.texto);
 const {data:perfil}=await userDb.from('profiles').select('sedes(nombre)').eq('id',auth.user.id).maybeSingle();
 const sede=(perfil as {sedes?:{nombre?:string}|null}|null)?.sedes?.nombre||null;
 try{return publicReply(await askManual(publicServerClient(),pregunta,pasajes,sede));}
 catch(e){return publicReply({error:aiErrorText(e)},502);}
}

import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
export const dynamic='force-dynamic';

const EXT:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};

/** Nómina: one-time links to upload the payment receipt into each paid store's cash receipts (comprobantes_caja/<sede>/nomina/…).
 *  Only administration and accounting (nomina_sedes_pago returns nothing to anyone else). */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const b=await request.json().catch(()=>({})) as {periodo_id?:string;tipo?:string};
 const ext=EXT[String(b.tipo)];if(!ext)return publicReply({error:'Sube el comprobante en JPG, PNG, WEBP o PDF.'},400);
 const {data:sedes}=await userDb.rpc('nomina_sedes_pago',{p_periodo:b.periodo_id});
 const lista=(Array.isArray(sedes)?sedes:[]).map(x=>String(typeof x==='object'&&x?Object.values(x)[0]:x)).filter(Boolean);
 if(!lista.length)return publicReply({error:'No tienes acceso a esta nómina o no tiene valores por pagar.'},403);
 const subidas:{sede_id:string;ruta:string;token:string}[]=[];
 for(const sede of lista){
  const ruta=`${sede}/nomina/${crypto.randomUUID()}.${ext}`;
  const {data,error}=await publicServerClient().storage.from('comprobantes_caja').createSignedUploadUrl(ruta);
  if(error)return publicReply({error:'No se pudo preparar la subida.'},500);
  subidas.push({sede_id:sede,ruta,token:data.token});
 }
 return publicReply({ok:true,subidas});
}

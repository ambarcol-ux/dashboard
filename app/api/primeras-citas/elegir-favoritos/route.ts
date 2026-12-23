import {publicServerClient,publicReply} from '@/lib/public-db';
import {verifyChooseFavorites} from '@/lib/first-visit-links';
export const dynamic='force-dynamic';

const key=()=>process.env.FIRST_VISIT_LINK_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY||'';
// Dress type of the visit → dress classification shown to her.
const TIPO:Record<string,string>={'xv años':'XV Años',quince:'XV Años',gala:'Gala',grado:'Gala',novia:'Novia'};

/** The customer marks her own favorites after her visit (link from the same-day follow-up).
 *  · {token}: her store's dresses with photo (of her dress type) and the favorites already marked.
 *  · {token, codigos}: saves up to 3 favorites (public.favoritos_por_clienta). Nothing else of the ERP. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const body=await request.json().catch(()=>({})) as {token?:string;codigos?:string[]};
 const v=verifyChooseFavorites(String(body.token||''),key());
 if(!v)return publicReply({error:'El enlace no es válido o ya venció. Escríbenos por WhatsApp y te enviamos uno nuevo.'},404);
 try{
  const db=publicServerClient();
  if(Array.isArray(body.codigos)){
   const {data,error}=await db.rpc('favoritos_por_clienta',{p_id:v.id,p_codigos:body.codigos.slice(0,3).map(x=>String(x).slice(0,20))});
   if(error)return publicReply({error:error.message},400);
   return publicReply({ok:true,favoritos:data});
  }
  const {data:c}=await db.from('primeras_citas').select('id,cliente_nombre,sede_id,tipo_vestido,favoritos').eq('id',v.id).maybeSingle();
  if(!c)return publicReply({error:'El enlace no es válido.'},404);
  const clasif=TIPO[String(c.tipo_vestido||'').trim().toLowerCase()];
  const [{data:s},{data:cl}]=await Promise.all([db.from('sedes').select('nombre').eq('id',c.sede_id).maybeSingle(),clasif?db.from('clasificaciones_vestido').select('id').eq('nombre',clasif).maybeSingle():Promise.resolve({data:null})]);
  let q=db.from('vestidos').select('codigo,nombre,color,talla,foto_frente,imagen_url').or(`sede_actual_id.eq.${c.sede_id},sede_principal_id.eq.${c.sede_id}`).eq('archivado',false).order('codigo').limit(300);
  if(cl?.id)q=q.eq('clasificacion_id',cl.id);
  const {data:ves}=await q;
  type V={codigo:string;nombre:string|null;color:string|null;talla:string|null;foto_frente:string|null;imagen_url:string|null};
  const vistos=new Set<string>();
  const vestidos=((ves||[]) as V[]).map(x=>({codigo:String(x.codigo).trim().toUpperCase(),nombre:x.nombre,color:x.color,talla:x.talla,foto:[x.foto_frente,x.imagen_url].find(u=>u&&/^https:\/\//.test(u))||null}))
   .filter(x=>x.foto&&!vistos.has(x.codigo)&&vistos.add(x.codigo));
  return publicReply({nombre:String(c.cliente_nombre||'').trim().split(/\s+/)[0]||'',sede:s?.nombre||'',sede_id:c.sede_id,favoritos:c.favoritos||[],vestidos});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

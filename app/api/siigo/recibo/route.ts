import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply,UUID_RE} from '@/lib/public-db';
import {siigo,type SiigoCred,type Params} from '@/lib/siigo';
export const dynamic='force-dynamic';
export const maxDuration=30;
type Value=Record<string,any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Contract › Siigo › «Ver recibo»: the cash receipt (abono or deposit) as Siigo's PDF when Siigo serves it,
 *  otherwise its data so the browser prints the ERP copy. Only someone who can see the contract's Siigo box. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const body=await request.json().catch(()=>({})) as {contrato_id?:string;documento_id?:string};
 if(!UUID_RE.test(String(body.contrato_id||''))||!UUID_RE.test(String(body.documento_id||'')))return publicReply({error:'Recibo no válido.'},400);
 const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:info,error:denied}=await userDb.rpc('siigo_contrato',{p_contrato:body.contrato_id});
 if(denied||!((info as Value)?.documentos||[]).some((d:Value)=>d.id===body.documento_id))return publicReply({error:'No tienes acceso a este recibo.'},403);
 const db=publicServerClient();
 const {data:doc}=await db.from('siigo_documentos').select('id,tipo,estado,sede_id,siigo_id,siigo_numero,respuesta,datos,contrato_id').eq('id',body.documento_id).eq('contrato_id',body.contrato_id).maybeSingle();
 if(!doc||doc.estado!=='enviado'||!['recibo_caja','anticipo'].includes(doc.tipo))return publicReply({error:'Este recibo todavía no está en Siigo.'},400);
 const {data:k}=await db.from('contratos').select('numero_contrato,cliente_nombre,cliente_documento,sede').eq('id',body.contrato_id).maybeSingle();
 const r=(doc.respuesta||{}) as Value,d=(doc.datos||{}) as Value;
 const datos={numero:doc.siigo_numero||r.name||'',fecha:r.date||d.fecha||'',tipo:doc.tipo,valor:Number(r.payment?.value??d.valor??0),medio:r.payment?.name||'',
  factura:r.items?.[0]?.due?.prefix?`${r.items[0].due.prefix}-${r.items[0].due.consecutive}`:'',observaciones:r.observations||'',
  contrato:k?.numero_contrato||'',cliente:k?.cliente_nombre||'',documento:k?.cliente_documento||r.customer?.identification||'',sede:k?.sede||''};
 // Siigo's own PDF, when its API serves it for vouchers; any failure falls back to the ERP copy.
 if(doc.siigo_id&&doc.sede_id){try{
  const {data:all}=await db.rpc('siigo_credenciales_activas_servidor');
  const raw=((all||[]) as SiigoCred[]).find(c=>c.sede_id===doc.sede_id);
  if(raw){const p=await siigo({...raw,parametros:(raw.parametros||{}) as Params},`/v1/vouchers/${doc.siigo_id}/pdf`) as Value;
   if(typeof p?.base64==='string'&&p.base64.length>100)return publicReply({pdf:p.base64,datos});}
 }catch{/* not served by Siigo: ERP copy */}}
 return publicReply({datos});
}

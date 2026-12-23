import {createClient} from '@supabase/supabase-js';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
import {loadWhatsappSettings} from '@/lib/whatsapp-config';
import {conversationFor,sendBestFollowup,sendChooseFavorites,sendClosingFollowup,sendExpertFollowup} from '@/lib/whatsapp-inbox';
import {chooseFavoritesToken} from '@/lib/first-visit-links';
import {availabilityAnswer} from '@/lib/dress-availability';
import {PROMO_FIELDS,promoForGreeting,type Promotion} from '@/lib/promotions';
import {whatsappPhone} from '@/lib/first-visit-links';
export const dynamic='force-dynamic';
export const maxDuration=60;

type Etapa={seguimiento_id:string;cita_id:string;etapa:number;total:number;nombre:string|null;telefono:string;sede:string;tipo:string;motivo:string|null;tipo_vestido:string|null;fecha_evento:string|null;comercial:boolean};
const TIPO:Record<string,string>={asistida:'asistió y no alquiló',no_asistida:'no asistió a su cita',vitrina:'visitó la tienda (vitrina) y no alquiló'};

/** Monday to Saturday 10:05 a. m. and 4:05 p. m. (Supabase cron): sends the due follow-up stages by WhatsApp (304) with the follow-up template.
 *  When the customer answers, the chat AI continues (it receives the follow-up context). Off when the AI's automatic replies are off. */
export async function POST(request:Request){
 if(!authorizedVisitWorker(request))return Response.json({error:'No autorizado'},{status:401});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:cfg}=await db.from('whatsapp_ia_config').select('auto_activa').eq('id',1).maybeSingle();
 if(!cfg?.auto_activa)return Response.json({activo:false,motivo:'Respuestas automáticas de la IA apagadas'});
 const settings=await loadWhatsappSettings(db);
 if(!settings.token||!settings.phoneNumberId)return Response.json({activo:false,motivo:'WhatsApp sin configurar'});
 const {data,error}=await db.rpc('seguimientos_auto_tomar',{p_limite:40});
 if(error)return Response.json({error:error.message},{status:500});
 let enviados=0;const errores:string[]=[];let promos:Promotion[]|null=null;const sedes=new Map<string,string>();
 for(const e of (data||[]) as Etapa[]){
  if(!promos){const [{data:p},{data:s}]=await Promise.all([db.from('promociones').select(PROMO_FIELDS).eq('activo',true),db.from('sedes').select('id,nombre')]);
   promos=(p||[]) as Promotion[];for(const x of (s||[]) as {id:string;nombre:string}[])sedes.set(x.nombre.toLowerCase(),x.id);}
  const phone=whatsappPhone(e.telefono),nombre=String(e.nombre||'').trim().split(/\s+/)[0]||'hola',sede=e.sede||'';
  try{
   // The promotion in force for her store and dress type goes in the greeting as the hook to answer (plain greeting if none or template pending).
   const promo=promoForGreeting(promos,sedes.get(sede.toLowerCase())||null,e.tipo_vestido);
   // Expert message (her favorite, why she did not rent, who decides, weeks to her event) signed by her advisor; plain follow-up otherwise.
   const {data:ci}=await db.from('primeras_citas').select('favoritos,quien_decide,asesora_id,responsable_id').eq('id',e.cita_id).maybeSingle();
   const c=(ci||{}) as {favoritos?:string[]|null;quien_decide?:string|null;asesora_id?:string|null;responsable_id?:string|null};
   const quien=c.asesora_id||c.responsable_id;
   const {data:pf}=quien?await db.from('profiles').select('nombre').eq('id',quien).maybeSingle():{data:null};
   const asesora=String((pf as {nombre?:string}|null)?.nombre||'').trim().split(/\s+/)[0]||null;
   // Her first favorite still free on her event date (real availability): the strongest reason to write.
   const fav=(c.favoritos||[])[0];
   let favoritoLibre=false;
   if(fav&&e.fecha_evento&&e.tipo!=='no_asistida'){
    const {data:v}=await db.from('vestidos').select('id').eq('codigo',fav).eq('archivado',false).order('id').limit(5);
    const lista=(v||[]) as {id:string}[],uno=lista.length===1?lista[0].id:null;
    const r=uno?await availabilityAnswer(db as never,{fecha:e.fecha_evento,vestidoId:uno}).catch(()=>null):null;
    favoritoLibre=!!r&&'disponible' in r&&r.disponible;
   }
   // Last stage: the closing message. Before that, the expert message; else the plain one. The promotion goes only to who did not come
   // (with who came, the personal message answers better than the discount).
   const ultima=e.total>=2&&e.etapa>=e.total;
   // First stage of who came, when we do not know her favorites: she marks them herself (same day, link valid 45 days).
   const elegir=e.tipo==='asistida'&&e.etapa===1&&!(c.favoritos||[]).length&&!ultima;
   const linkKey=process.env.FIRST_VISIT_LINK_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY||'';
   const experto=(elegir&&linkKey?await sendChooseFavorites(settings,phone,nombre,sede,chooseFavoritesToken(e.cita_id,Date.now()+45*86400000,linkKey)):null)
    ||(ultima?await sendClosingFollowup(settings,phone,nombre,sede):null)
    ||await sendExpertFollowup(settings,phone,{nombre,asesora,sede,etapa:e.etapa,motivo:e.motivo,favoritos:c.favoritos||[],decide:c.quien_decide||null,fechaEvento:e.fecha_evento,tipo:e.tipo,total:e.total,favoritoLibre});
   const {waId,texto}=experto||await sendBestFollowup(settings,phone,nombre,sede,e.tipo==='no_asistida'?promo:null),now=new Date().toISOString();
   // Mirrored in the inbox: when she answers, the AI knows why we wrote and continues the conversation.
   const conv=await conversationFor(db,phone,e.nombre);
   await db.from('whatsapp_mensajes').insert({conversacion_id:conv.id,wa_id:waId,direccion:'saliente',origen:'ia',tipo:'template',texto,estado:'sent',created_at:now});
   await db.from('whatsapp_conversaciones').update({ultimo_mensaje:texto.slice(0,200),ultimo_at:now,ia_pausada:false,ia_pausada_at:null,ia_pausada_por:null,
    ia_resumen:`Seguimiento automático ${e.etapa}/${e.total}: ${TIPO[e.tipo]||'no alquiló'}${e.tipo_vestido?` · ${e.tipo_vestido}`:''}${e.motivo?` · Motivo: ${e.motivo}`:''}${c.favoritos?.length?` · Se midió: ${c.favoritos.join(', ')}`:''}${c.quien_decide?` · Decide: ${c.quien_decide}`:''}`.slice(0,500)}).eq('id',conv.id);
   await db.rpc('seguimiento_auto_registrar',{p_id:e.seguimiento_id,p_ok:true,p_texto:texto,p_error:null});
   enviados++;
  }catch(err){
   const m=err instanceof Error?err.message:'Error';errores.push(m);
   await db.rpc('seguimiento_auto_registrar',{p_id:e.seguimiento_id,p_ok:false,p_texto:null,p_error:m});
   if(/plantilla/i.test(m))break;// template not approved yet: the rest waits for the next run
  }
 }
 return Response.json({enviados,errores:errores.slice(0,5)});
}

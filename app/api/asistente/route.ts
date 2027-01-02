import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
import {askManual,aiErrorText} from '@/lib/whatsapp-ai';
import {ACCIONES,consultar,ejecutar,interpretar,prepararAccion,type Accion,type Perfil,type Respuesta} from '@/lib/asistente';

export const maxDuration=60;
/** Tope diario del Asistente Ámbar en todo el ERP (orden del dueño: «súper económico»): ~US$ 1 al día como máximo. */
const TOPE_DIARIO=2500;

/** Asistente Ámbar (flotante en todo el ERP, equipo con sesión). Dudas → manual; consultas → datos del ERP; acciones → tarjeta
 *  que se ejecuta solo al confirmar, con la sesión de la persona (mismas reglas y permisos que los botones del ERP). */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth}=await db.auth.getUser(bearer.slice(7));
 if(!auth.user)return publicReply({error:'Inicia sesión.'},401);
 const body=await request.json().catch(()=>({})) as {mensaje?:string;ruta?:string;pasajes?:{fuente?:string;texto?:string}[];confirmar?:{accion?:string;datos?:Record<string,unknown>;valores?:Record<string,unknown>}};
 const [{data:pr},{data:admin}]=await Promise.all([db.from('profiles').select('sede_id,sedes(nombre)').eq('id',auth.user.id).maybeSingle(),db.rpc('es_admin')]);
 const perfil:Perfil={id:auth.user.id,sede_id:(pr as {sede_id?:string|null}|null)?.sede_id||null,sede:(pr as {sedes?:{nombre?:string}|null}|null)?.sedes?.nombre||null,admin:admin===true};

 // Confirmation of a card: runs the ERP action with her session.
 if(body.confirmar){
  const accion=String(body.confirmar.accion||'') as Accion;
  if(!ACCIONES.includes(accion))return publicReply({error:'Acción no válida.'},400);
  try{return publicReply({texto:await ejecutar(db,accion,body.confirmar.datos||{},body.confirmar.valores||{})} satisfies Respuesta);}
  catch(e){return publicReply({error:e instanceof Error?e.message:'No se pudo hacer.'},400);}
 }

 const mensaje=String(body.mensaje||'').trim().slice(0,500),ruta=String(body.ruta||'').slice(0,200);
 if(mensaje.length<2)return publicReply({error:'Escribe lo que necesitas.'},400);
 const sv=publicServerClient();
 const desde=new Date(Date.now()-5*3600000).toISOString().slice(0,10)+'T05:00:00Z';
 const {count}=await sv.from('ia_consumo').select('id',{count:'exact',head:true}).in('funcion',['asistente_erp','consulta_manual']).gte('created_at',desde);
 if((count||0)>=TOPE_DIARIO)return publicReply({texto:'El asistente llegó a su tope de hoy. Usa el Manual de usuario o vuelve a intentarlo mañana.'} satisfies Respuesta);
 const pasajes=(Array.isArray(body.pasajes)?body.pasajes:[]).slice(0,30).map(p=>({fuente:String(p?.fuente||'').slice(0,160),texto:String(p?.texto||'').slice(0,700)})).filter(p=>p.texto);
 const duda=async(nota='')=>{const r=await askManual(sv,mensaje,pasajes,perfil.sede);return {texto:`${nota}${r.respuesta}`,duda:true,sugerencias:[]} satisfies Respuesta;};
 try{
  const i=await interpretar(mensaje,ruta);
  if(i.tipo==='consulta'&&i.intent!=='ninguna')return publicReply(await consultar(db,i,ruta,perfil));
  if(i.tipo==='accion'&&i.intent!=='ninguna')return publicReply(await prepararAccion(db,i,ruta,perfil));
  if(i.tipo==='fuera'){
   // Not supported yet: the manual's step by step, and it goes to «Lo que le falta a la IA» so the most requested ones get added.
   const falta=`Asistente ERP (no sabe hacerlo aún): ${mensaje}`.slice(0,300);
   const {data:igual}=await sv.from('whatsapp_ia_faltantes').select('id,veces').eq('estado','pendiente').eq('falta',falta).maybeSingle();
   if(igual)await sv.from('whatsapp_ia_faltantes').update({veces:igual.veces+1,ultima_at:new Date().toISOString()}).eq('id',igual.id);
   else await sv.from('whatsapp_ia_faltantes').insert({falta,pregunta:`Asesora (Asistente): ${mensaje}`.slice(0,500)});
   return publicReply(await duda('Eso todavía no lo hago yo, pero te dejo cómo hacerlo 👇\n\n'));
  }
  return publicReply(await duda());
 }catch(e){return publicReply({error:aiErrorText(e)},502);}
}

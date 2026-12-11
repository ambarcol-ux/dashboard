import {createClient} from '@supabase/supabase-js';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
import {sendEmail,type EmailConnection} from '@/lib/email-providers';
export const dynamic='force-dynamic';
export const maxDuration=60;

type Chat={id:string;nombre:string;motivo:string;desde:string;nuevo:boolean};
type Sede={sede_id:string;sede:string;correos:string[];total:number;chats:Chat[]};
const esc=(s:string)=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
const espera=(iso:string)=>{const m=Math.max(0,Math.round((Date.now()-new Date(iso).getTime())/60000));return m<60?`${m} min`:m<1440?`${Math.round(m/60)} h`:`${Math.round(m/1440)} días`;};

/** Every 15 minutes in store hours (Supabase cron «whatsapp-aviso-lideres»): e-mails each sede's leaders (rol asesora_lider) the chats the AI
 *  handed to a person and nobody has answered for 30 minutes. A chat is notified once per new customer message (aviso_lider_at). */
export async function POST(request:Request){
 if(!authorizedVisitWorker(request))return Response.json({error:'No autorizado'},{status:401});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:sedes,error}=await db.rpc('whatsapp_avisos_lider');
 if(error)return Response.json({error:'No se pudo consultar los chats'},{status:503});
 if(!(sedes as Sede[]|null)?.length)return Response.json({enviados:0});
 const {data:conn}=await db.rpc('integracion_correo_servidor');
 if(!conn?.secreto||!conn.activo)return Response.json({enviados:0,errores:['Sin conexión de correo activa.']});
 const origin=process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin,link=`${origin}/dashboard/whatsapp?filtro=atender`;
 let enviados=0;const errores:string[]=[];
 for(const s of sedes as Sede[]){
  if(!s.correos.length){errores.push(`${s.sede}: sin líder con correo`);continue;}
  const nuevos=s.chats.filter(c=>c.nuevo),lista=s.chats.slice(0,30);
  const asunto=`${s.total} clienta${s.total===1?'':'s'} esperando respuesta en WhatsApp · ${s.sede}`;
  const filas=lista.map(c=>`<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><b>${esc(c.nombre)}</b>${c.nuevo?' <span style="color:#b91c1c">· nuevo</span>':''}<br><small style="color:#555">${esc(c.motivo||'Pidió atención de una persona')}</small></td><td style="padding:6px 8px;border-bottom:1px solid #eee;white-space:nowrap;color:#b91c1c">${espera(c.desde)}</td></tr>`).join('');
  const html=`<p>Hola 💛</p><p>En <b>${esc(s.sede)}</b> hay <b>${s.total}</b> clienta${s.total===1?'':'s'} que la IA pasó a una asesora y llevan más de 30 minutos sin respuesta${nuevos.length?` (${nuevos.length} nueva${nuevos.length===1?'':'s'} desde el último aviso)`:''}.</p>
<p>Respóndelas en orden: primero las que quieren comprar o separar, luego los reclamos. Al terminar, toca <b>Marcar resuelto</b>.</p>
<table style="border-collapse:collapse;width:100%;max-width:640px;font-size:14px">${filas}</table>${s.total>lista.length?`<p>Y ${s.total-lista.length} más.</p>`:''}
<p><a href="${link}" style="background:#9333ea;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700">Abrir chats por atender</a></p>`;
  const texto=`En ${s.sede} hay ${s.total} clientas esperando respuesta de una asesora en WhatsApp (más de 30 minutos). ${lista.map(c=>`${c.nombre} (${espera(c.desde)})`).join(', ')}. Ábrelas en ${link}`;
  let ok=false;
  for(const to of s.correos){const r=await sendEmail(conn as EmailConnection,{to,nombre:null,asunto,html,texto});if(r.ok)ok=true;else errores.push(`${s.sede}: ${r.error}`);}
  if(ok){enviados++;await db.from('whatsapp_conversaciones').update({aviso_lider_at:new Date().toISOString()}).in('id',nuevos.map(c=>c.id));}
 }
 return Response.json({enviados,errores});
}

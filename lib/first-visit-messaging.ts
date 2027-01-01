import {createHmac,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {whatsappPhone} from './first-visit-links';
import {visitDate,visitSite,visitTime,type VisitSite} from './first-visit-sites';
import {isColombianHoliday} from './first-visit-calendar';
export function validMetaSignature(raw:string,signature:string,secret:string){
 if(!secret||!/^sha256=[a-f0-9]{64}$/.test(signature))return false;
 const expected='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
 return timingSafeEqual(Buffer.from(signature),Buffer.from(expected));
}
export type NotificationVisit={id:string;fecha:string;hora:string;cliente_nombre:string;telefono:string;sede_id:string;modalidad:string};
export function whatsappPayload(type:string,c:NotificationVisit,site:string,link:string,lang='es_CO'){
 const text=(value:string)=>({type:'text',text:value});
 const template=(name:string,values:string[],language='es')=>({type:'template',template:{name,language:{code:language},components:[{type:'body',parameters:values.map(text)}]}});
 let content:Record<string,unknown>;
 const date=c.fecha.split('-').reverse().join('/');
 if(type==='confirmacion')content=template('ambar_confirmacion_cita',[c.cliente_nombre,site,date,c.hora.slice(0,5)]);
 else if(type==='recordatorio24'||type==='recordatorio2')content=template('ambar_recordatorio_cita',[c.cliente_nombre,type==='recordatorio24'?'24':'2',site,date,c.hora.slice(0,5),link]);
 else if(type==='post_cita')content={type:'template',template:{name:'ambar_post_cita_asistencia',language:{code:lang},components:['pc_asisti','pc_no_asisti'].map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))}};
 else if(type==='pregunta_alquiler')content={type:'interactive',interactive:{type:'button',body:{text:'Gracias por visitarnos. ¿Alquilaste tu vestido con Ámbar Couture?'},action:{buttons:[{type:'reply',reply:{id:'pc_alquile',title:'Sí alquilé'}},{type:'reply',reply:{id:'pc_no_alquile',title:'No alquilé'}}]}}};
 else if(type==='pregunta_motivo')content={type:'interactive',interactive:{type:'list',body:{text:'¿Cuál fue la principal razón por la que no alquilaste?'},action:{button:'Elegir motivo',sections:[{title:'Motivo principal',rows:[['mot_precio','Precio'],['mot_no_vestido','No encontré vestido'],['mot_otras_tiendas','Visitaré otras tiendas'],['mot_consultar','Debo consultarlo'],['mot_fecha_evento','Fecha del evento'],['mot_talla_diseno','Talla / diseño / ajuste'],['mot_otro','Otro']].map(([id,title])=>({id,title}))}]}}};
 else if(type==='reagendar')content={type:'text',text:{preview_url:false,body:`Puedes reprogramar tu primera cita aquí:\n${link}`}};
 else if(type==='recuperar')content=template(RECOVERY_TEMPLATE,[c.cliente_nombre,link],lang);
 // Survey after every attended visit (vitrina, store or virtual) when her 24 hours are closed: template with the same three buttons.
 else if(type==='encuesta_visita')content={type:'template',template:{name:VISIT_SURVEY_TEMPLATE,language:{code:lang},components:[{type:'body',parameters:[text(c.cliente_nombre.split(' ')[0]),text(site)]},...['sat_excelente','sat_bien','sat_mejorar'].map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
 else throw Error('Tipo de notificación desconocido');
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),...content};
}
/** Templates created in WhatsApp Manager for attendance (see docs/plantillas-whatsapp.md). */
export const REMINDER_CONFIRM_TEMPLATE='ambar_recordatorio_confirmar',RECOVERY_TEMPLATE='ambar_cita_reprogramar';
/** Missed visit with the real date and two buttons (see docs/plantillas-whatsapp.md); used first, ambar_cita_reprogramar is the fallback. */
export const RECOVERY_V2_TEMPLATE='ambar_cita_reprogramar_v2',RECOVERY_ACTIONS=['rp_reagendar','rp_asesora'] as const;
export function recoveryV2Payload(c:NotificationVisit,lang='es_CO'){
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name:RECOVERY_V2_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:[c.cliente_nombre.split(' ')[0],visitDate(c.fecha)].map(text=>({type:'text',text}))},
  ...RECOVERY_ACTIONS.map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
}
/** Same reminder with a third button «No puedo» (see docs/plantillas-whatsapp.md); used first, the two-button one is the fallback. */
/** Promotion campaign to past first visits that did not rent (rows «promo_campana»): the approved promo template with
 *  «Quiero mi cita · No recibir más» (pr_vcita / pr_vbaja, answered by handleCrmButtons: the first one also sends the campaign image). «promo» is the benefit sentence. */
export const PROMO_CAMPAIGN_TYPE='promo_campana',PROMO_CAMPAIGN_TEMPLATE='ambar_seguimiento_promo_botones';
/** Ley 2300 de 2023: commercial messages only Monday to Friday 7:00–19:00 and Saturday 8:00–15:00 (Bogotá), never on Sundays
 *  or holidays. Returns null when «now» is inside that window, otherwise the next moment a promotion may go out. */
export function nextCommercialSlot(now=Date.now()):string|null{
 for(let i=0;i<20;i++){
  const b=new Date(now-5*3600000+i*86400000),day=b.toISOString().slice(0,10),dow=b.getUTCDay();
  if(dow===0||isColombianHoliday(day))continue;
  const [ini,fin]=dow===6?['08','15']:['07','19'];
  const start=Date.parse(`${day}T${ini}:00:00-05:00`),end=Date.parse(`${day}T${fin}:00:00-05:00`);
  if(now>=end)continue;
  return now>=start?null:new Date(start).toISOString();
 }
 return null;
}
export const promoCampaignText=(c:NotificationVisit,site:string,promo:string)=>`Hola ${c.cliente_nombre.split(' ')[0]} 💛 Soy de Ámbar Couture ${site}. ¿Ya encontraste tu vestido? Tenemos ${promo}. Toca un botón y te ayudamos.\n[Quiero mi cita · No recibir más]`;
export function promoCampaignPayload(c:NotificationVisit,site:string,promo:string,lang='es_CO'){
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name:PROMO_CAMPAIGN_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:[c.cliente_nombre.split(' ')[0]||'hola',site,promo].map(text=>({type:'text',text}))},
  ...['pr_vcita','pr_vbaja'].map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
}
export const REMINDER_CONFIRM_V2_TEMPLATE='ambar_recordatorio_confirmar_v2';
/** Reminders with the store's phone (see docs/plantillas-whatsapp.md); while Meta has not approved them, the previous ones go out. */
export const REMINDER_CONFIRM_V3_TEMPLATE='ambar_recordatorio_confirmar_v3',TODAY_REMINDER_V2_TEMPLATE='ambar_recordatorio_hoy_v2';
/** Post-visit in one step (see docs/plantillas-whatsapp.md): «¿Cómo te fue?» [Fui y alquilé · Aún no decido · No pude ir].
 *  While Meta has not approved it, the previous «Asistí / No asistí» template goes out. */
export const POST_VISIT_V2_TEMPLATE='ambar_post_cita_v2';
export const POST_VISIT_ACTIONS=['pc_alquile','pc_no_decido','pc_no_asisti'] as const;
/** Google review request (see docs/plantillas-whatsapp.md): «Dejar reseña» (link to the store's review form) and «Ahora no». */
export const REVIEW_TEMPLATE='ambar_resena';
export const VISIT_SURVEY_TEMPLATE='ambar_satisfaccion_visita';
/** Reschedule with the 2 nearest free times as buttons (ids rg_<fecha>_<HH:MM>) and «Otro día»; without free times, the button to the schedule page. */
export function rescheduleChoices(c:NotificationVisit,slots:{fecha:string;hora:string}[],link:string){
 const to=whatsappPhone(c.telefono),name=c.cliente_nombre.split(' ')[0];
 const etiqueta=(s:{fecha:string;hora:string})=>{const d=new Date(`${s.fecha}T12:00:00Z`),dia=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][d.getUTCDay()],[h,m]=s.hora.split(':').map(Number);
  return `${dia} ${d.getUTCDate()} · ${((h+11)%12)+1}:${String(m).padStart(2,'0')} ${h<12?'a.m.':'p.m.'}`.slice(0,20);};
 if(!slots.length){const texto=`${name}, elige la nueva fecha y hora de tu cita aquí:`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'cta_url',body:{text:texto},action:{name:'cta_url',parameters:{display_text:'📅 Ver horarios',url:link}}}}};}
 const texto=`${name}, estos son los horarios libres más cercanos para tu cita. ¿Cuál te sirve?`;
 return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[
  ...slots.slice(0,2).map(s=>({type:'reply',reply:{id:`rg_${s.fecha}_${s.hora}`,title:etiqueta(s)}})),{type:'reply',reply:{id:'rg_otro_dia',title:'📅 Otro día'}}]}}}};
}
/** Day-of reminder outside the 24 hours (template with «Ver ubicación» and «Cambiar hora»). */
export const TODAY_REMINDER_TEMPLATE='ambar_recordatorio_hoy';
export function todayReminderPayload(c:NotificationVisit,site:string,lang='es_CO',sites?:VisitSite[]){
 // With the store's phone when the store has one (template v2); else the original template.
 const tel=sites?visitSite(site,sites)?.telefono:'';
 if(sites&&!tel)return null;
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name:sites?TODAY_REMINDER_V2_TEMPLATE:TODAY_REMINDER_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:[c.cliente_nombre.split(' ')[0],c.modalidad==='virtual'?'(virtual)':site,visitTime(c.hora),...(sites?[String(tel)]:[])].map(text=>({type:'text',text}))},
  ...['r2_ubicacion','r2_cambiar'].map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
}
const REVIEW_TEXT='Tu opinión ayuda a otras quinceañeras a elegir. ¿Nos cuentas tu experiencia en Google?';
/** Place id of a store's Google review link (https://search.google.com/local/writereview?placeid=…), or null. */
export const reviewPlaceId=(url:string|null|undefined)=>{try{return url?new URL(url).searchParams.get('placeid'):null;}catch{return null;}};
export function reviewPayload(c:NotificationVisit,reviewUrl:string,open:boolean,lang='es_CO'){
 const to=whatsappPhone(c.telefono),name=c.cliente_nombre.split(' ')[0],texto=`Hola ${name} 💛 ${REVIEW_TEXT}`;
 if(open)return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'cta_url',body:{text:texto},action:{name:'cta_url',parameters:{display_text:'⭐ Dejar reseña',url:reviewUrl}}}}};
 const place=reviewPlaceId(reviewUrl);if(!place)return null;
 return {texto,payload:{messaging_product:'whatsapp',to,type:'template',template:{name:REVIEW_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:[{type:'text',text:name}]},
  {type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:place}]},
  {type:'button',sub_type:'quick_reply',index:'1',parameters:[{type:'payload',payload:'rs_no'}]}]}}};
}
export function postVisitPayload(c:NotificationVisit,site:string,lang='es_CO'){
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name:POST_VISIT_V2_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:[c.cliente_nombre.split(' ')[0],site].map(text=>({type:'text',text}))},
  ...POST_VISIT_ACTIONS.map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
}
/** 24-hour reminder with «Confirmo» / «Reagendar» buttons; while Meta has not approved it, the plain reminder goes out. */
export function reminderConfirmPayload(c:NotificationVisit,site:string,lang='es_CO',v2=false,sites?:VisitSite[]){
 // With `sites`: the v3 template, which adds the store's phone (three buttons like v2).
 const tel=sites?visitSite(site,sites)?.telefono:'';
 if(sites&&!tel)return null;
 const values=[c.cliente_nombre,site,visitDate(c.fecha),visitTime(c.hora),...(sites?[String(tel)]:[])];
 if(sites)v2=true;
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name:sites?REMINDER_CONFIRM_V3_TEMPLATE:v2?REMINDER_CONFIRM_V2_TEMPLATE:REMINDER_CONFIRM_TEMPLATE,language:{code:lang},components:[
  {type:'body',parameters:values.map(text=>({type:'text',text}))},
  ...(v2?['rc_confirmo','rc_reagendar','rc_no_puedo']:['rc_confirmo','rc_reagendar']).map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]}))]}};
}
/** While the customer wrote in the last 24 hours, reminders go as normal 304 messages (no template). Returns the text kept in the inbox too. */
export function openWindowPayload(type:string,c:NotificationVisit,siteName:string,link:string,sites?:VisitSite[]){
 const to=whatsappPhone(c.telefono),name=c.cliente_nombre.split(' ')[0],site=visitSite(siteName,sites),when=`${visitDate(c.fecha)} a las ${visitTime(c.hora)}`;
 const where=c.modalidad==='virtual'?'de forma virtual':`en ${siteName}${site?.direccion?` (${site.direccion})`:''}`;
 // The store's phone, so the customer can call with any question about her visit.
 const tel=site?.telefono?`\n\n📞 ¿Alguna duda? Llama a la sede ${siteName}: ${site.telefono}`:'';
 if(type==='recordatorio24'){const texto=`Hola ${name} 💛 Te recordamos tu primera cita ${where} el ${when}. ¿Nos confirmas que vienes?${tel}`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'rc_confirmo',title:'✅ Ahí estaré'}},{type:'reply',reply:{id:'rc_reagendar',title:'🔄 Cambiar hora'}},{type:'reply',reply:{id:'rc_no_puedo',title:'❌ No puedo'}}]}}}};}
 if(type==='post_cita'){const texto=`Hola ${name} 💛 ¿Cómo te fue en tu cita en Ámbar Couture ${siteName}?`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'pc_alquile',title:'💃 Fui y alquilé'}},{type:'reply',reply:{id:'pc_no_decido',title:'🤔 Aún no decido'}},{type:'reply',reply:{id:'pc_no_asisti',title:'📅 No pude ir'}}]}}}};}
 if(type==='satisfaccion'||type==='encuesta_visita'){const texto=`${name}, ¿cómo te sentiste con la atención en Ámbar?`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'sat_excelente',title:'😍 Excelente'}},{type:'reply',reply:{id:'sat_bien',title:'🙂 Bien'}},{type:'reply',reply:{id:'sat_mejorar',title:'😕 Puede mejorar'}}]}}}};}
 if(type==='satisfaccion_falla'){const texto='Gracias por decírnoslo. ¿Qué podemos mejorar?';
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'list',body:{text:texto},action:{button:'Elegir',sections:[{title:'Qué mejorar',rows:[['fa_atencion','Atención'],['fa_espera','Tiempo de espera'],['fa_vestidos','Vestidos'],['fa_precio','Precio'],['fa_instalaciones','Instalaciones'],['fa_otro','Otro']].map(([id,title])=>({id,title}))}]}}}};}
 if(type==='satisfaccion_gracias'){const texto=`Gracias por contarnos, ${name}. La administración de Ámbar te contactará para escucharte 💛`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'text',text:{preview_url:false,body:texto}}};}
 if(type==='confirmar_cancelacion'){const texto=`${name}, ¿cancelamos tu cita del ${when}? Así liberamos el espacio para otra clienta.`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'cc_si',title:'Sí, cancelar'}},{type:'reply',reply:{id:'cc_no',title:'No, la mantengo'}}]}}}};}
 if(type==='cita_cancelada_wa'){const texto=`Listo ${name}, cancelamos tu cita. Cuando quieras volver a agendar, aquí te esperamos 💛`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'cta_url',body:{text:texto},action:{name:'cta_url',parameters:{display_text:'📅 Agendar otra cita',url:`${link.split('/agendar-primera-cita')[0]}/agendar-primera-cita?o=wa_cancelada`}}}}};}
 if(type==='cita_mantenida_wa'){const texto=`¡Perfecto, ${name}! Mantenemos tu cita ${where} el ${when}. Te esperamos 💛${tel}`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'text',text:{preview_url:false,body:texto}}};}
 if(type==='recordatorio2'){const texto=`Hola ${name}, ¡hoy es tu cita! Te esperamos ${where} a las ${visitTime(c.hora)}.${c.modalidad!=='virtual'&&site?.parqueadero?` ${site.parqueadero}`:''}${tel}`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[...(c.modalidad!=='virtual'?[{type:'reply',reply:{id:'r2_ubicacion',title:'📍 Ver ubicación'}}]:[]),{type:'reply',reply:{id:'r2_cambiar',title:'🔄 Cambiar hora'}}]}}}};}
 if(type==='confirmacion'){const texto=`Hola ${name} 💛 Tu primera cita ${where} quedó agendada para el ${when}. ¿Nos confirmas?${tel}`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'cf_confirmo',title:'✅ Confirmo'}},{type:'reply',reply:{id:'cf_cambiar',title:'🔄 Cambiar hora'}}]}}}};}
 if(type==='ubicacion'){const texto=`📍 Ámbar Couture ${siteName}${site?.direccion?`: ${site.direccion}`:''}.${site?.parqueadero?` ${site.parqueadero}`:''}${site?.telefono?` 📞 ${site.telefono}`:''}`;
  return {texto,payload:site?.mapa?{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'cta_url',body:{text:texto},action:{name:'cta_url',parameters:{display_text:'🗺️ Cómo llegar',url:site.mapa}}}}:{messaging_product:'whatsapp',to,type:'text',text:{preview_url:false,body:texto}}};}
 if(type==='reagendar_otro_dia'){const texto=`¡Claro, ${name}! ¿Qué día y a qué hora te queda mejor? Escríbeme y te ayudo a encontrar un espacio 💛`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'text',text:{preview_url:false,body:texto}}};}
 if(type==='reagendar_ocupado'){const texto=`Ese horario se acaba de ocupar 😕 Elige otro aquí o escríbeme qué día te queda bien:`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'cta_url',body:{text:texto},action:{name:'cta_url',parameters:{display_text:'📅 Ver horarios',url:link}}}}};}
 if(type==='recuperar'){const texto=`Hola ${name}, no pudimos verte en tu cita del ${visitDate(c.fecha)} en Ámbar Couture. ¿Quieres reprogramarla?`;
  return {texto,payload:{messaging_product:'whatsapp',to,type:'interactive',interactive:{type:'button',body:{text:texto},action:{buttons:[{type:'reply',reply:{id:'rp_reagendar',title:'📅 Elegir nueva fecha'}},{type:'reply',reply:{id:'rp_asesora',title:'💬 Hablar con asesora'}}]}}}};}
 return null;
}
/** Readable copy of an automatic message for the 304 chat in the ERP (templates are shown by what they say, not their full text). */
export function inboxCopy(type:string,c:NotificationVisit,site:string,payload:Record<string,any>):string{ // eslint-disable-line @typescript-eslint/no-explicit-any
 if(payload.type==='text')return String(payload.text?.body||'');
 if(payload.type==='interactive'){const i=payload.interactive||{};const opts=(i.action?.buttons||[]).map((b:{reply?:{title?:string}})=>b.reply?.title).concat((i.action?.sections||[]).flatMap((s:{rows?:{title?:string}[]})=>(s.rows||[]).map(r=>r.title))).filter(Boolean);
  return `${String(i.body?.text||'')}${opts.length?`\n[${opts.join(' · ')}]`:''}`;}
 const when=`${visitDate(c.fecha)} a las ${visitTime(c.hora)}`,name=String(payload.template?.name||'');
 const label:Record<string,string>={confirmacion:`✅ Confirmación de su primera cita: ${when} · ${c.modalidad==='virtual'?'virtual':site}`,recordatorio24:`⏰ Recordatorio: su cita es mañana, ${when} · ${site}`,recordatorio2:`⏰ Recordatorio: su cita es hoy, ${when} · ${site}`,
  post_cita:'¿Asististe a tu cita?\n[Asistí · No asistí]',encuesta_visita:`¿Cómo te sentiste con la atención en Ámbar ${site}?\n[Excelente · Bien · Puede mejorar]`,recuperar:name===RECOVERY_V2_TEMPLATE?`No pudimos verte en tu cita del ${visitDate(c.fecha)}. ¿Quieres reprogramarla?\n[Elegir nueva fecha · Hablar con una asesora]`:'💛 Te esperábamos en tu cita: elige una nueva fecha (enlace para reprogramar).'};
 return `${name===POST_VISIT_V2_TEMPLATE?'¿Cómo te fue en tu cita en Ámbar?\n[Fui y alquilé · Aún no decido · No pude ir]':label[type]||'Mensaje automático'}${name===REMINDER_CONFIRM_V2_TEMPLATE||name===REMINDER_CONFIRM_V3_TEMPLATE?'\n[✅ Ahí estaré · 🔄 Cambiar hora · ❌ No puedo]':name===REMINDER_CONFIRM_TEMPLATE?'\n[Confirmo · Reagendar]':''}\n(plantilla ${name})`;
}
/** Meta's delivery error codes, in words the team can act on. */
export function metaErrorText(code:unknown,title:unknown){
 const known:Record<number,string>={131049:'Meta limitó el mensaje para no saturar a la clienta (suele pasar con plantillas de Marketing o clientas que reciben muchos mensajes de empresas).',131026:'El número no tiene WhatsApp, no aceptó los términos nuevos o su app está desactualizada.',131047:'Pasaron más de 24 horas desde el último mensaje de la clienta: solo se puede escribir con plantilla.',131050:'La clienta pidió no recibir mensajes de marketing de Ámbar.',131042:'Problema con el método de pago de la cuenta de WhatsApp en Meta.',131048:'Meta limitó los envíos de este número por calidad (bloqueos o reportes).',131056:'Demasiados mensajes seguidos a esta misma clienta.',130472:'Meta no entregó el mensaje por un experimento propio de Meta.',131021:'El número de destino es el mismo que envía.'};
 const n=Number(code);return Number.isFinite(n)&&known[n]?`${known[n]} (código ${n})`:`${String(title||'Error de Meta').slice(0,150)}${Number.isFinite(n)?` (código ${n})`:''}`;
}
/** Detailed confirmation templates (address, map, phone, WhatsApp and reschedule page). Created in WhatsApp Manager; see docs/plantillas-whatsapp.md. */
export const CONFIRMATION_TEMPLATES={presencial:'ambar_cita_confirmada_sede',virtual:'ambar_cita_confirmada_virtual'};
/** Detailed confirmation for one visit, or null when the store has no contact details (the short template is used then). */
export function confirmationPayload(c:NotificationVisit,siteName:string,lang='es',sites?:VisitSite[],v2=false){
 const site=visitSite(siteName,sites);
 if(!site)return null;
 const values=c.modalidad==='virtual'
  ?[c.cliente_nombre,visitDate(c.fecha),visitTime(c.hora),site.nombre,site.telefono,`https://wa.me/${site.whatsapp}`]
  :[c.cliente_nombre,site.nombre,visitDate(c.fecha),visitTime(c.hora),site.parqueadero?`${site.direccion} · ${site.parqueadero}`:site.direccion,site.mapa,site.nombre,site.telefono,`https://wa.me/${site.whatsapp}`];
 // Virtual visits are a WhatsApp video call from the advisor (no link): its detailed confirmation is _v3.
 const name=(c.modalidad==='virtual'?CONFIRMATION_TEMPLATES.virtual:CONFIRMATION_TEMPLATES.presencial)+(v2?(c.modalidad==='virtual'?'_v3':'_v2'):'');
 return {messaging_product:'whatsapp',to:whatsappPhone(c.telefono),type:'template',template:{name,language:{code:lang},components:[{type:'body',parameters:values.map(text=>({type:'text',text}))},
  ...(v2?['cf_confirmo','cf_cambiar'].map((payload,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload}]})):[])]}};
}
/** Meta template errors (missing, paused, not approved, wrong parameters): try the next payload instead of failing. */
export const isTemplateError=(code:unknown)=>typeof code==='number'&&code>=132000&&code<133000;
type EventDb={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{error:unknown}>};
/** Applies Meta delivery statuses and button/list replies. Returns false when the caller should ask Meta to retry. */
/** phoneNumberIds: the numbers whose events are accepted (current and previous); empty or null accepts any. */
export async function applyWhatsappEvents(db:EventDb,data:{entry?:{changes?:{value?:Record<string,any>}[]}[]},phoneNumberIds?:string|string[]|null){ // eslint-disable-line @typescript-eslint/no-explicit-any
 const accepted=(Array.isArray(phoneNumberIds)?phoneNumberIds:[phoneNumberIds]).filter(Boolean) as string[];
 for(const entry of data.entry||[])for(const change of entry.changes||[]){const v=change.value;if(!v||(accepted.length&&!accepted.includes(String(v.metadata?.phone_number_id||''))))continue;
  for(const status of v.statuses||[]){if(!['sent','delivered','read','failed'].includes(status.status)||!/^\d+$/.test(String(status.timestamp)))continue;const date=new Date(Number(status.timestamp)*1000);if(!Number.isFinite(date.getTime()))continue;const failure=status.status==='failed'?status.errors?.[0]:null;const {error}=await db.rpc('estado_whatsapp_primera_cita',{p_provider_id:status.id,p_telefono:status.recipient_id,p_estado:status.status,p_fecha:date.toISOString(),...(failure?{p_error_codigo:Number.isFinite(Number(failure.code))?Number(failure.code):null,p_error_detalle:metaErrorText(failure.code,failure.error_data?.details||failure.title||failure.message)}:{})});if(error)return false;}
  for(const message of v.messages||[]){const action=message.button?.payload||message.interactive?.button_reply?.id||message.interactive?.list_reply?.id;if(!action||!message.context?.id)continue;const {error}=await db.rpc('respuesta_whatsapp_primera_cita',{p_message_id:message.id,p_context_id:message.context.id,p_telefono:message.from,p_accion:action});if(error)return false;}
 }
 return true;
}

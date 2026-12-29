import {createClient} from '@supabase/supabase-js';
import {publicServerClient,publicReply} from '@/lib/public-db';
import {CONFIRMATION_TEMPLATES} from '@/lib/first-visit-messaging';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
export const dynamic='force-dynamic';

/** Templates the ERP sends; the first three are required, the detailed confirmations fall back to the short one. */
// ambar_recordatorio_cita is only the fallback of the reminders (ambar_recordatorio_confirmar_v3/v2 go first): a missing one is a warning, not a blocker.
const REQUIRED=['ambar_confirmacion_cita','ambar_post_cita_asistencia'];
const OPTIONAL=['ambar_recordatorio_cita',CONFIRMATION_TEMPLATES.presencial,CONFIRMATION_TEMPLATES.virtual];
/** Follow-up and allies templates (docs/plantillas-whatsapp.md) that the ERP can submit to Meta itself. */
type Boton=string|{texto:string;url:string;ejemplo:string};
const CONF_SEDE='Hola, {{1}} 👋\n\nTu cita *presencial en Ámbar Couture {{2}}* está agendada. ✨\n\n📅 *Fecha:* {{3}}\n🕒 *Hora:* {{4}}\n\n📍 *Dirección:* {{5}}\n\n🗺️ *Cómo llegar en Google Maps:*\n{{6}}\n\n📲 *¿Tienes alguna pregunta?*\nContacta a nuestra sede {{7}}: *{{8}}*\n\n*Escribir por WhatsApp:*\n{{9}}\n\n¿Nos confirmas que vienes? 👗✨';
const CONF_VIRTUAL='Hola, {{1}} 👋\n\nTu cita *virtual con Ámbar Couture* está agendada. ✨\n\n📅 *Fecha:* {{2}}\n🕒 *Hora:* {{3}}\n\n💻 Te enviaremos el enlace de la videollamada antes de tu cita.\n\n📲 *¿Tienes alguna pregunta?*\nContacta a nuestra sede {{4}}: *{{5}}*\n\n*Escribir por WhatsApp:*\n{{6}}\n\n¿Nos confirmas que te conectas? 👗✨';
// Virtual visit by WhatsApp video call: the advisor calls the customer at the time of the visit (no link).
const CONF_VIRTUAL_WA='Hola, {{1}} 👋\n\nTu cita *virtual con Ámbar Couture* está agendada. ✨\n\n📅 *Fecha:* {{2}}\n🕒 *Hora:* {{3}}\n\n📱 A la hora de tu cita, la asesora te llama por *videollamada de WhatsApp* a este número.\n\n📲 *¿Tienes alguna pregunta?*\nContacta a nuestra sede {{4}}: *{{5}}*\n\n*Escribir por WhatsApp:*\n{{6}}\n\n¿Nos confirmas que estarás disponible? 👗✨';
const NUEVAS:{name:string;category:'MARKETING'|'UTILITY';text:string;ejemplo:string[];botones?:Boton[];idioma?:'confirmacion'}[]=[
 // The base templates «Probar conexión» checks (REQUIRED and the reminder fallback), so a new account can be set up from the ERP (same variables as whatsappPayload).
 {name:'ambar_confirmacion_cita',category:'UTILITY',idioma:'confirmacion',text:'Hola {{1}} 💛 Tu cita en Ámbar Couture {{2}} quedó agendada para el {{3}} a las {{4}}. ¡Te esperamos!',ejemplo:['Ana','Pereira','15/10/2026','15:00']},
 {name:'ambar_recordatorio_cita',category:'UTILITY',idioma:'confirmacion',text:'Hola {{1}} 💛 Te recordamos que en {{2}} horas es tu cita en Ámbar Couture {{3}}, el {{4}} a las {{5}}. Si necesitas cambiarla, entra aquí: {{6}}',ejemplo:['Ana','24','Pereira','15/10/2026','15:00','https://erp.ambarcouture.com/primera-cita']},
 {name:'ambar_post_cita_asistencia',category:'UTILITY',text:'Hola 💛 Gracias por agendar tu cita en Ámbar Couture. ¿Pudiste asistir?',ejemplo:[],botones:['Sí asistí','No pude ir']},
 {name:'ambar_post_evento',category:'UTILITY',text:'Hola {{1}} 💛 Esperamos que tu evento haya sido inolvidable. ¿Cómo te sentiste con el servicio de Ámbar Couture {{2}}? Tu opinión nos ayuda a mejorar.',ejemplo:['Ana','Pereira'],botones:['Excelente','Bien','Puede mejorar']},
 {name:'ambar_satisfaccion_visita',category:'UTILITY',text:'Hola {{1}} 💛 Gracias por visitar Ámbar Couture {{2}}. ¿Cómo te sentiste con la atención? Tu opinión nos ayuda a mejorar.',ejemplo:['Ana','Pereira'],botones:['Excelente','Bien','Puede mejorar']},
 {name:'ambar_cita_confirmada_virtual_v3',category:'UTILITY',idioma:'confirmacion',text:CONF_VIRTUAL_WA,ejemplo:['Andrés','15 de octubre de 2026','3:00 p. m.','Pereira','321 347 3757','https://wa.me/573213473757'],botones:['Confirmo','Cambiar hora']},
 {name:'ambar_cita_confirmada_sede_v2',category:'UTILITY',idioma:'confirmacion',text:CONF_SEDE,ejemplo:['Andrés','Pereira','15 de octubre de 2026','3:00 p. m.','Carrera 17 #9-70, local 101, barrio Pinares, Pereira, Risaralda.','https://maps.app.goo.gl/bfZE7XW9rxfcV8vt7','Pereira','321 347 3757','https://wa.me/573213473757'],botones:['Confirmo','Cambiar hora']},
 {name:'ambar_cita_confirmada_virtual_v2',category:'UTILITY',idioma:'confirmacion',text:CONF_VIRTUAL,ejemplo:['Andrés','15 de octubre de 2026','3:00 p. m.','Pereira','321 347 3757','https://wa.me/573213473757'],botones:['Confirmo','Cambiar hora']},
 {name:'ambar_recordatorio_hoy',category:'UTILITY',text:'Hola {{1}}, ¡hoy es tu cita en Ámbar Couture {{2}} a las {{3}}! Te esperamos 💛',ejemplo:['Ana','Pereira','3:00 p. m.'],botones:['Ver ubicación','Cambiar hora']},
 // Expert follow-up (signed by her advisor, by reason she did not rent): lib/whatsapp-inbox.ts sendExpertFollowup.
 {name:'ambar_seg_favorito',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. Me quedé pensando en el vestido {{4}} que te mediste: te quedaba hermoso. ¿Quieres que te lo separemos para tu fecha?',ejemplo:['Laura','Tania','Pereira','1001'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seg_precio',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. Sé que el presupuesto importa: puedes asegurar tu vestido con un abono y pagar el resto en cuotas antes de tu evento. ¿Te cuento cómo?',ejemplo:['Laura','Tania','Pereira'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seg_decide',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. ¿Ya pudiste mostrarle a tu {{4}} los vestidos que te mediste? Con gusto las esperamos para que los vean juntas en persona.',ejemplo:['Laura','Tania','Pereira','mamá'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seg_fecha',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. Faltan {{4}} semanas para tu evento: es buen momento para asegurar tu vestido, porque los ajustes toman su tiempo. ¿Agendamos tu segunda cita?',ejemplo:['Laura','Tania','Pereira','8'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seg_tiendas',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. ¿Cómo te fue viendo opciones? Si quieres comparar con calma, te agendamos para que te midas de nuevo tu favorito y resolvamos tus dudas.',ejemplo:['Laura','Tania','Pereira'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seg_nuevos',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. Llegaron vestidos nuevos que pueden gustarte. ¿Te mostramos opciones o agendamos para que te los midas?',ejemplo:['Laura','Tania','Pereira'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 // Proven follow-ups (23/12/2026): her dress still free on her date (real availability) and the closing "breakup" message on the last stage.
 {name:'ambar_seg_disponible',category:'MARKETING',text:'Hola {{1}} 💛 Soy {{2}}, tu asesora de Ámbar Couture {{3}}. Revisé la agenda: el vestido {{4}} que te mediste sigue libre para el {{5}}. Cuando otra clienta lo separa para esa fecha ya no podemos guardártelo. ¿Te lo separo?',ejemplo:['Laura','Tania','Pereira','1001','15 de febrero'],botones:['Separarlo','Ver más vestidos','No, gracias']},
 {name:'ambar_seg_elige',category:'MARKETING',text:'Hola {{1}} 💛 Gracias por venir hoy a Ámbar Couture {{2}}. Para que no se te olviden los vestidos que te mediste, toca el botón y marca tus favoritos: te avisamos si siguen libres para tu fecha.',ejemplo:['Laura','Pereira'],
  botones:[{texto:'Marcar mis favoritos',url:'https://erp.ambarcouture.com/elegir-favoritos?t={{1}}',ejemplo:'https://erp.ambarcouture.com/elegir-favoritos?t=ejemplo'},'Ahora no']},
 {name:'ambar_seg_cierre',category:'MARKETING',text:'Hola {{1}} 💛 Te escribimos de Ámbar Couture {{2}}. No queremos llenarte de mensajes 🙏 ¿Ya resolviste tu vestido o todavía te ayudamos a encontrarlo?',ejemplo:['Laura','Pereira'],botones:['Sí, ayúdame','Ya lo resolví']},
 {name:'ambar_seguimiento_botones',category:'MARKETING',text:'Hola {{1}} 💛 Soy de Ámbar Couture {{2}}. ¿Ya encontraste tu vestido? Tenemos modelos nuevos y te ayudamos a elegir el ideal para tu evento.',ejemplo:['Luisa','Barranquilla'],botones:['Agendar cita','Ver vestidos','No me interesa']},
 {name:'ambar_seguimiento_promo_botones',category:'MARKETING',text:'Hola {{1}} 💛 Soy de Ámbar Couture {{2}}. ¿Ya encontraste tu vestido? Tenemos {{3}}. Toca un botón y te ayudamos.',ejemplo:['Luisa','Barranquilla','20% de descuento pagando de contado en tienda hasta el 30 de noviembre'],botones:['Quiero mi cita','No recibir más']},
 {name:'ambar_resena',category:'MARKETING',text:'Hola {{1}} 💛 Tu opinión ayuda a otras quinceañeras a elegir. ¿Nos cuentas tu experiencia en Google?',ejemplo:['Ana'],
  botones:[{texto:'Dejar reseña',url:'https://search.google.com/local/writereview?placeid={{1}}',ejemplo:'https://search.google.com/local/writereview?placeid=ChIJqWHyXJiHOI4RybM_WTaNysU'},'Ahora no']},
 {name:'ambar_cita_reprogramar_v2',category:'UTILITY',text:'Hola {{1}}, no pudimos verte en tu cita del {{2}} en Ámbar Couture. ¿Quieres reprogramarla?',ejemplo:['Ana','15 de diciembre de 2026'],botones:['Elegir nueva fecha','Hablar con una asesora']},
 {name:'ambar_post_cita_v2',category:'UTILITY',text:'Hola {{1}} 💛 ¿Cómo te fue en tu cita en Ámbar Couture {{2}}?\n\nTu respuesta nos ayuda a acompañarte en la elección de tu vestido.',ejemplo:['Ana','Pereira'],botones:['Fui y alquilé','Aún no decido','No pude ir']},
 {name:'ambar_recordatorio_confirmar_v2',category:'UTILITY',text:'Hola {{1}} 💛 Te recordamos tu primera cita en Ámbar Couture {{2}} el {{3}} a las {{4}}.\n\n¿Nos confirmas que vienes?',ejemplo:['Ana María','Pereira','15 de octubre de 2026','3:00 p. m.'],botones:['Ahí estaré','Cambiar hora','No puedo']},
 // Same reminders with the store's phone, so the customer can call with any question (the previous versions stay as fallback).
 {name:'ambar_recordatorio_confirmar_v3',category:'UTILITY',text:'Hola {{1}} 💛 Te recordamos tu primera cita en Ámbar Couture {{2}} el {{3}} a las {{4}}.\n\nSi tienes alguna duda, llama a la sede: {{5}}\n\n¿Nos confirmas que vienes?',ejemplo:['Ana María','Pereira','15 de octubre de 2026','3:00 p. m.','3001234567'],botones:['Ahí estaré','Cambiar hora','No puedo']},
 {name:'ambar_recordatorio_hoy_v2',category:'UTILITY',text:'Hola {{1}}, ¡hoy es tu cita en Ámbar Couture {{2}} a las {{3}}! Te esperamos 💛\n\n¿Alguna duda? Llama a la sede al {{4}} y con gusto te ayudamos.',ejemplo:['Ana','Pereira','3:00 p. m.','3001234567'],botones:['Ver ubicación','Cambiar hora']},
 {name:'ambar_seguimiento_promo',category:'MARKETING',text:'Hola {{1}} 💛 Soy de Ámbar Couture {{2}}. ¿Ya encontraste tu vestido? Tenemos {{3}}. Responde este mensaje y te mostramos opciones o separamos tu cita.',ejemplo:['Luisa','Barranquilla','20% de descuento pagando de contado en tienda hasta el 30 de noviembre']},
 {name:'ambar_seguimiento_v2',category:'MARKETING',text:'Hola {{1}} 💛 Soy de Ámbar Couture {{2}}. ¿Ya encontraste tu vestido? Tenemos modelos nuevos y te ayudamos a elegir el ideal para tu evento. Responde este mensaje y te mostramos opciones o te agendamos una cita.',ejemplo:['Luisa','Barranquilla']},
 {name:'ambar_aliado_recordatorio',category:'MARKETING',text:'Hola {{1}} 💛 Te escribimos de Ámbar Couture. ¿Pudiste revisar el programa de aliados? Incluye en tus paquetes nuestros vestidos de XV y gala con descuentos especiales para aliados y más de 600 vestidos en 4 sedes. Responde este mensaje y te ayudamos a completar tu vinculación.',ejemplo:['Carolina']},
 // v3 (owner's order 24/12/2026): Meta rejected v2 as Marketing (INCORRECT_CATEGORY); a plain approval notice is Utility.
 {name:'ambar_aliado_bienvenida_v3',category:'UTILITY',text:'Hola {{1}}, tu registro como aliado de Ámbar Couture fue aprobado. Tu código de aliado es {{2}} y te enviamos al correo los enlaces para registrar clientas y consultar la disponibilidad de vestidos.',ejemplo:['Carolina','ALI-FOT-0003']},
 {name:'ambar_aliado_bienvenida_v2',category:'MARKETING',text:'Hola {{1}} 💛 Ya eres aliado de Ámbar Couture. Tu código de aliado es {{2}}. Te enviamos al correo tus enlaces para registrar a tus clientas y consultar disponibilidad de vestidos. Responde este mensaje y te explicamos cómo registrar tu primera clienta.',ejemplo:['Carolina','ALI-FOT-0003']},
 {name:'ambar_ahorro_pago_recibido',category:'UTILITY',text:'Hola {{1}} 💛 Recibimos tu cuota de {{2}} del Plan Ahorro XV. Total ahorrado: {{3}}. Con tu extra, tienes {{4}} para escoger tu vestido y servicios desde el {{5}}. ¡Sigue así! 💛',ejemplo:['Luisa','$150.000','$600.000','$660.000','15 de marzo de 2027']},
 {name:'ambar_ahorro_recordatorio',category:'UTILITY',text:'Hola {{1}} 💛 Te recordamos la cuota de tu Plan Ahorro XV por {{2}}, que vence el {{3}}. Hasta hoy llevas {{4}} ahorrados. Si ya pagaste, puedes ignorar este mensaje.',ejemplo:['Luisa','$150.000','5 de diciembre','$600.000']},
 {name:'ambar_ahorro_pendiente',category:'UTILITY',text:'Hola {{1}}, no hemos recibido la cuota de {{2}} de tu Plan Ahorro XV que vencía el {{3}}. Recuerda que si se dejan de pagar 2 cuotas seguidas el plan termina. Responde este mensaje si necesitas ayuda.',ejemplo:['Luisa','$150.000','5 de diciembre']},
 {name:'ambar_ahorro_listo',category:'UTILITY',text:'Hola {{1}} 🎉 Ya puedes usar tu Plan Ahorro XV en Ámbar Couture {{2}}: tienes {{3}} para escoger tu vestido y servicios. Responde este mensaje para agendar tu cita de selección.',ejemplo:['Luisa','Villavicencio','$1.320.000']},
 // Cash controls: receipt to the customer for each payment, deposit and deposit return (app/api/contratos/recibos).
 {name:'ambar_cita_contrato_recordatorio',category:'UTILITY',text:'Hola {{1}} 💛 Te recordamos tu {{2}} en Ámbar Couture {{3}} mañana, {{4}}. Es muy importante que asistas con la quinceañera para revisar el ajuste del vestido. Si necesitas cambiarla, responde este mensaje.',ejemplo:['Luisa','prueba final','Pereira','7 de enero a las 10:00']},
 {name:'ambar_medidas_aceptar',category:'UTILITY',text:'Hola {{1}} 💛 Estas son tus medidas para el ajuste del vestido del contrato {{2}} en Ámbar Couture {{3}}. Revísalas y acéptalas o pide la corrección aquí: {{4}}\n\nEl ajuste se hace solo con medidas aceptadas.',ejemplo:['Luisa','PERE-2026-0018','Pereira','https://erp.ambarcouture.com/medidas/ejemplo']},
 {name:'ambar_prueba_no_asistio',category:'UTILITY',text:'Hola {{1}} 💛 No asististe a tu prueba final del {{2}} en Ámbar Couture {{3}}. Responde este mensaje para reagendarla antes de la entrega. Si no la haces, el vestido se entrega con el ajuste según las medidas que aceptaste y, como dice tu contrato, asumes el riesgo de cualquier diferencia.',ejemplo:['Luisa','5 de enero','Pereira']},
 {name:'ambar_medidas_no_asistio',category:'UTILITY',text:'Hola {{1}} 💛 No asististe a tu cita de medidas del {{2}} en Ámbar Couture {{3}}. Sin tus medidas no podemos ajustar el vestido. Responde este mensaje para reagendarla lo antes posible.',ejemplo:['Luisa','5 de enero','Pereira']},
 {name:'ambar_firma_contrato',category:'UTILITY',text:'Hola {{1}} 💛 Tu contrato {{2}} con Ámbar Couture {{3}} está pendiente de firma. Fírmalo aquí para dejar confirmados tu vestido y tus fechas: {{4}}\n\nSi algo no está bien, responde este mensaje antes de firmar.',ejemplo:['Luisa','PERE-2026-0018','Pereira','https://erp.ambarcouture.com/firma/ejemplo']},
 {name:'ambar_recibo_pago',category:'UTILITY',text:'Hola {{1}} 💛 Ámbar Couture {{2}} registró tu pago de {{3}} en {{4}} para el contrato {{5}}. Saldo pendiente: {{6}}. Si no reconoces este pago o el valor no es correcto, responde este mensaje.',ejemplo:['Luisa','Pereira','$400.000','efectivo','PERE-2026-0018','$1.200.000']},
 {name:'ambar_deposito_recibido',category:'UTILITY',text:'Hola {{1}} 💛 Ámbar Couture {{2}} registró tu depósito en garantía de {{3}} en {{4}} para el contrato {{5}}. Se devuelve al terminar el alquiler según tu contrato. Si no reconoces este valor, responde este mensaje.',ejemplo:['Luisa','Pereira','$300.000','efectivo','PERE-2026-0018']},
 {name:'ambar_deposito_devuelto',category:'UTILITY',text:'Hola {{1}} 💛 Ámbar Couture {{2}} registró la devolución de tu depósito por {{3}} en {{4}} del contrato {{5}}. Si no la recibiste o el valor no es correcto, responde este mensaje.',ejemplo:['Luisa','Pereira','$300.000','transferencia','PERE-2026-0018']},
];

/** Configuración › Integraciones › WhatsApp: «Probar conexión» checks token, number, account and approved templates. Admin only. */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return publicReply({error:'Inicia sesión.'},401);
 try{
  const userDb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
  // The ERP's own worker (Supabase, with the worker key) may only submit the templates («Crear plantillas en Meta»).
  const worker=authorizedVisitWorker(request);
  if(!worker){
   const {data:auth}=await userDb.auth.getUser(bearer.slice(7));
   const {data:admin}=auth.user?await userDb.rpc('es_admin'):{data:false};
   if(admin!==true)return publicReply({error:'Solo administración puede usar las integraciones.'},403);
  }
  const db=publicServerClient(),version=process.env.META_GRAPH_VERSION||'v21.0';
  const body=await request.json().catch(()=>({})) as Record<string,unknown>;
  if(worker&&body.accion!=='crear_plantillas')return publicReply({error:'Acción no permitida.'},403);
  // Coexistence (WhatsApp Business app number): Meta's Embedded Signup returns a code; exchange it, subscribe the app and save the number.
  if(body.accion==='registro'){
   const code=String(body.code||''),appId=String(body.app_id||''),secret=process.env.META_APP_SECRET||'';
   const waba=String(body.waba_id||'');let phoneId=String(body.phone_number_id||'');
   if(!code||!/^\d{5,30}$/.test(appId))return publicReply({error:'Falta el código de Meta o el ID de la app.'},400);
   if(!secret)return publicReply({error:'Falta META_APP_SECRET en Vercel.'},503);
   const ex=await fetch(`https://graph.facebook.com/${version}/oauth/access_token?${new URLSearchParams({client_id:appId,client_secret:secret,code})}`,{signal:AbortSignal.timeout(15000)});
   const exd=await ex.json().catch(()=>({})) as {access_token?:string;error?:{message?:string}};
   if(!ex.ok||!exd.access_token)return publicReply({error:`Meta no aceptó el código: ${String(exd.error?.message||'').slice(0,160)}. Revisa que el ID de la app corresponda a META_APP_SECRET.`},400);
   const tk=exd.access_token,call=async(path:string,init?:RequestInit)=>{const r=await fetch(`https://graph.facebook.com/${version}/${path}`,{...init,headers:{Authorization:`Bearer ${tk}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});return {ok:r.ok,d:await r.json().catch(()=>({})) as Record<string,unknown>};};
   if(!/^\d+$/.test(waba))return publicReply({error:'Meta no devolvió la cuenta de WhatsApp Business. Repite la conexión.'},400);
   if(!/^\d+$/.test(phoneId)){
    const list=await call(`${waba}/phone_numbers?fields=id,display_phone_number`);
    const nums=(list.d.data as {id:string;display_phone_number:string}[])||[];
    const pick=nums.find(n=>n.display_phone_number.replace(/\D/g,'').endsWith(String(body.numero||'').replace(/\D/g,'').slice(-10)))||(nums.length===1?nums[0]:null);
    if(!pick)return publicReply({error:'No se pudo identificar el número en la cuenta. Escribe el ID del número a mano.'},400);
    phoneId=pick.id;
   }
   const sub=await call(`${waba}/subscribed_apps`,{method:'POST'});
   if(!sub.ok)return publicReply({error:'No se pudo suscribir la app a la cuenta de WhatsApp Business.'},400);
   // Brings the phone's contacts and recent chats into the platform (only allowed right after onboarding).
   for(const sync_type of ['smb_app_state_sync','history'])await call(`${phoneId}/smb_app_data`,{method:'POST',body:JSON.stringify({messaging_product:'whatsapp',sync_type})}).catch(()=>null);
   const {data:prev}=await db.rpc('integracion_whatsapp_servidor');
   const pc=(prev?.config||{}) as Record<string,string>;
   const {error:se}=await userDb.rpc('guardar_integracion_whatsapp',{p_config:{numero_visible:String(body.numero||pc.numero_visible||''),phone_number_id:phoneId,waba_id:waba,idioma_plantillas:pc.idioma_plantillas||process.env.META_WA_TEMPLATE_LANG||'es_CO',idioma_confirmacion:pc.idioma_confirmacion||process.env.META_WA_CONFIRMATION_LANG||'es',coexistencia:'si'},p_secreto:tk});
   if(se)return publicReply({error:se.message},400);
   return publicReply({ok:true,phone_number_id:phoneId,waba_id:waba});
  }
  const {data:row}=await db.rpc('integracion_whatsapp_servidor');
  // Submits the follow-up and allies templates to Meta for review (existing ones are left as they are).
  if(body.accion==='crear_plantillas'){
   const cfg=(row?.config||{}) as Record<string,string>,tk=String(row?.secreto||process.env.META_WA_TOKEN||''),waba=String(cfg.waba_id||'1276534877505186'),lang=cfg.idioma_plantillas||process.env.META_WA_TEMPLATE_LANG||'es_CO';
   if(!tk)return publicReply({error:'No hay token de WhatsApp configurado.'},503);
   const call=async(path:string,init?:RequestInit)=>{const r=await fetch(`https://graph.facebook.com/${version}/${path}`,{...init,headers:{Authorization:`Bearer ${tk}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});return {ok:r.ok,d:await r.json().catch(()=>({})) as Record<string,unknown>};};
   const msg=(d:Record<string,unknown>)=>String((d.error as {error_user_msg?:string;message?:string})?.error_user_msg||(d.error as {message?:string})?.message||'').slice(0,200);
   const cur=await call(`${waba}/message_templates?fields=name,language,status,rejected_reason&limit=200`);
   if(!cur.ok)return publicReply({error:`No se pudieron leer las plantillas de la cuenta: ${msg(cur.d)}`},400);
   const langConf=cfg.idioma_confirmacion||process.env.META_WA_CONFIRMATION_LANG||'es';
   const have=new Map(((cur.d.data as {name:string;language:string;status:string;rejected_reason?:string}[])||[]).filter(t=>t.language===lang||t.language===langConf).map(t=>[t.name,t.status+(t.status==='REJECTED'&&t.rejected_reason&&t.rejected_reason!=='NONE'?`: motivo ${t.rejected_reason}`:'')]));
   const resultado:{plantilla:string;estado:string}[]=[];
   for(const t of NUEVAS){
    if(have.has(t.name)){resultado.push({plantilla:t.name,estado:`Ya existía (${have.get(t.name)})`});continue;}
    const r=await call(`${waba}/message_templates`,{method:'POST',body:JSON.stringify({name:t.name,language:t.idioma==='confirmacion'?langConf:lang,category:t.category,allow_category_change:true,components:[{type:'BODY',text:t.text,...(t.ejemplo.length?{example:{body_text:[t.ejemplo]}}:{})},...(t.botones?[{type:'BUTTONS',buttons:t.botones.map(b=>typeof b==='string'?{type:'QUICK_REPLY',text:b}:{type:'URL',text:b.texto,url:b.url,example:[b.ejemplo]})}]:[])]})});
    resultado.push({plantilla:t.name,estado:r.ok?`Enviada a revisión (${String(r.d.status||'PENDING')})`:`Error: ${msg(r.d)}`});
   }
   return publicReply({ok:true,resultado});
  }
  // Number change to another WhatsApp Business account: copies the ERP templates (same name, language, category and content) from one account to the other.
  if(body.accion==='copiar_plantillas'){
   const origen=String(body.origen||''),destino=String(body.destino||''),tk=String(row?.secreto||process.env.META_WA_TOKEN||'');
   if(!/^\d{5,30}$/.test(origen)||!/^\d{5,30}$/.test(destino)||origen===destino)return publicReply({error:'Escribe el ID de la cuenta de origen y el de la cuenta de destino (solo números, distintos).'},400);
   if(!tk)return publicReply({error:'No hay token de WhatsApp configurado.'},503);
   const call=async(path:string,init?:RequestInit)=>{const r=await fetch(`https://graph.facebook.com/${version}/${path}`,{...init,headers:{Authorization:`Bearer ${tk}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});return {ok:r.ok,d:await r.json().catch(()=>({})) as Record<string,unknown>};};
   const msg=(d:Record<string,unknown>)=>String((d.error as {error_user_msg?:string;message?:string})?.error_user_msg||(d.error as {message?:string})?.message||'').slice(0,200);
   const src=await call(`${origen}/message_templates?fields=name,language,category,components,status&limit=200`);
   if(!src.ok)return publicReply({error:`No se pudieron leer las plantillas de la cuenta de origen: ${msg(src.d)}`},400);
   const dst=await call(`${destino}/message_templates?fields=name,language,status&limit=200`);
   if(!dst.ok){
    // Diagnosis: which WhatsApp Business accounts the token was granted (Meta's debug_token, app credentials; the token itself is never returned).
    let cuentas='';
    const secret=process.env.META_APP_SECRET||'',appId=/^\d{5,30}$/.test(String(body.app_id||''))?String(body.app_id):'1368813161329466';
    if(secret){const dbg=await fetch(`https://graph.facebook.com/${version}/debug_token?${new URLSearchParams({input_token:tk,access_token:`${appId}|${secret}`})}`,{signal:AbortSignal.timeout(15000)}).then(r=>r.json()).catch(()=>null) as {data?:{app_id?:string;granular_scopes?:{scope:string;target_ids?:string[]}[]}}|null;
     const ids=[...new Set((dbg?.data?.granular_scopes||[]).filter(s=>s.scope.startsWith('whatsapp_business')).flatMap(s=>s.target_ids||[]))];
     if(dbg?.data)cuentas=` El token es de la app ${dbg.data.app_id||'—'} y tiene acceso a: ${ids.length?ids.join(', '):'ninguna cuenta específica'}.`;}
    return publicReply({error:`El token no tiene acceso a la cuenta de destino.${cuentas} Detalle de Meta: ${msg(dst.d)}`},400);
   }
   const have=new Set(((dst.d.data as {name:string;language:string}[])||[]).map(t=>`${t.name}|${t.language}`));
   const wanted=new Set([...REQUIRED,...OPTIONAL]);
   type Tpl={name:string;language:string;category:string;status:string;components:Record<string,unknown>[]};
   const list=((src.d.data as Tpl[])||[]).filter(t=>wanted.has(t.name)&&t.status==='APPROVED');
   const resultado:{plantilla:string;estado:string}[]=[];
   for(const t of list){
    const key=`${t.name} (${t.language})`;
    if(have.has(`${t.name}|${t.language}`)){resultado.push({plantilla:key,estado:'Ya existía'});continue;}
    const r=await call(`${destino}/message_templates`,{method:'POST',body:JSON.stringify({name:t.name,language:t.language,category:t.category,allow_category_change:true,components:t.components})});
    resultado.push({plantilla:key,estado:r.ok?`Enviada a revisión (${String(r.d.status||'PENDING')})`:`Error: ${msg(r.d)}`});
   }
   const faltan=[...wanted].filter(n=>!list.some(t=>t.name===n));
   return publicReply({ok:true,resultado,sin_origen:faltan});
  }
  const cfg=(row?.config||{}) as Record<string,string>,token=String(row?.secreto||'');
  if(!token||!cfg.phone_number_id||!cfg.waba_id)return publicReply({error:'Primero guarda el número, la cuenta y el token.'},400);
  const get=async(path:string)=>{const r=await fetch(`https://graph.facebook.com/${version}/${path}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)});const d=await r.json().catch(()=>({}));return {ok:r.ok,d:d as Record<string,unknown>};};
  const fail=async(error:string)=>{await db.from('integraciones').update({estado:'error',ultimo_error:error,probado_at:new Date().toISOString()}).eq('id','whatsapp');return publicReply({error},400);};
  // Reconnect a number that Meta reports as not registered (#133010): /register with the two-step PIN typed by administración (never stored).
  if(body.accion==='reconectar'){
   const pin=String(body.pin||'');if(!/^\d{6}$/.test(pin))return publicReply({error:'El PIN debe tener 6 números.'},400);
   const r=await fetch(`https://graph.facebook.com/${version}/${cfg.phone_number_id}/register`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',pin}),signal:AbortSignal.timeout(20000)});
   const d=await r.json().catch(()=>({})) as {error?:{message?:string;code?:number}};
   if(!r.ok)return publicReply({error:`Meta no reconectó el número${d.error?.code?` (#${d.error.code})`:''}: ${String(d.error?.message||'').slice(0,200)}`},400);
   await fetch(`https://graph.facebook.com/${version}/${cfg.waba_id}/subscribed_apps`,{method:'POST',headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)}).catch(()=>null);
   await db.from('integraciones').update({estado:'conectada',ultimo_error:null,probado_at:new Date().toISOString()}).eq('id','whatsapp');
   return publicReply({ok:true,detalle:'Número reconectado en Meta.'});
  }
  const phone=await get(`${cfg.phone_number_id}?fields=display_phone_number,verified_name,quality_rating,status,platform_type`);
  if(!phone.ok)return fail(`Meta no reconoce el número o el token: ${String((phone.d.error as {message?:string})?.message||'').slice(0,160)}`);
  const numbers=await get(`${cfg.waba_id}/phone_numbers?fields=id`);
  if(!numbers.ok)return fail('El token no tiene acceso a esa cuenta de WhatsApp Business.');
  if(!((numbers.d.data as {id:string}[])||[]).some(n=>n.id===cfg.phone_number_id))return fail('Ese número no pertenece a esa cuenta de WhatsApp Business.');
  // Delivery statuses and button replies reach the ERP only if the account is subscribed to the token's app (idempotent).
  const sub=await fetch(`https://graph.facebook.com/${version}/${cfg.waba_id}/subscribed_apps`,{method:'POST',headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)}).then(r=>r.ok).catch(()=>false);
  if(!sub)return fail('No se pudo suscribir la app a esa cuenta de WhatsApp Business (las respuestas no llegarían al ERP).');
  const templates=await get(`${cfg.waba_id}/message_templates?fields=name,status,language&limit=200`);
  if(!templates.ok)return fail('No se pudieron leer las plantillas de la cuenta.');
  const approved=new Set(((templates.d.data as {name:string;status:string}[])||[]).filter(t=>t.status==='APPROVED').map(t=>t.name));
  const missing=REQUIRED.filter(t=>!approved.has(t)),optional=OPTIONAL.filter(t=>!approved.has(t));
  if(missing.length)return fail(`Faltan plantillas aprobadas en esa cuenta: ${missing.join(', ')}.`);
  await db.from('integraciones').update({estado:'conectada',ultimo_error:optional.length?`Aviso: sin aprobar ${optional.join(', ')} (se usa la confirmación corta).`:null,probado_at:new Date().toISOString()}).eq('id','whatsapp');
  return publicReply({ok:true,detalle:`${String(phone.d.verified_name||'')} · ${String(phone.d.display_phone_number||'')} · calidad ${String(phone.d.quality_rating||'—')} · estado ${String(phone.d.status||'—')}${phone.d.platform_type&&phone.d.platform_type!=='CLOUD_API'?` (${String(phone.d.platform_type)})`:''}`,avisos:optional});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

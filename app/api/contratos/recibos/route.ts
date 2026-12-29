import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {authorizedVisitWorker} from '@/lib/first-visit-worker-config';
import {loadWhatsappSettings} from '@/lib/whatsapp-config';
import {sendOptionalTemplate,sendWhatsappText,WINDOW_MS} from '@/lib/whatsapp-inbox';
import {sendEmail,type EmailConnection} from '@/lib/email-providers';
import {sendSigningRequest,type FirmaPendiente} from '@/lib/contract-delivery';
export const dynamic='force-dynamic';
export const maxDuration=60;

type Recibo={id:string;tipo:'pago'|'deposito'|'devolucion';valor:number;medio:string|null;contrato:string;nombre:string|null;telefono:string|null;email:string|null;sede:string|null;saldo:number;deposito:number};
const cop=(n:number)=>`$${Math.round(Number(n||0)).toLocaleString('es-CO')}`;
const wa=(t:string)=>{const d=t.replace(/\D/g,'');return d.length===10?`57${d}`:d;};
const medioTxt=(m:string|null)=>/efectivo/i.test(m||'')?'efectivo':/transfer/i.test(m||'')?'transferencia':/tarjeta/i.test(m||'')?'tarjeta':'otro medio';

/** Receipt texts (templates in docs/plantillas-whatsapp.md, created with «Crear plantillas en Meta»). */
function mensaje(r:Recibo){
 const n=(r.nombre||'').trim().split(/\s+/)[0]||'hola',sede=(r.sede||'').trim()||'Colombia',m=medioTxt(r.medio);
 if(r.tipo==='pago'){const v=[n,sede,cop(r.valor),m,r.contrato,cop(r.saldo)];
  return {name:'ambar_recibo_pago',values:v,texto:`Hola ${v[0]} 💛 Ámbar Couture ${v[1]} registró tu pago de ${v[2]} en ${v[3]} para el contrato ${v[4]}. Saldo pendiente: ${v[5]}. Si no reconoces este pago o el valor no es correcto, responde este mensaje.`};}
 if(r.tipo==='deposito'){const v=[n,sede,cop(r.valor),m,r.contrato];
  return {name:'ambar_deposito_recibido',values:v,texto:`Hola ${v[0]} 💛 Ámbar Couture ${v[1]} registró tu depósito en garantía de ${v[2]} en ${v[3]} para el contrato ${v[4]}. Se devuelve al terminar el alquiler según tu contrato. Si no reconoces este valor, responde este mensaje.`};}
 const v=[n,sede,cop(r.valor),m,r.contrato];
 return {name:'ambar_deposito_devuelto',values:v,texto:`Hola ${v[0]} 💛 Ámbar Couture ${v[1]} registró la devolución de tu depósito por ${v[2]} en ${v[3]} del contrato ${v[4]}. Si no la recibiste o el valor no es correcto, responde este mensaje.`};
}

type Db=SupabaseClient;type Wa=Awaited<ReturnType<typeof loadWhatsappSettings>>;
/** Free text inside the 24-hour window, else the approved template; logged in the chat. Returns false while Meta has not approved the template. */
async function enviarWa(db:Db,settings:Wa,telefono:string,texto:string,plantilla:string,valores:string[]){
 const tel=telefono.replace(/\D/g,'').slice(-10);if(!/^3\d{9}$/.test(tel))return false;
 const {data:conv}=await db.from('whatsapp_conversaciones').select('id,telefono,ultimo_entrante_at').like('telefono',`%${tel}`).eq('canal','whatsapp').order('ultimo_at',{ascending:false}).limit(1).maybeSingle();
 const abierta=conv?.ultimo_entrante_at&&Date.now()-Date.parse(String(conv.ultimo_entrante_at))<WINDOW_MS;
 const waId=abierta?await sendWhatsappText(settings,String(conv!.telefono),texto):await sendOptionalTemplate(settings,wa(tel),plantilla,valores);
 if(!waId)return false;
 if(conv){const at=new Date().toISOString();
  await db.from('whatsapp_mensajes').insert({conversacion_id:conv.id,wa_id:waId,direccion:'saliente',origen:'erp',tipo:abierta?'automatico':'template',texto,estado:'sent',created_at:at});
  await db.from('whatsapp_conversaciones').update({ultimo_mensaje:texto.slice(0,200),ultimo_at:at}).eq('id',conv.id);}
 return true;
}
const diaCorto=(d:string)=>new Date(`${d.slice(0,10)}T12:00:00`).toLocaleDateString('es-CO',{day:'numeric',month:'long'});
/** Cláusula SÉPTIMA: the measurement sheet link when she left without signing (15 minutes), and the same-day notice when she missed
 *  the measurement appointment or the final fitting (marked «No Asistió» on the dashboard). Each one goes once. */
async function avisosMedidas(db:Db,settings:Wa,origin:string,errores:string[]){
 let n=0;const hoy=new Date(Date.now()-5*3600e3).toISOString().slice(0,10);
 const {data:fichas}=await db.from('contrato_ficha_medidas').select('contrato_id,token,contratos(numero_contrato,cliente_nombre,cliente_whatsapp,whatsapp,sedes(nombre))').eq('estado','Por aceptar').is('whatsapp_at',null).lt('updated_at',new Date(Date.now()-15*60e3).toISOString()).limit(20);
 for(const f of (fichas||[]) as unknown as {contrato_id:string;token:string;contratos:{numero_contrato:string;cliente_nombre:string|null;cliente_whatsapp:string|null;whatsapp:string|null;sedes:{nombre:string}|null}}[]){
  try{const k=f.contratos,nombre=String(k.cliente_nombre||'').trim().split(/\s+/)[0]||'hola',sede=k.sedes?.nombre||'Colombia',link=`${origin.replace(/\/$/,'')}/medidas/${f.token}`;
   const texto=`Hola ${nombre} 💛 Estas son tus medidas para el ajuste del vestido del contrato ${k.numero_contrato} en Ámbar Couture ${sede}. Revísalas y acéptalas o pide la corrección aquí: ${link}\n\nEl ajuste se hace solo con medidas aceptadas.`;
   if(await enviarWa(db,settings,String(k.cliente_whatsapp||k.whatsapp||''),texto,'ambar_medidas_aceptar',[nombre,k.numero_contrato,sede,link])){n++;
    await db.from('contrato_ficha_medidas').update({whatsapp_at:new Date().toISOString()}).eq('contrato_id',f.contrato_id).eq('estado','Por aceptar');
    await db.from('bitacora_contratos').insert({contrato_id:f.contrato_id,accion:'Medidas enviadas por WhatsApp',detalle:'Enlace para aceptar, corregir o rechazar las medidas.'});}
  }catch(x){errores.push(x instanceof Error?x.message.slice(0,300):'Error');}
 }
 for(const [campo,fecha,cita,plantilla] of [['estado_prueba_final','fecha_prueba_final','prueba final','ambar_prueba_no_asistio'],['estado_medidas','fecha_cita_medidas','cita de medidas','ambar_medidas_no_asistio']] as const){
  const {data:ks}=await db.from('contratos').select(`id,numero_contrato,cliente_nombre,cliente_whatsapp,whatsapp,${fecha},fecha_evento,sedes(nombre)`).eq(campo,'No Asistió').gte('fecha_evento',hoy).gte(fecha,new Date(Date.now()-7*864e5).toISOString().slice(0,10)).limit(30);
  for(const k of (ks||[]) as unknown as Record<string,unknown>[]){
   try{const accion=`Aviso de inasistencia (${cita})`;
    const {count}=await db.from('bitacora_contratos').select('id',{count:'exact',head:true}).eq('contrato_id',k.id as string).eq('accion',accion);if(count)continue;
    const nombre=String(k.cliente_nombre||'').trim().split(/\s+/)[0]||'hola',sede=(k.sedes as {nombre:string}|null)?.nombre||'Colombia',dia=diaCorto(String(k[fecha]));
    const texto=plantilla==='ambar_prueba_no_asistio'
     ?`Hola ${nombre} 💛 No asististe a tu prueba final del ${dia} en Ámbar Couture ${sede}. Responde este mensaje para reagendarla antes de la entrega. Si no la haces, el vestido se entrega con el ajuste según las medidas que aceptaste y, como dice tu contrato, asumes el riesgo de cualquier diferencia.`
     :`Hola ${nombre} 💛 No asististe a tu cita de medidas del ${dia} en Ámbar Couture ${sede}. Sin tus medidas no podemos ajustar el vestido. Responde este mensaje para reagendarla lo antes posible.`;
    if(await enviarWa(db,settings,String(k.cliente_whatsapp||k.whatsapp||''),texto,plantilla,[nombre,dia,sede])){n++;
     await db.from('bitacora_contratos').insert({contrato_id:k.id,accion,detalle:texto});}
   }catch(x){errores.push(x instanceof Error?x.message.slice(0,300):'Error');}
  }
 }
 // 24-hour reminder of the measurement appointment and the final fitting (from 9 a. m. to 7 p. m. Bogotá, once per date).
 const ahora=new Date(Date.now()-5*3600e3),hora=ahora.getUTCHours();
 if(hora>=9&&hora<19){
  const manana=new Date(ahora.getTime()+864e5).toISOString().slice(0,10);
  for(const [campo,fecha,horaCampo,cita] of [['estado_medidas','fecha_cita_medidas','hora_cita_medidas','cita de medidas'],['estado_prueba_final','fecha_prueba_final','hora_prueba_final','prueba final']] as const){
   const {data:ks}=await db.from('contratos').select(`id,numero_contrato,cliente_nombre,cliente_whatsapp,whatsapp,${horaCampo},${campo},estado,sedes(nombre)`).eq(fecha,manana).limit(40);
   for(const k of (ks||[]) as unknown as Record<string,unknown>[]){
    try{if(['Asistió','No Asistió'].includes(String(k[campo]||''))||/anulad|cancelad/i.test(String(k.estado||'')))continue;
     const accion=`Recordatorio (${cita}) ${manana}`;
     const {count}=await db.from('bitacora_contratos').select('id',{count:'exact',head:true}).eq('contrato_id',k.id as string).eq('accion',accion);if(count)continue;
     const nombre=String(k.cliente_nombre||'').trim().split(/\s+/)[0]||'hola',sede=(k.sedes as {nombre:string}|null)?.nombre||'Colombia',h=String(k[horaCampo]||'').slice(0,5);
     const cuando=`${diaCorto(manana)}${h?` a las ${h}`:''}`;
     const texto=`Hola ${nombre} 💛 Te recordamos tu ${cita} en Ámbar Couture ${sede} mañana, ${cuando}. Es muy importante que asistas con la quinceañera: ${cita==='prueba final'?'ahí revisamos juntas el ajuste antes de la entrega':'ese día tomamos las medidas para el ajuste'}. Si necesitas cambiarla, responde este mensaje.`;
     if(await enviarWa(db,settings,String(k.cliente_whatsapp||k.whatsapp||''),texto,'ambar_cita_contrato_recordatorio',[nombre,cita,sede,cuando])){n++;
      await db.from('bitacora_contratos').insert({contrato_id:k.id,accion,detalle:texto});}
    }catch(x){errores.push(x instanceof Error?x.message.slice(0,300):'Error');}
   }
  }
 }
 return n;
}

/** After each payment, deposit or deposit return reaches the cash register (and every 30 minutes for pending ones): the customer gets her
 *  receipt by WhatsApp (free text inside the 24-hour window, else the approved template) and by e-mail when she has one. */
export async function POST(request:Request){
 if(!authorizedVisitWorker(request))return Response.json({error:'No autorizado'},{status:401});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
 // {"solo":"firma"} (every 5 minutes): unsigned drafts get the contract to their e-mail for signature, then the reminders (lib/contract-delivery.ts).
 if(((await request.json().catch(()=>({}))) as {solo?:string}).solo==='firma'){
  const {data:conn}=await db.rpc('integracion_correo_servidor');
  const correo=!!(conn?.secreto&&conn.activo);
  const {data:pendientes,error:e}=correo?await db.rpc('contratos_firma_por_enviar',{p_limite:20}):{data:[],error:null};
  if(e)return Response.json({error:e.message},{status:500});
  const origin=process.env.FIRST_VISIT_PUBLIC_ORIGIN||new URL(request.url).origin;let enviados=0;const errores:string[]=correo?[]:['Sin conexión de correo activa.'];
  for(const k of (pendientes||[]) as FirmaPendiente[]){
   try{await sendSigningRequest(db,conn as EmailConnection,k,origin);enviados++;}
   catch(x){const m=(x instanceof Error?x.message:'Error').slice(0,300);errores.push(m);
    // Logged as a send so a bad address waits for the next reminder instead of retrying every 5 minutes.
    await db.from('bitacora_contratos').insert({contrato_id:k.id,accion:'Contrato enviado para firma',detalle:`No se pudo enviar: ${m}`});}
  }
  // The same signing link by WhatsApp (many customers do not read e-mail): 2 hours after saving, then at 24 hours and at 3 days.
  let whatsapp=0;const settings=await loadWhatsappSettings(db);
  if(settings.token&&settings.phoneNumberId){
   const {data:porWa}=await db.rpc('contratos_firma_por_whatsapp',{p_limite:20});
   for(const k of (porWa||[]) as {id:string;numero:string;nombre:string|null;telefono:string;sede:string|null;envios:number}[]){
    try{
     const n=(k.nombre||'').trim().split(/\s+/)[0]||'hola',sede=(k.sede||'').trim()||'Colombia',link=`${origin.replace(/\/$/,'')}/firma/${k.id}`;
     const texto=`Hola ${n} 💛 Tu contrato ${k.numero} con Ámbar Couture ${sede} está pendiente de firma. Fírmalo aquí para dejar confirmados tu vestido y tus fechas: ${link}\n\nSi algo no está bien, responde este mensaje antes de firmar.`;
     const {data:conv}=await db.from('whatsapp_conversaciones').select('id,telefono,ultimo_entrante_at').like('telefono',`%${k.telefono}`).eq('canal','whatsapp').order('ultimo_at',{ascending:false}).limit(1).maybeSingle();
     const abierta=conv?.ultimo_entrante_at&&Date.now()-Date.parse(conv.ultimo_entrante_at)<WINDOW_MS;
     const waId=abierta?await sendWhatsappText(settings,conv!.telefono,texto):await sendOptionalTemplate(settings,wa(k.telefono),'ambar_firma_contrato',[n,k.numero,sede,link]);
     if(!waId)continue;// template not approved yet: try again on the next run
     whatsapp++;const at=new Date().toISOString();
     await db.from('bitacora_contratos').insert({contrato_id:k.id,accion:'Firma recordada por WhatsApp',detalle:`Recordatorio ${k.envios+1} de 3 enviado al ${k.telefono}.`});
     if(conv){await db.from('whatsapp_mensajes').insert({conversacion_id:conv.id,wa_id:waId,direccion:'saliente',origen:'erp',tipo:abierta?'automatico':'template',texto,estado:'sent',created_at:at});
      await db.from('whatsapp_conversaciones').update({ultimo_mensaje:texto.slice(0,200),ultimo_at:at}).eq('id',conv.id);}
    }catch(x){errores.push(x instanceof Error?x.message.slice(0,300):'Error');}
   }
   whatsapp+=await avisosMedidas(db,settings,origin,errores);
  }
  return Response.json({enviados,whatsapp,errores});
 }
 const {data,error}=await db.rpc('recibos_clienta_tomar',{p_limite:20});
 if(error)return Response.json({error:error.message},{status:500});
 const settings=await loadWhatsappSettings(db);
 const {data:conn}=await db.rpc('integracion_correo_servidor');
 let enviados=0;const errores:string[]=[];
 for(const r of (data||[]) as Recibo[]){
  const t=mensaje(r),vias:string[]=[];
  try{
   const tel=String(r.telefono||'').replace(/\D/g,'');
   if(tel.length>=10&&settings.token&&settings.phoneNumberId){
    const to=wa(tel);
    const {data:conv}=await db.from('whatsapp_conversaciones').select('id,telefono,ultimo_entrante_at').like('telefono',`%${tel.slice(-10)}`).eq('canal','whatsapp').order('ultimo_at',{ascending:false}).limit(1).maybeSingle();
    const abierta=conv?.ultimo_entrante_at&&Date.now()-Date.parse(conv.ultimo_entrante_at)<WINDOW_MS;
    const waId=abierta?await sendWhatsappText(settings,conv!.telefono,t.texto):await sendOptionalTemplate(settings,to,t.name,t.values);
    if(waId){vias.push('whatsapp');
     if(conv){const at=new Date().toISOString();
      await db.from('whatsapp_mensajes').insert({conversacion_id:conv.id,wa_id:waId,direccion:'saliente',origen:'erp',tipo:abierta?'automatico':'template',texto:t.texto,estado:'sent',created_at:at});
      await db.from('whatsapp_conversaciones').update({ultimo_mensaje:t.texto.slice(0,200),ultimo_at:at}).eq('id',conv.id);}
     await db.from('recibos_clienta').update({wa_id:waId}).eq('id',r.id);}
   }
   const email=String(r.email||'').trim();
   if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&conn?.secreto&&conn.activo){
    const res=await sendEmail(conn as EmailConnection,{to:email,nombre:String(r.nombre||''),asunto:`Recibo de tu ${r.tipo==='pago'?'pago':'depósito'} · contrato ${r.contrato}`,
     html:`<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937"><p style="font-size:12px;letter-spacing:.2em;color:#b45309;font-weight:bold">ÁMBAR COUTURE</p><p>${t.texto.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]!))}</p></div>`,texto:t.texto});
    if(res.ok)vias.push('correo');
   }
   if(vias.length){enviados++;await db.from('recibos_clienta').update({enviado_at:new Date().toISOString(),via:vias.join('+'),error:null}).eq('id',r.id);}
   else await db.from('recibos_clienta').update({error:tel.length<10&&!email?'La clienta no tiene WhatsApp ni correo.':'Plantilla de WhatsApp sin aprobar y sin correo.'}).eq('id',r.id);
  }catch(e){const m=e instanceof Error?e.message:'Error';errores.push(m);await db.from('recibos_clienta').update({error:m.slice(0,300)}).eq('id',r.id);}
 }
 return Response.json({enviados,errores});
}

'use client';
import {useEffect,useState} from 'react';
import {Trophy,ClipboardCheck,MessageCircle,Sparkles,FileSignature,Ruler,PackageCheck,RotateCcw,Wallet,Shirt,HeartHandshake,GraduationCap} from 'lucide-react';
import {supabase} from '@/lib/supabase';

/** Ámbar Exitoso · Manual Ámbar (Manuales › Protocolos): how each moment of the service is done in every store, its checklist and
 *  the indicator the ERP measures (public.manual_indicadores, last 30 days). Version 1: to be adjusted with the best advisers. */
type Row=Record<string,number|string|null>;
type Ind={titulo:string;meta:number;inverso?:boolean;unidad?:string;valor:(r:Row)=>number|null};
const n=(r:Row,k:string)=>Number(r[k]||0);
const pc=(a:number,b:number)=>b>0?Math.round(a/b*100):null;
export const INDICADORES:Record<string,Ind[]>={
 atencion:[{titulo:'Chats respondidos en 15 minutos o menos',meta:95,unidad:'%',valor:r=>r.respuesta_15==null?null:n(r,'respuesta_15')}],
 primera_cita:[{titulo:'Citas que asistieron',meta:70,unidad:'%',valor:r=>pc(n(r,'asistieron'),n(r,'citas'))},{titulo:'De las que asistieron, contrataron',meta:40,unidad:'%',valor:r=>pc(n(r,'contrataron'),n(r,'asistieron'))},
  {titulo:'Citas sin origen registrado',meta:0,inverso:true,unidad:'%',valor:r=>pc(n(r,'citas_sin_origen'),n(r,'citas'))}],
 contrato:[{titulo:'Contratos firmados en el ERP',meta:100,unidad:'%',valor:r=>pc(n(r,'firmados_erp'),n(r,'contratos'))},{titulo:'Contratos con correo de la clienta',meta:100,unidad:'%',valor:r=>pc(n(r,'con_correo'),n(r,'contratos'))}],
 entrega:[{titulo:'Vestidos entregados con saldo pendiente',meta:0,inverso:true,valor:r=>n(r,'entregas_con_saldo')}],
 devolucion:[{titulo:'Depósitos sin devolver 8 días después del evento',meta:0,inverso:true,valor:r=>n(r,'depositos_atrasados')}],
 caja:[{titulo:'Días con caja cerrada (lunes a sábado)',meta:100,unidad:'%',valor:r=>pc(n(r,'dias_cerrados'),n(r,'dias_habiles'))}],
 inventario:[{titulo:'Vestidos con foto',meta:100,unidad:'%',valor:r=>pc(n(r,'vestidos_con_foto'),n(r,'vestidos'))}],
};

type Puntaje={id:string;nombre:string;puntaje:number;componentes:{nombre:string;puntos:number;max:number}[];satisfaccion?:{respuestas:number;excelente_pct:number;mejorar:number;por_asesora:{nombre:string;respuestas:number;excelente_pct:number}[]}};
/** Puntaje Ámbar por sede (0–100, public.puntaje_ambar): Tablero CEO and Manual Ámbar. */
export function PuntajeAmbar(){
 const [rows,setRows]=useState<Puntaje[]|null>(null),[abierta,setAbierta]=useState('');
 useEffect(()=>{let live=true;void supabase.rpc('puntaje_ambar').then(({data})=>{if(live)setRows((data||[]) as Puntaje[]);});return()=>{live=false;};},[]);
 if(!rows)return <p className="text-sm text-gray-400">Calculando Puntaje Ámbar…</p>;
 const color=(p:number)=>p>=85?'text-emerald-700 bg-emerald-50 border-emerald-100':p>=70?'text-amber-700 bg-amber-50 border-amber-100':'text-rose-700 bg-rose-50 border-rose-100';
 return <div className="space-y-3">
  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[...rows].sort((a,b)=>b.puntaje-a.puntaje).map((r,i)=><button type="button" key={r.id} onClick={()=>setAbierta(v=>v===r.id?'':r.id)} className={`text-left rounded-2xl border p-4 ${color(r.puntaje)}`}>
   <p className="text-[11px] font-black uppercase tracking-wider">{i===0?'🏆 ':''}{r.nombre}</p><p className="text-4xl font-black mt-1">{r.puntaje}<span className="text-base font-bold">/100</span></p><p className="text-[11px] mt-1 underline">{abierta===r.id?'Ocultar detalle':'Ver de dónde sale'}</p></button>)}</div>
  {rows.filter(r=>r.id===abierta).map(r=><div key={r.id} className="bg-white rounded-2xl border p-4"><p className="font-black mb-2">{r.nombre}: cómo se calcula (últimos 30 días)</p>
   {r.componentes.map(c=><div key={c.nombre} className="flex items-center gap-3 text-sm py-1 border-b last:border-0"><span className="flex-1">{c.nombre}</span>
    {c.max>0?<><div className="w-28 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-indigo-500" style={{width:`${Math.max(0,Math.min(100,c.puntos/c.max*100))}%`}}/></div><b className="w-16 text-right">{c.puntos}/{c.max}</b></>:<b className={`w-16 text-right ${c.puntos<0?'text-rose-700':''}`}>{c.puntos}</b>}</div>)}
   {!!r.satisfaccion?.respuestas&&<p className="text-xs mt-2"><b>Satisfacción (30 días):</b> {r.satisfaccion.respuestas} respuestas · {r.satisfaccion.excelente_pct}% Excelente · {r.satisfaccion.mejorar} «Puede mejorar». Por asesora: {r.satisfaccion.por_asesora.map(a=>`${a.nombre} ${a.excelente_pct}% (${a.respuestas})`).join(' · ')}</p>}
   <p className="text-[11px] text-gray-500 mt-2">Para subir: lo que está más lejos de su máximo. Cada punto sale de los indicadores de los protocolos del Manual Ámbar.</p></div>)}
  <p className="text-[11px] text-gray-500">🟢 85 o más · 🟡 70 a 84 · 🔴 menos de 70. La operación vale 90 puntos (ventas, conversión, caja, asistencia, atención, contratos completos, inventario y datos limpios) y la auditoría mensual cerrada 10, menos penalizaciones.</p>
 </div>;
}

export function IndicadorAmbar({clave}:{clave:string}){
 const [rows,setRows]=useState<Row[]|null>(null);
 useEffect(()=>{let live=true;void supabase.rpc('manual_indicadores').then(({data})=>{if(live)setRows((data||[]) as Row[]);});return()=>{live=false;};},[]);
 const inds=INDICADORES[clave];if(!inds)return null;
 return <div className="mb-8 p-5 rounded-2xl border border-indigo-100 bg-indigo-50/40">
  <h3 className="text-lg font-black text-indigo-900 mb-3">📊 Cómo vamos (últimos 30 días, medido en el ERP)</h3>
  {!rows?<p className="text-sm text-gray-500">Cargando…</p>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="py-2 pr-3">Indicador</th><th className="py-2 pr-3">Meta</th>{rows.map(r=><th key={String(r.id)} className="py-2 pr-3">{String(r.nombre)}</th>)}</tr></thead>
   <tbody>{inds.map(i=><tr key={i.titulo} className="border-t border-indigo-100"><td className="py-2 pr-3 font-bold text-gray-800">{i.titulo}</td><td className="py-2 pr-3 text-gray-500">{i.meta}{i.unidad||''}</td>
    {rows.map(r=>{const v=i.valor(r);const ok=v===null?null:i.inverso?v<=i.meta:v>=i.meta;const cerca=v!==null&&!ok&&(i.inverso?v<=Math.max(2,i.meta*1.5):v>=i.meta*0.8);
     return <td key={String(r.id)} className={`py-2 pr-3 font-black ${ok===null?'text-gray-400':ok?'text-emerald-700':cerca?'text-amber-700':'text-rose-700'}`}>{v===null?'—':`${v}${i.unidad||''}`} {ok===null?'':ok?'✅':cerca?'🟡':'🔴'}</td>;})}</tr>)}</tbody></table></div>}
 </div>;
}

const P=(id:string,title:string,description:string,icon:React.ReactNode,indicador:string|null,sections:object[])=>({id,title,description,icon,indicador,grupo:'ambar',sections});
export const PROTOCOLOS=[
 P('pa-puntaje','🏆 Puntaje Ámbar por sede','Un número de 0 a 100 que dice qué tan bien funciona cada sede según el Manual Ámbar.',<Trophy className="w-5 h-5"/>,'puntaje',[
  {type:'intro',title:'🎯 Para qué',content:'El Puntaje Ámbar junta en un solo número lo que mide cada protocolo: ventas, conversión, caja, asistencia, atención, contratos completos, inventario y datos limpios. Es la forma de saber qué sede cumple el estándar Ámbar y qué debe mejorar primero. Es la base para auditorías, premios y franquicias.'},
  {type:'steps',title:'📝 Cómo usarlo',items:[
   '**Paso 1 · Abrir:** entra a **Puntaje Ámbar** y ubica tu sede (número de 0 a 100).',
   '**Paso 2 · Ver el detalle:** toca la sede para ver de dónde sale cada punto (ventas, conversión, caja, asistencia, atención, contratos, inventario y datos).',
   '**Paso 3 · Elegir qué mejorar:** trabaja primero lo que está más lejos de su máximo (suele ser la caja o la conversión).',
   '**Paso 4 · Revisión semanal:** revísalo **cada lunes** en la reunión de sede y acuerda una acción para la semana.',
   '**Paso 5 · Auditoría:** la **auditoría mensual** cerrada suma hasta **10 puntos** durante 45 días.',
   '**Meta:** **85 o más** en todas las sedes.']},
  {type:'steps',title:'📥 Mi bandeja: lo que depende de ti',items:[
   '**Qué es:** cada pendiente del ERP (caja sin cerrar, borradores sin firmar, depósitos por devolver, errores en Siigo, vestidos fuera de tienda…) tiene **dueño con nombre** y **plazo**. Lo ves en el menú, en **MI BANDEJA**, con el número de pendientes.',
   '**Colores:** 🟢 a tiempo · 🟡 vence hoy · 🔴 vencido. Toca **Resolver** para ir directo a donde se arregla.',
   '**No depende de mí:** si te falta algo de otra persona (un dato de la sede, una aprobación de contabilidad), toca **No depende de mí**, elige a quién le toca y escribe qué necesitas. Tu plazo se detiene y empieza el de esa persona.',
   '**Fases:** desde el **5 de enero de 2027** llega cada mañana a las 8:00 a. m. un correo con lo que vence o está vencido; desde el **12 de enero**, lo vencido hace más de 48 horas le llega al jefe con el nombre de quien lo tiene; desde el **19 de enero**, quien tenga algo vencido hace más de 48 horas entra primero a Mi bandeja: puede vender, atender clientas y resolver, y los demás módulos se abren cuando esté al día.',
   '**Lo que ya estaba pendiente** antes del 5 de enero tiene plazo hasta el **16 de enero**.',
   '**Administración:** en Mi bandeja ve los pendientes por persona y define **quién responde por qué** en cada sede y el plazo de cada función. Si alguien sale de la empresa, se cambia ahí y sus pendientes pasan solos a la nueva persona.']}]),
 P('pa-auditoria','🔎 Auditoría mensual por sede','Lo que el ERP no ve: la tienda, la atención y una muestra de contratos, caja y vestidos.',<ClipboardCheck className="w-5 h-5"/>,'auditoria',[
  {type:'intro',title:'🎯 Para qué',content:'Una vez al mes, administración o contabilidad revisa cada sede con esta lista. Cada punto es «cumple» o «no cumple» con su nota. Al cerrarla, el resultado vale 10 puntos del Puntaje Ámbar por 45 días y queda en el historial.'},
  {type:'steps',title:'📝 Cómo hacerla',items:[
   '**Paso 1 · Abrir:** entra a **Auditoría mensual** y elige la **sede** y el **mes**.',
   '**Paso 2 · Recorrer la tienda:** revisa orden, exhibición y atención.',
   '**Paso 3 · Tomar la muestra:** revisa **5 contratos** del mes y **10 vestidos** del inventario.',
   '**Paso 4 · Calificar:** marca cada punto como «cumple» o «no cumple». Si no cumple, escribe qué encontraste y qué se debe corregir.',
   '**Paso 5 · Conclusiones:** escribe las conclusiones y los compromisos acordados con la líder de la sede.',
   '**Paso 6 · Guardar o cerrar:** usa **Guardar borrador** si te falta algo; cuando estén todos los puntos, toca **Cerrar la auditoría**. El resultado queda en el historial y suma al Puntaje Ámbar.',
   '**Informe de la líder:** cada mes la líder sube a **Documentos de la marca** › **Operaciones y sedes** › **Estado de sedes y novedades locativas** su informe y las fotos de la tienda, con nombre «Sede · Mes», su sede y **Vence** al último día del mes siguiente. La auditoría lo usa como punto de partida.']}]),
 P('pa-academia','🎓 Academia Ámbar','Capacitación del equipo: cada protocolo termina con una evaluación; con todos aprobados, «Certificada Ámbar».',<GraduationCap className="w-5 h-5"/>,'academia',[
  {type:'intro',title:'🎯 Para qué',content:'Que todas atiendan, vendan y operen igual en cada sede. Cada persona lee el protocolo, presenta su evaluación al final y se aprueba con 80 % o más. Quien aprueba los 9 protocolos queda «Certificada Ámbar».'},
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Primera semana:** toda persona nueva presenta los **9 protocolos** en su primera semana.',
   '**Paso 2 · Leer:** abre cada protocolo y léelo completo.',
   '**Paso 3 · Evaluación:** al final del protocolo responde la **evaluación**. Se aprueba con **80 % o más** y puedes repetirla.',
   '**Paso 4 · Certificación:** con los 9 protocolos aprobados quedas **«Certificada Ámbar»**.',
   '**Paso 5 · Seguimiento de la líder:** cada lunes la líder revisa aquí el avance de su equipo.',
   '**Paso 6 · Cambios:** cuando se ajusta un protocolo, todas vuelven a presentar esa evaluación.']}]),
 P('pa-atencion','💬 Protocolo 1 · Atención de mensajes','WhatsApp, Instagram y Messenger: responder rápido, con calidez, y llevar a la cita.',<MessageCircle className="w-5 h-5"/>,'atencion',[
  {type:'intro',title:'🎯 Para qué',content:'Cada mensaje es una clienta que quiere su vestido. La IA contesta al instante y la asesora entra cuando el chat queda marcado «Atender persona». La meta es que ningún chat se enfríe y que cada conversación termine con una cita agendada.'},
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Abrir los chats:** entra a **WhatsApp** al llegar, a mediodía y antes de cerrar.',
   '**Número de WhatsApp:** el WhatsApp de Ámbar es el **301 730 7411** y se atiende **solo desde el ERP**. **Nunca** instales WhatsApp ni WhatsApp Business con ese número en un celular: el número saldría del ERP y se perderían los chats.',
   '**Notas de voz:** los audios de la clienta llegan transcritos como **🎤 Audio: «lo que dijo»** y la IA los responde como texto; no hace falta escucharlos. Si alguno queda solo como **🎤 Audio**, no se pudo transcribir: pídele con amabilidad que te lo escriba.',
   '**Respuestas a campañas:** cuando una clienta responde a una campaña de **Marketing › Campañas** (por ejemplo, toca «Quiero mi cita»), el ERP le envía solo el enlace para agendar. Si escribe con preguntas, atiéndela como cualquier chat de tu sede y ofrécele la promoción con su código.',
   '**Paso 2 · Filtrar:** elige el filtro **Atender persona** de tu sede y atiende esos primero.',
   '**Paso 3 · Leer antes de escribir:** lee el resumen de la IA y el chat; no vuelvas a preguntar lo que la clienta ya dijo. Si ya es clienta, búscala en **Ventas y CRM › Clientes** para ver sus contratos, saldo y visitas anteriores. Si el motivo dice **«Falta información»**, la IA no tenía ese dato: respóndeselo tú (administración lo va cargando en sus conocimientos).',
   '**Paso 4 · Saludar y responder:** salúdala con su nombre y responde **exactamente** lo que preguntó.',
   '**Paso 5 · Precios:** si pide precios, da el rango de su categoría y explica que en la cita se eligen con calma.',
   '**Paso 6 · Invitar a la cita:** «¿Te muestro los horarios para que vengas a medírtelos?».',
   '**Paso 7 · Agendar:** agenda dentro del chat con la lista de horarios y pídele su **correo** para enviarle la confirmación.',
   '**Paso 8 · Cerrar el chat:** si lo resolviste por fuera (celular o llamada), toca **✓ Marcar resuelto**.',
   '**Paso 9 · Descartar:** si no le interesa, el número está equivocado, no responde o es spam, elige **Descartar chat…** con el motivo. Sale de la lista y no recibe mensajes automáticos; queda en el filtro **Descartados** (**Restaurar chat**). Si vuelve a escribir, regresa sola.',
   '**Paso 10 · Aviso a la líder:** si un chat en **Atender persona** lleva más de 30 minutos sin respuesta de una asesora, la líder de la sede recibe un correo con la lista (cada 15 minutos, de 8:00 a. m. a 7:00 p. m.). Responde primero a las que quieren comprar o separar, luego los reclamos, y toca **Marcar resuelto**.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Respondí en menos de 15 minutos','Usé su nombre','Respondí lo que preguntó','Ofrecí la cita con horarios','Pedí el correo','Marqué resuelto si lo atendí por fuera']},
  {type:'warning',title:'⚠️ Nunca',content:'**Nunca** dejes un chat «Atender persona» para el día siguiente. **Nunca** prometas un vestido o un descuento sin confirmarlo en el ERP.'}]),
 P('pa-primera-cita','✨ Protocolo 2 · Primera cita','La experiencia en tienda que convierte una visita en contrato.',<Sparkles className="w-5 h-5"/>,'primera_cita',[
  {type:'intro',title:'🎯 Para qué',content:'La primera cita es el momento de la verdad: la clienta viene a enamorarse de su vestido. Una cita bien preparada y bien cerrada es la diferencia entre 2 y 6 contratos de cada 10.'},
  {type:'steps',title:'📝 Antes de que llegue',items:[
   '**Revisar mensajes que no salieron:** al abrir **Primeras visitas**, si aparece **⚠️ Mensajes que no salieron**, toca **Ver** y **Reenviar** los que aún sirven (por ejemplo, el recordatorio de una cita de mañana). Los que ya no aplican se descartan.',
   '**Paso 0 · Por llamar (todos los días):** arriba en **Primeras visitas** está **📞 Por llamar**. **🔴 Llamar ahora:** clientas que agendaron desde un **anuncio**; llámalas en la **primera hora** (de 10 que agendan por anuncio, 9 no llegan si nadie las llama). **Llamar hoy:** citas de hoy y mañana que no tocaron «Confirmo» o a las que no les llegó el recordatorio. Toca **📞 Llamar** o **💬 WhatsApp** y marca el resultado con un toque: **Contestó y viene** (la cita queda confirmada), **No contestó** (sigue en la lista para volver a intentar), **Pide otra hora** (cámbiala en «Gestionar / historial») o **No viene** (se cancela y se libera el cupo). La misma lista le llega a la líder en **Mi bandeja**.',
   '**Paso 1 · Leer la ficha:** abre **Primeras visitas** y lee su ficha: tipo de vestido, fecha del evento, de dónde llegó y lo que habló en el chat.',
   '**Paso 2 · Separar vestidos:** en **Agenda de vestidos** separa **3 a 5 vestidos** de su talla y estilo, disponibles para su fecha.',
   '**Paso 3 · Preparar el espacio:** ten listos el espejo, el probador y una bebida.']},
  {type:'steps',title:'📝 Durante la cita',items:[
   '**Paso 4 · Bienvenida (2 min):** preséntate, felicítala por su evento y pregúntale cómo lo imagina.',
   '**Paso 5 · Descubrir (5 min):** pregunta fecha, lugar, colores, presupuesto y quién decide (mamá, papá o la quinceañera).',
   '**Paso 6 · Probar (máximo 5 vestidos):** empieza por el que más se acerca a lo que describió y observa su reacción.',
   '**Paso 7 · Elegir:** cuando diga «este», confirma la disponibilidad para su fecha y explica qué incluye.',
   '**Paso 8 · Cerrar:** pregunta «¿Lo separamos hoy?». Separa con el **50 %** o, si el evento es en 4 meses o más, ofrece el **Plan Ahorro XV**.',
   '**Paso 9 · Registrar el resultado (el mismo día):** en **Primeras visitas** marca si vino y si alquiló (**contrató, en seguimiento o no cerró y por qué**). Así quedas como la asesora de esa visita.',
   '**Paso 9b · Ciudad:** en **Gestionar › Origen de la cita** confirma o escribe la **ciudad o municipio** donde vive la clienta (la IA la llena si la dijo en el chat). Con eso sabemos a qué municipios apuntar la pauta.',
   '**Paso 10 · Origen:** si la ficha no tiene el **origen de la cita**, regístralo.',
   '**Ojo:** si no registras el resultado, a las 48 horas queda como «no asistió» y sale en **Pendientes de la sede**.',
   '**Si no vino, márcala «No asistió» ese mismo día:** así le sale a tiempo el mensaje para reprogramar, con los botones **Elegir nueva fecha** y **Hablar con una asesora**. Si elige hablar con una asesora, el chat aparece en **Atender persona**: respóndele ese día.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Leí la ficha y el chat antes','Tenía 3–5 vestidos separados','Pregunté fecha, presupuesto y quién decide','Pidió máximo 5 vestidos','Pregunté «¿lo separamos hoy?»','Ofrecí Plan Ahorro si el evento es en 6+ meses','Registré el resultado y el origen']},
  {type:'example',title:'💡 Frase de cierre',content:'«Este vestido es tuyo, te ves divina. Para que nadie más lo aparte para tu fecha, lo dejamos separado hoy con el 50 % y el resto lo vas abonando. ¿Te parece?»'}]),
 P('pa-contrato','✍️ Protocolo 3 · Contrato, firma y factura','Datos completos, firma el mismo día y todo en el ERP.',<FileSignature className="w-5 h-5"/>,'contrato',[
  {type:'intro',title:'🎯 Para qué',content:'El contrato protege a la clienta y a Ámbar. Si está completo y firmado en el ERP, todo lo demás funciona solo: factura en Siigo, recordatorios, agenda del vestido, caja y Tablero CEO.'},
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Crear el contrato:** desde la cita en **Primeras visitas**, toca **Crear contrato** para que quede ligado a su origen.',
   '**Paso 2 · Datos de la clienta:** completa **cédula, celular y correo**. Sin correo no le llega su contrato ni su factura. Escribe también la **ciudad o municipio** donde vive (si viene de la cita, ya aparece).',
   '**Paso 3 · Vestidos:** cárgalos por **código**.',
   '**Paso 4 · Fechas:** escribe las fechas de **medidas, prueba final, entrega y evento**, y elige con el reloj la **hora de la cita de medidas y de la prueba final**: así la IA de WhatsApp le confirma a la clienta cuándo venir.',
   '**Paso 4b · Dos vestidos en fechas distintas (prom y grado):** la fecha del primero va en **evento**; la del segundo agrégala en **Bloqueo fechas especiales**. Así el ERP no marca mora al devolver el primero y el depósito queda retenido hasta que regrese el segundo.',
   '**Paso 5 · Valor:** escribe el valor del alquiler.',
   '**Cancán de alquiler:** se agrega en la sección de **vestidos** por su código (como un vestido), con su precio; el ERP controla que esté libre en las fechas y registra su entrega y devolución. Los cancanes se crean en Inventario con clasificación **Cancán**.',
   '**Accesorios del vestido:** en **Accesorios Incluidos** pon la cantidad y, en el campo que aparece, la **referencia** de la pieza (cancán, corona/tiara…). Sale en el contrato.',
   '**Varios vestidos (XV + cambio):** escribe el **Valor de este vestido** en cada uno; la suma debe dar el Valor Alquiler Base. Siigo factura cada vestido con su valor.',
   '**Paso 6 · Adicionales:** en **Qué incluye además del vestido** agrega cada adicional con su valor (Pre XV, lavandería, moños, accesorios, vestido de cambio…). Cada uno sale en la factura. **Solo un servicio, sin vestido (maquillaje y peinado, lavandería…):** deja vacío el espacio del vestido, pon el Valor Alquiler Base y el depósito en 0, agrega el servicio con su valor (si no hay prueba ni entrega, marca «Fechas por agendar») y elige el tipo de factura en «Factura en Siigo». Si alquila un cancán, agrégalo en la sección de vestidos por su código.',
   '**Paso 6b · Servicios con proveedor (maquillaje, fotos, caballo…):** al guardar, el contrato queda con ese servicio **«Por asignar»** en **Proveedores del contrato** y el ERP aparta en el **bolsillo de proveedores** lo que se le pagará. Cuando confirmes la disponibilidad del proveedor, toca **Asignar proveedor**, elige su tarifa, la fecha y el lugar. Después del servicio márcalo **Realizado** (si nadie lo marca, el ERP lo marca solo al día siguiente). El viernes a las 12:00 m sale solo su cuenta de cobro; lo que se cumpla después queda para la semana siguiente.',
   '**Paso 7 · Depósito:** en **Depósito** escribe solo el valor **pactado**; no se da por pagado. Cuando la clienta lo pague, regístralo en **Depósitos › Pago de depósito** (Protocolo 5).',
   '**Paso 7c · Fecha del evento y duplicados:** el ERP no deja guardar un evento en el pasado ni a más de 2 años (revisa el año), y si la clienta ya tiene un contrato para esa misma fecha te avisa: si es el mismo, cancela y edita ese contrato.',
   '**Paso 8c · Caja cerrada:** si la caja de hoy ya se cerró, el ERP no deja guardar el contrato con abono ni registrar abonos de ese día: pide en **Cierres de caja** que la reabran, guarda y vuelve a cerrarla contando ese dinero.',
   '**Paso 8a · Medio de pago del abono (obligatorio):** si hay abono, marca con qué pagó la clienta; sin medio el ERP no deja guardar.',
   '**Paso 8b · Abono con dos medios de pago:** si pagó una parte en efectivo y otra por transferencia, marca los dos medios y escribe **cuánto pagó con cada uno** (deben sumar el abono). El ERP guarda un abono por cada medio y la caja queda bien. En este caso el soporte se adjunta al crear el contrato.',
   '**Paso 8d · Fecha del abono inicial:** el abono que se registra al crear el contrato queda en caja con la **fecha de elaboración del contrato** (si es de los últimos 31 días; por transferencia entra aunque esa caja esté cerrada, sin reabrirla; en efectivo, si la caja de ese día está cerrada, no deja guardar: pide reabrir ese día, guarda y vuelve a cerrar). Los abonos posteriores llevan cada uno su fecha.',
   '**Paso 8 · Abono:** registra el abono con la **foto del soporte** (Protocolo 7). Si aún no tienes el comprobante, marca **«El soporte lo adjunto después»** y adjúntalo desde el contrato o desde Cierres de caja **antes de cerrar la caja de hoy**.',
   '**Paso 9 · Factura:** en sedes con Siigo activo, elige el tipo de factura. El **número de factura lo pone Siigo**: no se escribe.',
   '**Ver un recibo de caja:** en el pago del contrato, recuadro **Siigo**, toca **Ver recibo** al lado del número (RC-…) y se abre el recibo para verlo, descargarlo o imprimirlo.',
   '**Contrato con fecha atrasada:** si haces hoy un contrato con la fecha de un día anterior, la **factura electrónica** sale a Siigo con la **fecha de hoy** (la DIAN no deja fechar facturas hacia atrás). El contrato y sus abonos conservan su fecha real, y la factura indica «contrato del…». La factura de ingreso sí lleva la fecha del contrato.',
   '**Cambiar el tipo de factura después:** en el pago del contrato, recuadro **Siigo**, toca **Cambiar tipo de factura** › **Sí, cambiar tipo**. Si la factura aún no llegó a Siigo, cambia sola; si ya está en Siigo, lo hace administración o contabilidad (el ERP la anula con nota crédito y crea la nueva) y solo mientras no tenga abonos en Siigo; con abonos, lo hace la contadora en Siigo.',
   '**Paso 9b · Antes de guardar:** escoge la **fecha de elaboración** en el calendario y revisa la **Verificación final**: clienta, vestidos, fechas, valores y depósito. Solo guarda cuando todo esté correcto.',
   '**Paso 10 · Firma:** al guardar, el ERP le envía **solo** el contrato a su **correo** para firmar (por eso el correo debe estar bien escrito). Logra que firme **ese mismo día**: en tu equipo, desde su correo o con el enlace que le mandas por WhatsApp. Si no firma, el ERP le recuerda por correo a las 24 horas, a los 3 días y a los 7 días, y por **WhatsApp** (desde el 301) a las 2 horas, a las 24 horas y a los 3 días, mientras el evento no haya pasado. Para que le llegue el WhatsApp, el celular de la clienta debe estar bien escrito. **Desde el 5 de enero de 2027, a las 24 horas sin firma el contrato queda congelado:** no deja registrar medidas, arreglos, depósito, lavandería ni entrega (los abonos, las correcciones, el reenvío del enlace y el desistimiento sí). Al firmar se descongela solo. Al firmar le llega su copia al correo.',
   '**Si después cambias el valor o agregas un adicional:** el ERP **corrige la misma factura** en Siigo (o hace factura adicional o nota crédito si ya tiene recibos: Siigo no deja editarla; para dejarlo en la misma, la contadora retira el recibo en Siigo). Nunca hagas otra factura a mano.',
   '**Firma mal hecha (repetir firma):** si la clienta firmó mal (puntos, rayón), administración toca **⋮ › Repetir firma** en el contrato, escribe el motivo y envía el enlace nuevo que queda copiado. La firma anterior y su copia quedan guardadas en el historial. Solo se puede mientras el contrato no se haya entregado ni cerrado.',
   '**Borradores sin firmar:** no se borran solos. Si hay que eliminar un contrato, solo lo hace la **líder o el franquiciado de la sede, contabilidad o administración** (Gestionar › Eliminar), con motivo. **Un contrato con abonos, depósito o movimientos de caja no se puede eliminar:** primero se anulan los abonos o se devuelve el dinero, o se deja como cancelado.',
   '**Si hay que corregir la fecha de elaboración:** en el detalle del contrato › **Fechas del contrato**, con motivo; puede ser cualquier fecha pasada (nunca futura). Si la caja de ese día ya está cerrada, primero hay que reabrirla.']},
  {type:'steps',title:'📝 Si la clienta desiste',items:[
   '**Paso 1 · Por escrito:** pide el desistimiento **por escrito** por los canales oficiales.',
   '**Paso 2 · Desistir:** en el contrato toca **Desistir** y escribe el motivo.',
   '**Paso 3 · Citas y arreglos:** confirma las **citas usadas** (primera vez, medidas, prueba final) y el valor de los **arreglos** ya hechos.',
   '**Paso 4 · Liquidación:** el ERP calcula **pagado − ($100.000 por cita usada + arreglos) = a devolver**. El valor por cita está en Configuración › Parámetros.',
   '**Paso 5 · Devolver:** devuelve el dinero y regístralo en **Depósitos y devoluciones › Desistimientos › Registrar devolución**, con medio, cuenta y **comprobante**. Sale de la caja como «Devolución por desistimiento» (no es gasto: baja el ingreso).',
   '**Paso 6 · Siigo (Contabilidad):** hace la **nota crédito** por lo devuelto; la factura queda por lo retenido. Lo pendiente sale en **Novedades contables**.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Contrato creado desde la cita','Cédula, celular y correo completos','Vestidos por código y fechas completas','Abono con soporte','Firmado en el ERP el mismo día','Factura generada']},
  {type:'warning',title:'⚠️ Nunca',content:'**Nunca** firmes en papel sin pasarlo al ERP. **Nunca** dejes un contrato en borrador con plata recibida: después de 24 horas sale como alerta en **Pendientes de la sede** y en **Novedades contables** hasta que se firme o se cierre.'}]),
 P('pa-medidas','📏 Protocolo 4 · Medidas, arreglos y prueba final','Que el vestido le quede perfecto y a tiempo.',<Ruler className="w-5 h-5"/>,null,[
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Medidas (ese día, no antes):** el vestido sigue alquilándose hasta la cita de medidas. En el **Inicio**, junto a la **Cita Medidas**, toca **📏**: anota las medidas del **vestido tal como está hoy** y las de **la clienta**, más sus indicaciones (sin cola, más entallado…). El ERP calcula el ajuste (entallar, ampliar, subir, bajar).',
   '**Paso 1b · Que la clienta las acepte:** toca **Guardar ficha** y luego **✍️ Que la clienta firme aquí**: en la tablet ella revisa y elige **Acepto** (con firma), **Corregir** o **Rechazo**. Si se va sin firmar, a los 15 minutos le llega el enlace por WhatsApp. **La sastre no recibe el arreglo hasta que la clienta acepte** (cláusula SÉPTIMA). Si corrige o rechaza, ajusta la ficha y guárdala: se le pide aceptarla de nuevo.',
   '**Paso 2 · Registrar el arreglo:** en **Operaciones › Adaptaciones y confección**, la lista **📏 Medidas aceptadas por la clienta, sin arreglo** trae el contrato con el trabajo ya escrito: toca **Crear arreglo**, elige **quién lo hace**, el costo y las fotos. La sastre ve la ficha firmada en su portal (**erp.ambarcouture.com/proveedor › Mis arreglos**; su acceso lo crea la líder o el franquiciado en Adaptaciones, bloque **🔑 Acceso de la sastre al portal**: escribe su correo si falta, toca **Crear acceso** y compártele el usuario y la contraseña temporal) y marca **Recibido**, **Esta medida no se puede** (te llega el aviso en la tarjeta: consúltalo con la clienta antes de que corte) o **Terminado** con cómo quedó cada medida.',
   '**Paso 3 · Recibir el arreglo:** cuando vuelva, compara **medida por medida** en la tarjeta (✅ coincide / ❌ no coincide). Si algo no quedó, toca **↩️ Devolver a la sastre** y escribe qué falta: se reabre sin costo y queda contado. Si quedó bien, márcalo **recibido**. El costo es obligatorio (0 si lo hizo la sede) y queda pendiente en **Pagos a proveedores**.',
   '**Paso 4 · Prueba final (obligatoria):** la clienta recibe un recordatorio por WhatsApp el día antes de la cita de medidas y de la prueba final. Verifica talla, largo y detalles y toca ✅ **Asistió**. Si no vino, toca ✗ **No asistió** con el motivo: ese mismo día le llega un WhatsApp para reagendar antes de la entrega y, si no la hace, asume el riesgo del ajuste.',
   '**Paso 5 · Fechas con tiempo:** lo ideal es medidas unos **7 días antes** del evento, prueba final unos **3 días antes** y entrega **1 o 2 días antes**. Si dejas menos de 3 días entre medidas y prueba, o la prueba el mismo día de la entrega, el ERP te avisa (no bloquea).',
   '**Paso 6 · Entrega:** en el acta la clienta marca la **conformidad** antes de firmar: «me probé la prenda y la recibo conforme» o, si no hizo la prueba final, «recibo sin haberme probado y acepto el ajuste según mis medidas aceptadas». Sin esa casilla no puede firmar.',
   '**Quién lo hace (3 formas):** **la asesora en la tienda** (botón **Hecho en tienda** › «Lo hizo la asesora», $0, va en su sueldo) · **la persona que se paga por día** (**Hecho en tienda** › «persona por día»; su día se paga con **Registrar jornada por día** en Pagos a proveedores) · **un externo** (Editar › quién lo hace, Enviar, Recibir con foto y costo). Ver el instructivo «Adaptaciones y confección».',
   '**Ojo:** no se paga sastrería por la caja sin registrarla en Adaptaciones y confección; si se hace, sale en Novedades contables.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Ficha de medidas (vestido y clienta) aceptada con firma','Arreglo creado desde la ficha, con fotos y fecha','Arreglo revisado medida por medida al recibir','Prueba final registrada (Asistió o No asistió)','Conformidad marcada en el acta de entrega']}]),
 P('pa-entrega','📦 Protocolo 5 · Entrega y depósito','El vestido sale paz y salvo, revisado y con depósito.',<PackageCheck className="w-5 h-5"/>,'entrega',[
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Paz y salvo:** verifica que el contrato tenga **saldo y multas en cero**.',
   '**Paso 2 · Depósito:** registra cada pago del depósito en **Depósitos › Pago de depósito** (paso a paso abajo). El ERP **solo deja entregar** con el depósito **pagado completo** (estado «Pagado – pendiente de devolución»).',
   '**Paso 3 · Revisar con la clienta:** revisa el vestido con ella y toma **fotos** del estado y de los accesorios.',
   '**Paso 4 · Registrar la entrega:** registra la entrega en el ERP. En **🧩 Piezas que deben salir con el vestido** marca **cada pieza** (mangas, moño, guantes, collar…) mientras la empacas frente a la clienta. Si una no va, escribe por qué. **Sin marcar todas, el ERP no deja entregar**, y la clienta firma «La recibo con: …».',
   '**Paso 5 · Fecha de devolución:** recuérdale a la clienta la fecha en que debe devolverlo.']},
  {type:'steps',title:'💰 Paso a paso: registrar un depósito recibido',items:[
   '**Paso 1 · Menú:** en el menú de la izquierda (☰ en el celular) toca **DEPÓSITOS Y DEVOLUCIONES**. Se abre la pantalla **«Depósitos y devoluciones»**.',
   '**Paso 2 · Buscar el contrato:** baja hasta la tabla de contratos. En el buscador **«Cliente, documento o contrato»** escribe el nombre de la clienta, su cédula o el número del contrato (ej.: VILL-2026-0245).',
   '**Paso 3 · Filtrar (opcional):** usa la lista **«Todas las sedes disponibles»** para ver solo tu sede y la lista **«Todos los depósitos»** para ver, por ejemplo, solo los que están en «Pendiente de pago».',
   '**Paso 4 · Abrir el registro:** en la fila del contrato, columna **Gestión**, toca **«+ Pago de depósito»**. Se abre la ventana **«Pago de depósito · falta $…»**.',
   '**Si el botón dice «Adjuntar comprobante»:** el contrato tiene un depósito anterior sin soporte. Súbelo primero; después aparece «Pago de depósito».',
   '**Si el botón está gris:** el depósito pactado ya está completo o está en $0. Para subir el valor pactado toca **Más ▾ › «Modificar valor»** (solo si tienes ese permiso) o pídeselo a administración. Si se olvidó al crear el contrato, la líder o el franquiciado lo ponen en **Editar contrato** aunque la caja de ese día ya esté cerrada (el pactado no mueve la caja); nunca puede quedar por debajo de lo ya pagado.',
   '**Bajar el depósito pactado (caso especial):** solo lo autoriza la **asesora líder de la sede** (en Pereira también el franquiciado) o administración, con **Modificar valor** y el motivo. Las demás asesoras no pueden bajarlo; si una clienta lo pide, avisa a tu líder.',
   '**Entregar sin depósito (caso especial):** si a la clienta no se le pidió depósito, administración o contabilidad deja el depósito en **0** con **Más ▾ › Modificar valor** y luego **Más ▾ › Entregar sin depósito**, con el motivo en el mismo formulario. Desde ahí la entrega no pide depósito.',
   '**Paso 5 · Monto recibido (COP):** escribe lo que la clienta te pagó **en este momento**. El sistema no deja poner más de lo que falta.',
   '**Paso 6 · Fecha de recepción:** elige el día en que **realmente** recibiste el dinero (no el día en que lo registras).',
   '**Paso 7 · Método:** elige **Efectivo**, **Transferencia**, **Tarjeta** u **Otro**.',
   '**Paso 8 · Cuenta o caja:** en **«Cuenta o caja de la sede donde se movió el dinero»** elige la cuenta bancaria, Nequi, datáfono o la caja de la sede donde entró. Es obligatoria.',
   '**Paso 9 · Observaciones (opcional):** escribe algo útil, por ejemplo «primer pago» o «pago completo».',
   '**Paso 10 · Comprobante:** en **«Comprobante obligatorio»** toca y sube el pantallazo de la transferencia, el voucher del datáfono o la foto del recibo firmado (PDF, JPG o PNG, máximo 10 MB).',
   '**Paso 11 · Guardar:** toca **«Registrar depósito recibido»**. Espera a que deje de decir «Registrando…» y salga el mensaje de confirmación arriba. No cierres antes.',
   '**Paso 12 · Pagos por partes:** si la clienta paga en varias partes, repite los pasos 4 a 11 **por cada pago**, cada uno con su fecha, método, cuenta y comprobante. También puedes tocar **«Historial»** y abajo **«Registrar dinero adicional»**. Cada pago queda guardado y saca su propio recibo; no se borra el anterior.',
   '**Paso 13 · Consultar cuánto ha pagado:** en la tabla mira **Depósito pactado / pagado** (abajo dice «Pagado: $… · falta $…»), **Devuelto / descuento**, **Disponible** (lo que queda por devolver) y **Estado** (Pendiente de pago, Pago parcial, Pagado – pendiente de devolución o Devuelto).',
   '**Paso 14 · Ver el detalle:** toca **«Historial»** en la fila del contrato. Abajo sale **«Historial de depósitos y devoluciones»** con cada pago (fecha, valor, método) y el botón **«Ver comprobante»**, más los totales **Pactado, Pagado, Estado y Disponible**.',
   '**Paso 15 · Verificar en Siigo (Contabilidad):** entra a **CIERRES DE CAJA**, pestaña **«Cuadre con Siigo»**. Elige la **Sede** y las fechas **Desde / Hasta** del día del pago y busca el contrato: la columna **Siigo** debe mostrar el depósito. El recibo se envía unos 10 a 15 minutos después de guardar. Si sale algo en **Novedad**, también aparece en **Novedades contables** para resolverlo.']},
  {type:'steps',title:'📝 Depósito que ya se devolvió (registrar después)',items:[
   '**Paso 1 · Abrir el contrato:** menú **DEPÓSITOS Y DEVOLUCIONES** y busca el contrato por número o nombre de la clienta. El vestido debe figurar **devuelto**.',
   '**Paso 2 · Primero el ingreso:** si en **Depósito pactado / pagado** ya dice pagado completo, pasa al paso 3. Si falta, toca **Pago de depósito** con valor, medio, cuenta, la **fecha real** en que pagó (hoy o una fecha pasada) y el comprobante.',
   '**Paso 3 · Aprobar la devolución:** toca **Aprobar devolución del depósito** y, si hubo daños, escribe el descuento y su motivo.',
   '**Paso 4 · Si fue en efectivo:** toca **Registrar devolución en efectivo**, pon la **fecha real** de la devolución y adjunta el **recibo firmado** por la clienta. Se puede devolver en efectivo aunque el depósito haya entrado por transferencia; esa plata sale de la caja del día.',
   '**Paso 5 · Si fue por transferencia:** llena los datos del titular y guarda; luego, en la solicitud, toca **Pagar** con la **fecha real** de la transferencia y su comprobante.',
   '**Paso 6 · Confirmar:** marca que el vestido se recibió y guarda. Queda **Devuelto** y la salida entra en la caja de ese día.',
   '**Paso 7 · Si la caja de ese día ya está cerrada:** la líder la reabre, registra la devolución y la vuelve a cerrar con su conteo.',
   '**Paso 8 · Si el depósito figura pagado pero nunca entró a la caja:** envía a administración el contrato, la fecha, el medio y el comprobante; administración lo registra.']},
  {type:'warning',title:'⚠️ Depósitos',content:'El depósito **nunca** se registra en Caja como movimiento suelto ni como abono del contrato: **siempre** por **Depósitos y devoluciones › Pago de depósito**, para que quede en la caja con su cuenta y salga su recibo en Siigo.'},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Saldo en cero','Depósito pagado completo en «Pago de depósito»','Fotos del estado del vestido','Entrega registrada','Fecha de devolución recordada']},
  {type:'warning',title:'⚠️ Nunca',content:'**Nunca** entregues un vestido con saldo pendiente.'}]),
 P('pa-devolucion','🔄 Protocolo 6 · Devolución, lavandería y depósito','Recibir, revisar y devolver el depósito a tiempo.',<RotateCcw className="w-5 h-5"/>,'devolucion',[
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Recibir:** recibe el vestido y revísalo frente a las fotos de la entrega. En **Registrar devolución**, en **🧩 Piezas que deben volver con el vestido**, marca cada pieza que volvió. Si falta una, escribe qué pasó: queda en el contrato y, al devolver el depósito, el ERP propone solo el **descuento** por su valor de reposición.',
   '**Paso 2 · Daños o retraso:** en **Recibir devolución (Triage)** toma hasta 5 fotos (frente, espalda y de cerca cualquier mancha o roto) y, si quieres, un video corto de hasta 50 MB. Con **Sastrería** (daños) la foto es obligatoria. Quedan en la ficha del contrato junto a las fotos de la entrega para compararlas y sustentar un cobro o la retención del depósito. Si llegó tarde, la multa se calcula sola. Con dos vestidos en fechas distintas, la mora se cuenta desde la **última fecha** del contrato.',
   '**Paso 3 · Lavandería o arreglo:** al tocar **Recibir devolución (Triage)** el ERP crea sola la tarjeta en **Adaptaciones y confección › Por enviar**. Complétala ese mismo día: si lo hace un externo, **Editar** (quién lo hace) y **Enviar**; si se hizo en la tienda, **Hecho en tienda** (la asesora, sin costo, o la persona por día).',
   '**Paso 3b · Persona por día:** el día de la persona que lava o arregla en la tienda se registra con **Registrar jornada por día** (persona, día y valor) y se paga en **Pagos a proveedores**; en efectivo la salida de caja se crea sola. Nunca se paga por la caja.',
   '**Paso 4 · Aprobar la devolución:** con el vestido en la tienda, entra a **DEPÓSITOS Y DEVOLUCIONES**, busca el contrato y toca **Aprobar devolución**.',
   '**Paso 5 · Descuento:** si hay daños o faltantes, escribe el **descuento (retención)** y su motivo. Lo retenido no se devuelve: va a Siigo como **Ingreso por daños**. Si la sede no tiene en Siigo el servicio de arreglo, el ERP lo crea solo (código ARREGLO1); si sale el aviso, basta con tocar **Reintentar**.',
   '**Paso 5b · No canceles para cerrar:** una solicitud de devolución **no se cancela** porque «ya se devolvió» o «se realizó el pago»: se toma y se registra el pago con su fecha y comprobante. Si después se decide descontar o retener, primero crea una **nueva solicitud con el descuento y su motivo** (puede ser devolver $0 y descontar todo) y luego cancela la anterior. El ERP no deja cancelar de otra forma.',
   '**Paso 6 · Cómo se devuelve:** elige el método y **desde qué cuenta** se devuelve, y completa los datos bancarios de la clienta si es por transferencia.',
   '**Paso 7 · Pagar:** devuelve el depósito en máximo **8 días** con su soporte. Pon la **fecha real** en que salió el dinero (hoy o una fecha pasada); si ese día de caja ya está cerrado, el ERP te pide reabrirlo con administración. El estado pasa a **Devuelto**.',
   '**Paso 8 · Finalizar:** finaliza el contrato.',
   '**Pre XV y evento con el mismo vestido:** si regresa del Pre XV y el evento es otro día, **no finalices**. Lávalo y toca **Listo para el evento**. La clienta decide si deja el depósito hasta el evento o pide que se le devuelva, todo o una parte (Pasos 4 a 7). Si se le devolvió, al salir para el evento el ERP pide pagar de nuevo solo lo que falta. El contrato se finaliza cuando vuelve del evento.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Revisado contra las fotos de entrega','Daños o multa registrados','Enviado a lavandería/arreglo','Depósito devuelto en 8 días con soporte','Contrato finalizado']}]),
 P('pa-caja','💵 Protocolo 7 · Caja del día','Todo lo que entra y sale, registrado y cerrado cada día.',<Wallet className="w-5 h-5"/>,'caja',[
  {type:'intro',title:'🎯 Para qué',content:'Que cada peso que entra o sale de la tienda quede registrado el mismo día, con su soporte, y que administración pueda saber desde lejos cuánto hay en cada caja.'},
  {type:'warning',title:'⛔ Bloqueos por novedades (desde el 5 de enero de 2027)',content:'La venta nunca se bloquea: contratos, abonos, citas e IA siguen igual. Lo que se frena es la acción ligada a la novedad, y el ERP dice en pantalla qué resolver: **1)** con un día anterior a ayer sin cerrar, no deja **cerrar la caja** de otro día ni registrar **gastos o salidas**: los días se cierran en orden, empezando por el más antiguo; **2)** con un pago de contrato **sin soporte** de hace más de 2 días, no deja registrar gastos hasta adjuntarlo; **3)** con un **préstamo de vestido vencido**, la sede no puede pedir otro préstamo hasta devolverlo en Traslados; **4)** un contrato con **saldo pendiente** no se puede finalizar. En una emergencia, administración puede **pausar los bloqueos** de la sede hasta 72 horas con un motivo (Configuración › Sedes), y queda en el historial.'},
  {type:'steps',title:'📝 Registrar un abono',items:[
   '**Paso 1 · Cuándo:** registra el abono **en el momento en que lo recibes**, nunca después.',
   '**Paso 2 · Abrir el contrato:** búscalo en **Inicio** y toca **Registrar Abono**.',
   '**Paso 3 · Monto y medio:** escribe el **monto** y elige el **medio de pago**. Si es **transferencia o tarjeta**, elige también **¿A qué cuenta llegó?** (obligatorio): así el recibo llega a Siigo con su banco al cerrar la caja y no sale «Sin cuenta». **Nunca** uses «Otro».',
   '**Paso 4 · Fecha del pago:** elige el día en que la clienta pagó (hoy o una fecha pasada; si esa caja ya está cerrada, primero se reabre). El **número de recibo lo pone Siigo**: no se escribe.',
   '**Paso 5 · Soporte:** sube el pantallazo de la transferencia, el voucher del datáfono o la foto del recibo firmado. Sin soporte no deja guardar.',
   '**Paso 6 · Guardar:** el abono **entra solo a la caja del día**, se envía solo a Siigo y a la clienta le llega su recibo por WhatsApp. **No lo vuelvas a escribir en Cierres de caja.**',
   '**Nota:** los abonos que administración trae desde **Siigo** (con su factura o recibo) ya tienen soporte y no salen en «Abonos sin soporte».']},
  {type:'steps',title:'📝 Depósitos, correcciones y gastos',items:[
   '**Depósito:** entra a la caja **solo** con **Depósitos › Pago de depósito**, con la cuenta o caja donde llegó (Protocolo 5). Nada se registra solo al firmar ni al entregar. En efectivo va **hasta $300.000**; por encima, por transferencia o datáfono.',
   '**Abono con la fecha equivocada:** abre el abono (desde el contrato) y toca **Cambiar fecha**; escribe el día real y el motivo. El ERP lo mueve con su registro en la caja; si alguno de los dos días está cerrado, primero se reabre.',
   '**Depósitos o devoluciones sin pasar a caja:** si en **Cierres de caja** sale el aviso amarillo **«depósitos o devoluciones sin pasar a caja»**, ábrelo: si el día está abierto toca **Pasar a la caja**; si está cerrado toca **Ir al día**, reábrelo, pásalo y vuelve a cerrar. Si cambias la fecha, el valor o el medio de un depósito en **Depósitos › Editar**, su registro en la caja se mueve solo.',
   '**Corregir el medio de pago de un abono:** en **Cierres de caja**, con la caja del día abierta, **edita el movimiento** (medio y cuenta). El ERP lo corrige también en Siigo. El campo «Métodos de pago» del contrato es solo informativo.',
   '**Gasto · Paso 1:** en **Cierres de caja** registra el gasto como **egreso** con su comprobante.',
   '**Gasto · Paso 2:** toca el botón **Siigo** del gasto y elige tipo de documento, NIT del proveedor y **cuenta contable** (buscar o «Ver todas»). Llega a Siigo al cerrar la caja.',
   '**Otro ingreso:** debe decir de dónde viene el dinero.',
   '**Pago de la nómina:** no se escribe a mano: contabilidad lo registra en **Recursos humanos › Nómina › Registrar pago** y entra solo a la caja de cada sede como **Nómina / anticipos**. Los anticipos y bonos del día a día sí se registran en la caja con esa categoría y se cruzan en la nómina.',
   '**Asistencia (todas):** cada persona marca su **entrada** y su **salida** en **Menú › MARCAR MI ASISTENCIA** desde su propio celular vinculado y dentro de la sede (o escaneando el QR de la entrada). La hora la pone el sistema. Si olvidó marcar, la líder lo corrige en **Control de asistencia** con el motivo.',
   '**Incapacidades, vacaciones y permisos:** la asesora los pide desde **MARCAR MI ASISTENCIA › Permisos y vacaciones** (y entrega a su líder el soporte de la incapacidad el mismo día); la líder los aprueba en **Control de asistencia › Por aprobar** y quedan en **Vacaciones e incapacidades**. Las licencias no remuneradas se descuentan solas en la nómina.',
   '**Qué categoría usar (el ERP no deja guardar si no va por su ruta):** consignaciones a cualquier cuenta → **Consignación a banco** eligiendo la cuenta (si no está en la lista, administración la autoriza) · devoluciones de depósito → **Depósitos y devoluciones › Aprobar devolución**, nunca como egreso · bonos, dominicales, sueldos y anticipos → **Nómina / anticipos** · efectivo que se le entrega a la contadora → **Entrega de efectivo a contadora**, con el comprobante firmado · abonos → desde el contrato · depósitos → **Depósitos › Pago de depósito**. **Otro egreso** solo con comprobante y descripción clara.']},
  {type:'warning · sastrería, arreglos y lavandería → **Adaptaciones y confección** y se pagan en **Pagos a proveedores** (en efectivo la salida entra sola a la caja)',title:'⏳ Hasta el 10 de diciembre: la líder hace lo contable de su sede',content:'Mientras nos ponemos al día, la **asesora líder** puede, **solo en su sede**: registrar gastos y pagos fijos, pasar gastos a Siigo, resolver las **Novedades contables** («Ya lo hice en Siigo»), corregir abonos y depósitos en días ya cerrados, **cambiar el valor o la categoría** de un movimiento de caja, **condonar multas**, registrar **devoluciones históricas por desistimiento** y **aprobar anulaciones de abonos que pidió otra persona** (nunca las suyas). Todo queda con su nombre y lo revisa administración cada noche. El 11 de diciembre vuelve solo a contabilidad.'},
  {type:'warning',title:'📍 Pereira: aprueba el franquiciado',content:'En **Pereira** todo lo contable de la sede (anulaciones de abonos, novedades contables, correcciones en días cerrados, valor o categoría de movimientos de caja, multas, desistimientos y devoluciones de depósito por transferencia) lo aprueba el **franquiciado**, no contabilidad general.'},
  {type:'steps',title:'📝 Novedades contables (administración, contabilidad y franquiciado)',items:[
   '**Paso 1 · Abrir:** en **Inicio** o en **Cierres de caja** abre el recuadro **Novedades contables**.',
   '**Paso 2 · Elegir el grupo:** toca el tipo de novedad: contratos sin factura en Siigo, facturas con valor distinto, **facturas de Siigo por corregir**, documentos con error, acciones pendientes en Siigo, abonos sin medio o cuenta, cajas sin cerrar, cierres con diferencia o **contratos en borrador**.',
   '**Paso 3 · Ver quién resuelve:** cada novedad dice si la resuelve la Sede, Contabilidad o Administración.',
   '**Paso 4 · Resolver:** toca **Ir a resolver**: te lleva al contrato o a la caja exacta.',
   '**Paso 5 · Facturas de Siigo por corregir:** el contrato cambió de valor, vestido, fechas o forma de pago después de facturar y Siigo no dejó editarla. Corrígela a mano en Siigo, verifica el saldo y toca **Ya lo hice en Siigo**.',
   '**Paso 6 · Lo hecho en Siigo:** cuando Contabilidad anula o ajusta algo directamente en Siigo, toca **Ya lo hice en Siigo** para que salga de la lista.',
   '**Paso 6c · Posible duplicado:** si una novedad dice **«Posible duplicado: en Siigo ya existe …»**, el ERP no lo envió porque ya hay en Siigo un documento hecho a mano del mismo cliente, por el mismo valor y con fecha cercana. Si es el mismo, toca **Ya está en Siigo** y escribe ese número; si es otro movimiento, toca **Enviar igual**. Regla: lo que se registre a mano en Siigo, se liga en el ERP con **Ya está en Siigo**.',
   '**Paso 6b · Reintentar:** en un **Documento con error en Siigo**, cuando ya corregiste la causa, toca **Reintentar** en la misma novedad: el ERP lo vuelve a enviar en unos minutos. Lo puede hacer la sede, el franquiciado o contabilidad.',
   '**Paso 7 · Ya está en Siigo:** si un documento con error ya estaba registrado en Siigo, toca **Ya está en Siigo** y escribe su número (por ejemplo RC-1-246); no se vuelve a enviar.',
   '**Paso 7b · Cómo lo resuelvo:** cada novedad trae **Cómo lo resuelvo** con su paso a paso del manual. Si falta algo en **Facturación por sede**, **Ir a resolver** abre esa sede y, al guardar, el ERP reintenta solo. Si Siigo está caído, el ERP reintenta solo durante 3 días.',
   '**Paso 7c · Abono que ya está en Siigo:** en **Saldos con Siigo**, si Siigo tiene un pago que el ERP no, toca **Registrar abono de Siigo**: queda en el contrato con su número de Siigo y no se vuelve a enviar.',
   '**Paso 6b · Marcar revisada (administración o contabilidad):** una diferencia de caja explicada, un depósito o desistimiento antiguo ya resuelto por fuera, un valor distinto reportado o un contrato facturado antes de Siigo: toca **Marcar revisada** y escribe qué se revisó. Sale de la lista y queda en el historial. Las diferencias de caja de $1.000 o menos (monedas) no salen.',
   '**Abono sin recibo en Siigo:** el abono es de un contrato cuya factura se hizo a mano en Siigo y el ERP no la encontró (cédula o número de factura distinto). Contabilidad la vincula en **Facturación por sede › Facturas hechas a mano** (o la hace) y el recibo sale solo. Si la factura tiene el número escrito en el contrato, el ERP la vincula sola al llegar el abono.',
   '**Borradores:** la sede los firma o los cierra; los que están sin factura, sin abono, duplicados o con fecha imposible los revisa Contabilidad.']},
  {type:'steps',title:'🏦 Conciliación bancaria (contabilidad, cada mes)',items:[
   '**Paso 1 · Abrir:** entra a **Finanzas › Bancos y conciliación** y toca la tarjeta de la cuenta (cada una muestra lo pendiente y la fecha del último extracto).',
   '**Paso 2 · Extracto:** descarga el extracto del mes en la banca en línea en **CSV** y súbelo.',
   '**Paso 3 · Columnas:** confirma cuáles son las columnas de fecha, descripción y valor.',
   '**Paso 4 · Cruce automático:** el ERP cruza solo cada movimiento del banco con el del ERP (mismo valor, hasta 4 días de diferencia).',
   '**Paso 5 · Movimientos del banco sin cruzar:** crúzalos a mano o ignóralos con el motivo (ej.: comisión bancaria). Lo que quede sin cruzar más de 3 días sale en **Novedades contables**.',
   '**Paso 6 · Del ERP sin respaldo en el banco:** revisa la plata que el ERP dice que entró o salió y el banco no muestra.',
   '**Paso 7 · Cuenta de depósitos:** compara su saldo con **Depósitos que deberían estar en custodia**.']},
  {type:'steps',title:'📊 Estado de resultados (administración, contabilidad y sedes)',items:[
   '**Paso 1 · Abrir:** entra a **Finanzas y contabilidad › Salidas de dinero › Estado de resultados**.',
   '**Paso 2 · Fechas:** elige el periodo (por defecto, el mes en curso).',
   '**Paso 3 · Leer por sede:** mira **Ingresos**, **Gastos**, **Utilidad** y **Margen**. Toca una sede para ver el detalle por concepto.',
   '**Paso 4 · Punto de equilibrio:** abajo ves cuánto debe recibir cada sede para cubrir sus costos fijos, cuánto lleva, si al ritmo actual lo logra este mes y cuántos contratos necesita. En **Datos** toca tu sede: lo que dice **✗ Falta** se carga en Nómina, Pagos fijos o Gastos con el botón que aparece ahí.',
   '**Paso 5 · Fuente Siigo (administración y contabilidad):** cambia la **Fuente** a **Siigo (facturas y compras)** para ver lo facturado y las compras de Siigo desde abril.',
   '**Paso 6 · Trazabilidad de ventas:** con la fuente Siigo, abajo ves por sede lo vendido, los abonos del ERP, lo facturado y cobrado en Siigo y lo **sin rastro**. Toca la sede para revisar los contratos uno por uno.',
   '**Qué no cuenta:** depósitos en garantía, base de caja, consignaciones, dinero entre sedes o socios ni retiros de utilidades. Lo retenido de un depósito por daños sí cuenta como ingreso.',
   '**Para que la utilidad sea real:** toda sede registra **todos sus gastos** (arriendo, nómina, servicios, insumos) en Gastos o en Cierres de caja con su comprobante.','**Si un gasto quedó mal:** contabilidad toca **Editar** en la lista de Gastos, corrige y escribe el motivo; el egreso de la caja se corrige solo. Si ya pasó a Siigo, solo cambian descripción, a quién se pagó y comprobantes.']},
  {type:'steps',title:'📝 Cerrar la caja (todos los días)',items:[
   '**Paso 1 · Pendientes:** abre el recuadro **⚠️ Pendientes (N)** de Cierres de caja y resuelve lo que diga.',
   '**Paso 2 · Contar:** cuenta el cajón y escribe **cuántos billetes hay de cada valor** y el valor de las monedas; el sistema suma.',
   '**Paso 3 · Diferencia:** si hay diferencia, toca **¿Por qué no cuadra?**: el ERP dice qué la puede explicar y qué hacer. Corrige y vuelve a contar. Si sigue, escribe el motivo y sube la **foto de los billetes**.',
   '**Paso 4 · Cerrar:** toca **Cerrar caja**.',
   '**Paso 5 · Consignar:** hoy **no hay tope de efectivo** en el cajón. Cuando consignes efectivo al banco, regístralo como **Consignación a banco**, eligiendo **el banco donde se consignó** y con el comprobante, para que el cajón cuadre.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Abonos registrados en el contrato con soporte, en el momento','No escribí abonos a mano en la caja','Gastos con comprobante y su cuenta contable','Conteo por billetes al cerrar','Diferencias explicadas con foto','Consignación si pasé el tope de efectivo','Pendientes de la sede en cero']},
  {type:'warning',title:'⚠️ Nunca',content:'**Nunca** recibas dinero sin registrarlo en el contrato. **Nunca** anules un abono para corregirlo sin motivo: la anulación la aprueba administración. **Nunca** dejes la caja sin cerrar: la revisión de cada noche le avisa a administración.'}]),
 P('pa-inventario','👗 Protocolo 8 · Inventario','Cada vestido con código, talla, fotos y estilo.',<Shirt className="w-5 h-5"/>,'inventario',[
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Código:** usa **referencia-talla** (ej.: 1046-S, 1046-M) cuando hay varias tallas del mismo modelo.',
   '**Paso 2 · Datos:** escribe talla, color, tipo y precio de alquiler.',
   '**Paso 3 · Fotos:** sube las **3 fotos**: frente, espalda y detalle.',
   '**Paso 4 · Estilo y tela:** la IA los llena desde la foto de frente (silueta, corpiño, escote, mangas, detalles y tela). Revísalos y corrígelos si no coinciden: con eso la IA de WhatsApp recomienda vestidos.',
   '**Paso 5 · Piezas que van con el vestido:** en **Editar vestido** marca cada pieza suelta (mangas desmontables, moño, guantes, collar, capa, cola, cancán, tocado, cinturón, estola, aretes u **Otra**) y su **valor de reposición**. Si no lleva ninguna, marca **«No lleva piezas sueltas»**. El filtro **«Sin piezas revisadas»** muestra los que faltan. Las piezas salen en el contrato, en el acta de entrega y en la etiqueta QR.',
   '**Página web:** los catálogos de XV Años de **ambarcouture.com** (Villavicencio, Bogotá, Barranquilla y Pereira) salen del ERP. Si cambias el precio, la foto o el color aquí, la página se actualiza sola en unos 10 a 20 minutos. El vestido aparece si es de XV Años, tiene foto y precio de alquiler, y está marcado para alquilar. **Revisa los ceros del precio:** lo ve la clienta. No se edita nada en WordPress.',
   '**Paso 4b · Revisar la marca:** al lado de cada artículo sale **✓ Completo** (verde) o **✗ Falta** (rojo) con lo que le falta. Complétalo hasta que quede en ✓: con ✗ no se puede incluir en contratos. **Recomendado** (gris) es el estilo o el precio de venta: no bloquea, pero llénalo.',
   '**Paso 5 · Cambio de sede:** usa **Traslados**.',
   '**Paso 6 · Daño o venta:** actualiza su estado.',
   '**Paso 7 · Rotación:** en **Inventario › Rotación** ves cuánto ha producido cada vestido; filtra por sede y por tipo.',
   '**Paso 7b · Vestidos comprados:** cuando llegan vestidos nuevos, la sede los crea en **Inventario › Nuevo vestido**; administración o contabilidad registra la compra (proveedor, documento, pago y costo de cada uno) en **Inventario › Compras de vestidos**. El costo no lo ven las sedes.',
   '**Paso 8 · Toma física (cada mes):** en **Inventario › Toma física** inicia la toma, marca cada vestido por su código y ciérrala. Los que no aparecen quedan como faltantes en Novedades contables hasta encontrarlos.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Código con talla','Fotos completas','Estilo revisado','Estado y sede al día']}]),
 P('pa-seguimiento','💛 Protocolo 9 · Seguimiento, reseñas y aliados','Las que no cerraron vuelven; las felices nos recomiendan.',<HeartHandshake className="w-5 h-5"/>,null,[
  {type:'steps',title:'📝 Cómo se hace',items:[
   '**Paso 1 · Seguimientos del día:** en **Primeras visitas › Seguimientos** haz los que corresponden a hoy (máximo 5 toques por clienta).',
   '**Paso 2 · Registrar el resultado:** anota qué pasó en cada uno (agendó, pidió precios, no contestó, desistió…).',
   '**Paso 3 · No llamar a las cerradas:** cada mañana el ERP cierra solo las clientas cuyo **evento ya pasó** o que **ya firmaron contrato**.',
   '**Paso 4 · Encuesta y reseña:** marca **Asistió** apenas atiendas (vitrina, cita en tienda o virtual): 3 horas después el ERP le pregunta por WhatsApp cómo la atendieron (después de las 8 p. m. va a las 10 a. m.) y luego le pide la **reseña** en Google. Con contrato, la encuesta va 1 a 3 días después del **evento**. Máximo una encuesta cada 30 días por clienta. Revisa tu resultado en **Puntaje Ámbar › Satisfacción**.',
   '**Paso 5 · Aliados:** invita a fotógrafos, maquilladoras y organizadores a ser **aliados**: traen clientas sin pagar publicidad.']},
  {type:'checklist',title:'✅ Lista de chequeo',items:['Seguimientos del día hechos','Toda atención marcada como Asistió (para que llegue la encuesta)','Un aliado nuevo contactado esta semana']}]),
];

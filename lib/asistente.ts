import type {SupabaseClient} from '@supabase/supabase-js';
import type Anthropic from '@anthropic-ai/sdk';
import {aiClient} from './ai-usage';
import {generateBlockedRanges} from './availability';

/** Asistente Ámbar (orden del dueño, 01/01/2027): the floating helper of the ERP. It answers doubts with the manual, reads data
 *  (6 queries) and prepares actions (6) that run only after the person confirms, always with HER session: the same RPCs, rules and
 *  permissions as the ERP buttons. The AI (the cheapest model, one short call) only reads the sentence; data and checks are the ERP's. */

export const CONSULTAS=['vestidos_quietos','saldo','citas','caja','pendientes','vestido'] as const;
export const ACCIONES=['abono','gasto','corregir_movimiento','corregir_deposito','anular','llamada'] as const;
export type Accion=typeof ACCIONES[number];
export const MEDIOS=['Efectivo','Transferencia','Tarjeta','Otro'] as const;
export const CATEGORIAS_GASTO=['Gasto operativo','Transporte','Compras e insumos','Nómina / anticipos','Consignación a banco','Otro egreso'] as const;
const RESULTADOS_LLAMADA=['Contestó y viene','No contestó','Pide otra hora','No viene'] as const;

export type Intencion={tipo:'duda'|'consulta'|'accion'|'fuera';intent:string;contrato:string;cliente:string;valor:number;medio:string;fecha:string;vestido:string;recibo:string;motivo:string;categoria:string;descripcion:string;resultado:string};
export type Campo={k:string;label:string;tipo:'numero'|'fecha'|'texto'|'motivo'|'opcion'|'soporte'|'comprobante';valor?:string;opciones?:{v:string;l:string}[];requerido?:boolean;ayuda?:string};
export type Tarjeta={accion:Accion;titulo:string;resumen:string[];campos:Campo[];datos:Record<string,unknown>;boton:string;aviso?:string};
export type Respuesta={texto:string;tabla?:{cols:string[];filas:string[][]};enlace?:{href:string;label:string};tarjeta?:Tarjeta;sugerencias?:string[];ensenar?:string;duda?:boolean};
export type Perfil={id:string;sede_id:string|null;sede:string|null;admin:boolean};

const money=(n:unknown)=>`$${Math.round(Number(n)||0).toLocaleString('es-CO')}`;
const hoyBog=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const masDias=(f:string,n:number)=>{const d=new Date(f+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const fechaCorta=(f:string|null|undefined)=>f?new Date(String(f).slice(0,10)+'T12:00:00Z').toLocaleDateString('es-CO',{day:'numeric',month:'short',timeZone:'UTC'}):'—';
const uuidEn=(ruta:string)=>/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(ruta)?.[0]||null;

// ── 1. Understanding the sentence (one call to the cheapest model, JSON) ──────────────────────────────────────────────────────
const SCHEMA={type:'object',additionalProperties:false,required:['tipo','intent','contrato','cliente','valor','medio','fecha','vestido','recibo','motivo','categoria','descripcion','resultado'],properties:{
 tipo:{type:'string',enum:['duda','consulta','accion','fuera']},
 intent:{type:'string',enum:[...CONSULTAS,...ACCIONES,'ninguna']},
 contrato:{type:'string'},cliente:{type:'string'},valor:{type:'number'},medio:{type:'string',enum:[...MEDIOS,'']},fecha:{type:'string'},
 vestido:{type:'string'},recibo:{type:'string'},motivo:{type:'string'},categoria:{type:'string',enum:[...CATEGORIAS_GASTO,'']},descripcion:{type:'string'},
 resultado:{type:'string',enum:[...RESULTADOS_LLAMADA,'']}}};
const SISTEMA=[
 'Clasificas lo que una asesora de Ámbar Couture (alquiler de vestidos de XV, gala y novia) le pide al asistente del ERP. No respondes: solo extraes datos en JSON.',
 'tipo «duda»: pregunta CÓMO se hace algo en el ERP o una política («¿cómo devuelvo un depósito?», «¿qué hago si…?»). intent «ninguna».',
 'tipo «consulta» (quiere VER datos): vestidos_quietos (vestidos que no se han movido / no salen / sin alquilar), saldo (cuánto debe o pagó un contrato, factura o clienta), citas (citas de hoy o mañana, quién viene, quién no ha confirmado), caja (cómo va la caja, por qué no cuadra, qué falta para cerrar), pendientes (mi bandeja, qué tengo pendiente), vestido (si un vestido está libre para una fecha o dónde está).',
 'tipo «accion» (quiere que se HAGA algo): abono (registrar un abono o pago a un contrato o factura), gasto (registrar un gasto o egreso de caja), corregir_movimiento (cambiar fecha, medio de pago, cuenta o valor de un movimiento o abono ya registrado), corregir_deposito (cambiar el valor del depósito de garantía de un contrato), anular (anular un recibo, abono o movimiento de caja mal hecho o duplicado), llamada (registrar el resultado de la llamada a una clienta con cita).',
 'tipo «fuera»: otra cosa del ERP que no está en esas listas (intent «ninguna»). Saludo o tema ajeno: «duda».',
 'Campos (vacío "" o 0 si no lo dijo): contrato = número de contrato o de factura tal cual lo dijo (ej. «BOG-2026-0012», «1534», «FV-1-1534»); cliente = nombre de la clienta; valor = número en pesos sin puntos («200 mil» = 200000); medio = Efectivo/Transferencia/Tarjeta/Otro (Nequi o Daviplata = Transferencia; datáfono = Tarjeta); fecha = AAAA-MM-DD (hoy, ayer o «el 22» resueltos con la fecha de hoy); vestido = código del vestido; recibo = número de recibo como lo dijo (ej. «214», «RC-1-214»); motivo = por qué (anulación o corrección); categoria = la de gasto que mejor calce; descripcion = en qué se gastó; resultado = resultado de la llamada.'
].join('\n');

export async function interpretar(texto:string,contexto:string):Promise<Intencion>{
 const r=await aiClient('asistente_erp',{timeout:30000,maxRetries:1}).messages.create({model:'claude-haiku-5-5',max_tokens:400,output_config:{effort:'low',format:{type:'json_schema',schema:SCHEMA}},
  system:[{type:'text',text:SISTEMA,cache_control:{type:'ephemeral',ttl:'1h'}}],
  messages:[{role:'user',content:`Hoy es ${hoyBog()} (Colombia). Pantalla abierta: ${contexto||'—'}.\nLo que escribió: «${texto.slice(0,500)}»`}]});
 const b=r.content.find((x):x is Anthropic.TextBlock=>x.type==='text');
 if(r.stop_reason!=='end_turn'||!b)return {tipo:'duda',intent:'ninguna',contrato:'',cliente:'',valor:0,medio:'',fecha:'',vestido:'',recibo:'',motivo:'',categoria:'',descripcion:'',resultado:''};
 return JSON.parse(b.text) as Intencion;
}

// ── Shared lookups (always with the person's session: RLS keeps her to her sede) ───────────────────────────────────────────
type Contrato={id:string;numero_contrato:string;numero_factura:string|null;cliente_nombre:string;sede_id:string;valor_total:number;anticipo:number;saldo:number;valor_deposito:number|null;fecha_evento:string|null;estado:string};
const CAMPOS_CONTRATO='id,numero_contrato,numero_factura,cliente_nombre,sede_id,valor_total,anticipo,saldo,valor_deposito,fecha_evento,estado';
async function buscarContratos(db:SupabaseClient,i:Intencion,ruta:string,perfil:Perfil):Promise<Contrato[]>{
 const id=uuidEn(ruta);
 if(id&&!i.contrato&&!i.cliente){const {data}=await db.from('contratos').select(CAMPOS_CONTRATO).eq('id',id).maybeSingle();if(data)return [data as Contrato];}
 const t=(i.contrato||'').trim().replace(/[%_,]/g,'');
 let q=db.from('contratos').select(CAMPOS_CONTRATO).not('estado','in','(anulado,cancelado)').order('created_at',{ascending:false}).limit(6);
 if(t){const num=t.replace(/\D/g,'');q=q.or(/[a-z]/i.test(t)&&t.includes('-')&&!/^fv/i.test(t)?`numero_contrato.ilike.%${t}%`:`numero_contrato.ilike.%${t}%,numero_factura.ilike.%${num||t}`);}
 else if(i.cliente.trim().length>=3)q=q.ilike('cliente_nombre',`%${i.cliente.trim().replace(/[%_,]/g,'')}%`);
 else return [];
 if(!perfil.admin&&perfil.sede_id)q=q.eq('sede_id',perfil.sede_id);
 const {data}=await q;return (data||[]) as Contrato[];
}
const elegirContrato=(lista:Contrato[],que:string):Respuesta=>({texto:`Encontré ${lista.length} contratos. ¿Cuál es? Escríbeme el número exacto:`,
 tabla:{cols:['Contrato','Factura','Clienta','Evento'],filas:lista.map(c=>[c.numero_contrato,c.numero_factura||'—',c.cliente_nombre,fechaCorta(c.fecha_evento)])},sugerencias:lista.slice(0,3).map(c=>`${que} ${c.numero_contrato}`)});
const sinContrato=(que:string):Respuesta=>({texto:`No encontré el contrato en tu sede. Escríbeme el número de contrato (ej. BOG-2027-0012) o de factura, o el nombre de la clienta, para ${que}.`});

// ── 2. Queries ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function consultar(db:SupabaseClient,i:Intencion,ruta:string,perfil:Perfil):Promise<Respuesta>{
 const hoy=hoyBog();
 if(i.intent==='vestidos_quietos'){
  const {data,error}=await db.rpc('rotacion_vestidos');if(error)return {texto:'No pude leer la rotación de vestidos.'};
  const rows=((data||[]) as {codigo:string;nombre:string;clasificacion:string|null;sede:string;estado:string;veces_90d:number|null;proximos:number|null;dias_sin_alquiler:number|null}[])
   .filter(r=>(!perfil.sede||r.sede===perfil.sede||perfil.admin&&!perfil.sede)&&String(r.estado).toLowerCase()==='disponible'&&!Number(r.veces_90d)&&!Number(r.proximos));
  rows.sort((a,b)=>(b.dias_sin_alquiler??99999)-(a.dias_sin_alquiler??99999));
  return {texto:`En ${perfil.sede||'las sedes'} hay **${rows.length} vestidos disponibles que no han salido en 90 días** ni tienen contratos próximos. Los que llevan más tiempo quietos:`,
   tabla:{cols:['Código','Vestido','Tipo','Sin salir'],filas:rows.slice(0,8).map(r=>[String(r.codigo).trim(),r.nombre,r.clasificacion||'—',r.dias_sin_alquiler==null?'nunca ha salido':`${r.dias_sin_alquiler} días`])},
   enlace:{href:'/admin/inventory',label:'Ver la lista completa en Inventario › Rotación'},ensenar:'La próxima vez: Inventario › pestaña Rotación.'};
 }
 if(i.intent==='saldo'){
  const lista=await buscarContratos(db,i,ruta,perfil);
  if(!lista.length)return sinContrato('ver su saldo');
  if(lista.length>1)return elegirContrato(lista,'¿Cuánto debe');
  const c=lista[0],{data:pagos}=await db.from('pagos').select('valor_pagado,fecha_pago,medio_pago').eq('contrato_id',c.id).is('anulado_at',null).order('fecha_pago');
  return {texto:`**${c.numero_contrato}** · ${c.cliente_nombre}${c.numero_factura?` · factura ${c.numero_factura}`:''} · evento ${fechaCorta(c.fecha_evento)}\nValor ${money(c.valor_total)} · pagado ${money(c.anticipo)} · **saldo ${money(c.saldo)}**${c.valor_deposito?` · depósito ${money(c.valor_deposito)}`:''}`,
   tabla:(pagos||[]).length?{cols:['Fecha','Abono','Medio'],filas:(pagos||[]).map(p=>[fechaCorta(p.fecha_pago),money(p.valor_pagado),String(p.medio_pago||'—')])}:undefined,
   enlace:{href:`/dashboard/pago/${c.id}`,label:'Abrir los pagos del contrato'},sugerencias:Number(c.saldo)>0?[`Registrar un abono a ${c.numero_contrato}`]:[]};
 }
 if(i.intent==='citas'){
  let q=db.from('primeras_citas').select('cliente_nombre,fecha,hora,estado,modalidad,anuncio_id').gte('fecha',hoy).lte('fecha',masDias(hoy,1)).in('estado',['agendada','confirmada']).order('fecha').order('hora');
  if(perfil.sede_id&&!perfil.admin)q=q.eq('sede_id',perfil.sede_id);
  const {data}=await q;const rows=(data||[]) as {cliente_nombre:string;fecha:string;hora:string;estado:string;modalidad:string;anuncio_id:string|null}[];
  const sin=rows.filter(r=>r.estado==='agendada').length;
  return {texto:rows.length?`Tienes **${rows.length} citas** hoy y mañana; **${sin} sin confirmar**.`:'No tienes citas para hoy ni mañana.',
   tabla:rows.length?{cols:['Día','Hora','Clienta','Estado'],filas:rows.map(r=>[r.fecha===hoy?'Hoy':'Mañana',String(r.hora).slice(0,5),`${r.cliente_nombre}${r.anuncio_id?' · anuncio':''}${r.modalidad==='virtual'?' · virtual':''}`,r.estado==='confirmada'?'✅ Confirmada':'⏳ Sin confirmar'])}:undefined,
   enlace:sin?{href:'/dashboard/primeras-citas#llamar',label:'Llamar a las que no han confirmado'}:undefined,ensenar:'La próxima vez: Primeras visitas › 📞 Por llamar.'};
 }
 if(i.intent==='caja'){
  if(!perfil.sede_id)return {texto:'Dime de qué sede quieres ver la caja: el asistente revisa la caja de tu sede.'};
  const fecha=/^\d{4}-\d{2}-\d{2}$/.test(i.fecha)?i.fecha:hoy;
  const [{data:dia,error},{data:pend}]=await Promise.all([db.rpc('caja_dia',{p_sede:perfil.sede_id,p_fecha:fecha}),db.rpc('caja_pendientes',{p_sede:perfil.sede_id})]);
  if(error||!dia)return {texto:'No pude leer esa caja.'};
  const d=dia as {cierre:{esperado:number;contado:number;diferencia:number;reabierto_at:string|null}|null;totales:{ingresos_efectivo:number;egresos_efectivo:number;ingresos:number;egresos:number};saldo_inicial:number;movimientos:{id:string;tipo:string;medio:string;valor:number;cuenta_id:string|null;anulado_at:string|null;contrato_id:string|null;numero_contrato:string|null;descripcion:string;categoria:string;comprobante_path:string|null;soportes:unknown[]}[];pagos_sin_soporte:unknown[]};
  const vivos=d.movimientos.filter(m=>!m.anulado_at),hallazgos:string[]=[];
  const vistos=new Map<string,number>();for(const m of vivos){const k=`${m.tipo}|${m.valor}|${m.contrato_id||m.descripcion}`;vistos.set(k,(vistos.get(k)||0)+1);}
  for(const [k,n] of vistos)if(n>1){const [tipo,valor,ref]=k.split('|');const m=vivos.find(x=>`${x.tipo}|${x.valor}|${x.contrato_id||x.descripcion}`===k);hallazgos.push(`**Posible duplicado:** ${n} ${tipo}s de ${money(valor)} ${m?.numero_contrato?`del contrato ${m.numero_contrato}`:`(«${ref.slice(0,40)}»)`}. Si se registró dos veces, pídeme anular uno.`);}
  for(const m of vivos)if(m.medio!=='Efectivo'&&!m.cuenta_id)hallazgos.push(`**Sin cuenta:** ${m.tipo} de ${money(m.valor)} por ${m.medio} (${m.numero_contrato||m.descripcion}). Dime a qué cuenta llegó y lo corrijo.`);
  for(const m of vivos)if(m.tipo==='egreso'&&!m.comprobante_path&&!(m.soportes||[]).length)hallazgos.push(`**Sin comprobante:** egreso de ${money(m.valor)} («${m.descripcion.slice(0,40)}»).`);
  if((d.pagos_sin_soporte||[]).length)hallazgos.push(`**${d.pagos_sin_soporte.length} abono(s) sin soporte** ese día.`);
  const efectivo=Number(d.saldo_inicial)+Number(d.totales.ingresos_efectivo)-Number(d.totales.egresos_efectivo);
  const cierre=d.cierre&&!d.cierre.reabierto_at?d.cierre:null;
  const cab=cierre?`La caja del ${fechaCorta(fecha)} está **cerrada**: esperado ${money(cierre.esperado)}, contado ${money(cierre.contado)}, diferencia **${money(cierre.diferencia)}**.`
   :`La caja del ${fechaCorta(fecha)} está **abierta**. Efectivo que debería haber: **${money(efectivo)}** (base ${money(d.saldo_inicial)} + entradas ${money(d.totales.ingresos_efectivo)} − salidas ${money(d.totales.egresos_efectivo)}).`;
  const otros=((pend||[]) as {texto:string}[]).map(p=>p.texto).slice(0,4);
  return {texto:`${cab}\n${hallazgos.length?`Revisé los ${vivos.length} movimientos y encontré:\n- ${hallazgos.slice(0,6).join('\n- ')}`:`Revisé los ${vivos.length} movimientos: no veo duplicados, movimientos sin cuenta ni egresos sin comprobante. Si el efectivo no cuadra, vuelve a contar los billetes y revisa si algún pago en efectivo quedó registrado como transferencia.`}${otros.length?`\n\nPendientes de la caja de tu sede:\n- ${otros.join('\n- ')}`:''}`,
   enlace:{href:`/dashboard/caja?fecha=${fecha}`,label:'Abrir esa caja'},ensenar:'La próxima vez: Cierres de caja › el día › revisa la lista de movimientos.'};
 }
 if(i.intent==='pendientes'){
  const {data}=await db.rpc('mis_pendientes');const items=((data as {items?:{titulo:string;detalle:string|null;estado:string;vence_at:string}[]}|null)?.items)||[];
  return {texto:items.length?`Tienes **${items.length} pendientes** en Mi bandeja:`:'No tienes pendientes en Mi bandeja. ✅',
   tabla:items.length?{cols:['','Pendiente','Detalle'],filas:items.slice(0,10).map(x=>[x.estado==='rojo'?'🔴':x.estado==='amarillo'?'🟡':'🟢',x.titulo,x.detalle||''])}:undefined,
   enlace:items.length?{href:'/dashboard/mi-bandeja',label:'Abrir Mi bandeja'}:undefined};
 }
 if(i.intent==='vestido'){
  const cod=i.vestido.trim().replace(/[%_,]/g,'');if(!cod)return {texto:'Dime el código del vestido (ej. 1390) y, si quieres, la fecha del evento.'};
  let q=db.from('vestidos').select('id,codigo,nombre,estado,sede_actual_id,sedes:sede_actual_id(nombre)').ilike('codigo',`${cod}%`).eq('archivado',false).limit(5);
  if(perfil.sede_id&&!perfil.admin)q=q.eq('sede_actual_id',perfil.sede_id);
  const {data:vs}=await q;const v=((vs||[]) as unknown as {id:string;codigo:string;nombre:string;estado:string;sedes:{nombre:string}|null}[])[0];
  if(!v)return {texto:`No encontré el vestido ${cod} en tu sede.`,enlace:{href:'/disponibilidad',label:'Buscar en Agenda de vestidos'}};
  const [{data:items},{data:otras}]=await Promise.all([
   db.from('contrato_items_vestidos').select('vestido_id,contratos(id,numero_contrato,cliente_nombre,estado,anticipo,fecha_evento,tipo_evento,fecha_pre_xv,fechas_bloqueo_especial,bloqueo_especial_fecha,bloqueo_especial_vestido_id)').eq('vestido_id',v.id),
   db.rpc('disponibilidad_contratos_vestido',{p_vestido:v.id})]);
  const vistos=new Set(((items||[]) as unknown as {contratos:{id:string}|null}[]).map(x=>x.contratos?.id));
  const bloques=generateBlockedRanges([...(items||[]),...((Array.isArray(otras)?otras:[]) as {id:string}[]).filter(c=>!vistos.has(c.id)).map(c=>({vestido_id:v.id,contratos:c}))]);
  const futuros=bloques.filter(b=>b.end.getTime()>=Date.now());
  let texto=`**${String(v.codigo).trim()} · ${v.nombre}** · ${v.sedes?.nombre||'—'} · ${v.estado}.`;
  if(/^\d{4}-\d{2}-\d{2}$/.test(i.fecha)){const dia=new Date(i.fecha+'T12:00:00'),choque=futuros.find(b=>b.start<=dia&&dia<=b.end);
   texto+=choque?`\n❌ **No está libre el ${fechaCorta(i.fecha)}:** lo tiene el contrato ${choque.contractNumber} (${choque.type}, ${fechaCorta(choque.eventDate.toISOString())}).`:`\n✅ **Está libre el ${fechaCorta(i.fecha)}** (se cuentan los días de entrega y lavado).`;}
  return {texto,tabla:futuros.length?{cols:['Contrato','Tipo','Fecha','Ocupado'],filas:futuros.slice(0,6).map(b=>[b.contractNumber||'—',b.type,fechaCorta(b.eventDate.toISOString()),`${fechaCorta(b.start.toISOString())} – ${fechaCorta(b.end.toISOString())}`])}:undefined,
   enlace:{href:'/disponibilidad',label:'Ver en Agenda de vestidos'},ensenar:'La próxima vez: Agenda de vestidos › busca el código.'};
 }
 return {texto:'No entendí qué quieres consultar.'};
}

// ── 3. Actions: the card (nothing runs yet) ────────────────────────────────────────────────────────────────────────────────
type Mov={id:string;fecha:string;tipo:string;medio:string;valor:number;categoria:string;descripcion:string;cuenta_id:string|null;sede_id:string;contrato_id:string|null;origen:string|null;origen_id:string|null};
// Accounts and movements are read through caja_dia (the tables have no direct read access): the same data the cash screen shows.
type DiaCaja={cuentas:{id:string;nombre:string;tipo:string;activo:boolean;solo_depositos:boolean;sede_id:string|null}[];movimientos:{id:string;tipo:string;medio:string;valor:number;categoria:string;descripcion:string;cuenta_id:string|null;contrato_id:string|null;numero_contrato:string|null;origen:string|null;pago_id:string|null;anulado_at:string|null}[]};
async function diaCaja(db:SupabaseClient,sede:string,fecha:string){const {data}=await db.rpc('caja_dia',{p_sede:sede,p_fecha:fecha});return (data as DiaCaja|null)||null;}
async function cuentasSede(db:SupabaseClient,sede:string){
 const d=await diaCaja(db,sede,hoyBog());
 return (d?.cuentas||[]).filter(c=>c.activo&&!c.solo_depositos&&c.tipo!=='efectivo'&&(c.sede_id===null||c.sede_id===sede)).map(c=>({v:c.id,l:c.nombre}));
}
const campoMedio=(v:string):Campo=>({k:'medio',label:'Medio de pago',tipo:'opcion',valor:v||'',opciones:MEDIOS.map(m=>({v:m,l:m})),requerido:true});
const campoMotivo=(v:string,ayuda:string):Campo=>({k:'motivo',label:'Motivo (obligatorio)',tipo:'motivo',valor:v||'',requerido:true,ayuda});

async function movimientosCandidatos(db:SupabaseClient,i:Intencion,ruta:string,perfil:Perfil):Promise<Mov[]>{
 const enDia=async(sede:string,fecha:string,filtro:(m:DiaCaja['movimientos'][number])=>boolean)=>{const d=await diaCaja(db,sede,fecha);
  return (d?.movimientos||[]).filter(m=>!m.anulado_at&&filtro(m)).map(m=>({...m,fecha,sede_id:sede,origen_id:m.pago_id}) as Mov);};
 // Payments (abonos): by Siigo receipt number, or by contract and value; then their movement in the cash of the payment day.
 let pagos:{id:string;fecha_pago:string;contrato_id:string;sede:string}[]=[];
 if(i.recibo.trim()){const n=i.recibo.replace(/\D/g,'');
  let q=db.from('siigo_documentos').select('origen_id,sede_id').ilike('siigo_numero',`%-${n}`).in('tipo',['recibo_caja','anticipo']).limit(5);
  if(perfil.sede_id&&!perfil.admin)q=q.eq('sede_id',perfil.sede_id);
  const {data:docs}=await q;const ids=((docs||[]) as {origen_id:string|null}[]).map(d=>d.origen_id).filter(Boolean) as string[];
  if(ids.length){const {data}=await db.from('pagos').select('id,fecha_pago,contrato_id,contratos(sede_id)').in('id',ids).is('anulado_at',null);
   pagos=((data||[]) as unknown as {id:string;fecha_pago:string;contrato_id:string;contratos:{sede_id:string}|null}[]).map(p=>({id:p.id,fecha_pago:p.fecha_pago,contrato_id:p.contrato_id,sede:p.contratos?.sede_id||''}));}
 }
 const cs=!pagos.length&&(i.contrato||i.cliente||uuidEn(ruta))?await buscarContratos(db,i,ruta,perfil):[];
 if(cs.length&&cs.length<=3){let q=db.from('pagos').select('id,fecha_pago,contrato_id,valor_pagado').in('contrato_id',cs.map(c=>c.id)).is('anulado_at',null).order('fecha_pago',{ascending:false}).limit(8);
  if(i.valor>0)q=q.eq('valor_pagado',i.valor);
  const {data}=await q;const sedes=new Map(cs.map(c=>[c.id,c.sede_id]));
  pagos=((data||[]) as {id:string;fecha_pago:string;contrato_id:string}[]).filter(p=>!/^\d{4}-\d{2}-\d{2}$/.test(i.fecha)||String(p.fecha_pago).slice(0,10)===i.fecha).map(p=>({...p,sede:sedes.get(p.contrato_id)||''}));}
 if(pagos.length){const out:Mov[]=[];
  for(const p of pagos.slice(0,5)){const f=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date(p.fecha_pago));out.push(...await enDia(p.sede,f,m=>m.pago_id===p.id));}
  if(out.length)return out;}
 // Other movements (gastos, egresos): need the day and, better, the value.
 if(perfil.sede_id&&/^\d{4}-\d{2}-\d{2}$/.test(i.fecha))return enDia(perfil.sede_id,i.fecha,m=>!(i.valor>0)||Number(m.valor)===i.valor);
 return [];
}
const elegirMovimiento=(movs:Mov[],que:string):Respuesta=>({texto:`Encontré ${movs.length} movimientos. ¿Cuál quieres ${que}? Dime la fecha y el valor exactos:`,
 tabla:{cols:['Fecha','Tipo','Valor','Medio','Detalle'],filas:movs.map(m=>[fechaCorta(m.fecha),m.tipo,money(m.valor),m.medio,m.descripcion.slice(0,40)])}});

export async function prepararAccion(db:SupabaseClient,i:Intencion,ruta:string,perfil:Perfil):Promise<Respuesta>{
 const hoy=hoyBog(),fecha=/^\d{4}-\d{2}-\d{2}$/.test(i.fecha)?i.fecha:hoy;
 if(i.intent==='abono'){
  const lista=await buscarContratos(db,i,ruta,perfil);
  if(!lista.length)return sinContrato('registrar el abono');
  if(lista.length>1)return elegirContrato(lista,'Registrar abono a');
  const c=lista[0];
  if(Number(c.saldo)<=0)return {texto:`El contrato ${c.numero_contrato} no tiene saldo pendiente (pagado ${money(c.anticipo)} de ${money(c.valor_total)}). Si es el depósito de garantía, se registra aparte en el contrato.`,enlace:{href:`/dashboard/pago/${c.id}`,label:'Abrir los pagos del contrato'}};
  const cuentas=await cuentasSede(db,c.sede_id);
  return {texto:'Revisa y confirma:',tarjeta:{accion:'abono',titulo:`Abono a ${c.numero_contrato}`,resumen:[`${c.cliente_nombre}${c.numero_factura?` · factura ${c.numero_factura}`:''}`,`Saldo actual ${money(c.saldo)}`],
   campos:[{k:'valor',label:'Valor del abono',tipo:'numero',valor:i.valor?String(i.valor):'',requerido:true,ayuda:`Máximo ${money(c.saldo)}`},campoMedio(i.medio),
    ...(cuentas.length?[{k:'cuenta',label:'Cuenta donde llegó (transferencia o tarjeta)',tipo:'opcion' as const,opciones:cuentas}]:[]),
    {k:'fecha',label:'Fecha del pago',tipo:'fecha',valor:fecha,requerido:true},{k:'soportes',label:'Soporte (foto o PDF)',tipo:'soporte',requerido:true,ayuda:'Pantallazo del pago, voucher o recibo.'}],
   datos:{contrato:c.id,sede:c.sede_id,saldo:Number(c.saldo)},boton:'Registrar abono'},ensenar:`La próxima vez: Contratos › ${c.numero_contrato} › Registrar abono.`};
 }
 if(i.intent==='gasto'){
  if(!perfil.sede_id)return {texto:'El gasto se registra en la caja de tu sede; tu usuario no tiene sede asignada.'};
  const cuentas=await cuentasSede(db,perfil.sede_id);
  return {texto:'Revisa y confirma:',tarjeta:{accion:'gasto',titulo:`Gasto de caja · ${perfil.sede||''}`,resumen:[],
   campos:[{k:'valor',label:'Valor',tipo:'numero',valor:i.valor?String(i.valor):'',requerido:true},{k:'categoria',label:'Categoría',tipo:'opcion',valor:i.categoria||'Gasto operativo',opciones:CATEGORIAS_GASTO.map(x=>({v:x,l:x})),requerido:true},
    {k:'descripcion',label:'En qué se gastó',tipo:'texto',valor:i.descripcion||'',requerido:true},campoMedio(i.medio||'Efectivo'),
    ...(cuentas.length?[{k:'cuenta',label:'Cuenta de donde salió (si no es efectivo)',tipo:'opcion' as const,opciones:cuentas}]:[]),
    {k:'fecha',label:'Fecha',tipo:'fecha',valor:fecha,requerido:true},{k:'comprobante',label:'Comprobante (foto o PDF)',tipo:'comprobante',requerido:true}],
   datos:{sede:perfil.sede_id},boton:'Registrar gasto'},ensenar:'La próxima vez: Cierres de caja › el día › Registrar movimiento.'};
 }
 if(i.intent==='corregir_movimiento'||i.intent==='anular'){
  const movs=await movimientosCandidatos(db,i,ruta,perfil),que=i.intent==='anular'?'anular':'corregir';
  if(!movs.length)return {texto:'No encontré ese movimiento en tu sede. Dime el número del recibo o el contrato y el valor del abono; si es un gasto, dime la fecha y el valor.'};
  if(movs.length>1)return elegirMovimiento(movs,que);
  const m=movs[0],resumen=[`${m.tipo==='ingreso'?'Ingreso':'Egreso'} de ${money(m.valor)} · ${m.medio} · ${fechaCorta(m.fecha)}`,m.descripcion];
  if(i.intent==='anular'){
   const pago=m.origen==='pago'&&m.origen_id;
   return {texto:'Revisa y confirma:',tarjeta:{accion:'anular',titulo:pago?'Solicitar anulación del abono':'Anular movimiento de caja',resumen,
    campos:[campoMotivo(i.motivo,'Mínimo 10 letras. Ej.: «El abono se registró dos veces».')],datos:{movimiento:m.id,pago:pago||null},boton:pago?'Enviar solicitud de anulación':'Anular movimiento',
    aviso:pago?'Si ya está en Siigo, el recibo queda vivo allá: la contadora debe anularlo en Siigo. La solicitud la aprueba la líder contable o contabilidad (administración la anula de una vez).':'Queda tachado en la caja, con su motivo.'},
    ensenar:pago?'La próxima vez: Contratos › el contrato › Pagos › Anular.':'La próxima vez: Cierres de caja › el día › Anular en el movimiento.'};
  }
  const cuentas=await cuentasSede(db,m.sede_id);
  return {texto:'Cambia lo que esté mal y confirma:',tarjeta:{accion:'corregir_movimiento',titulo:'Corregir movimiento',resumen,
   campos:[{k:'fecha',label:'Fecha',tipo:'fecha',valor:/^\d{4}-\d{2}-\d{2}$/.test(i.fecha)&&i.fecha!==m.fecha?i.fecha:m.fecha},campoMedio(i.medio||m.medio),
    ...(cuentas.length?[{k:'cuenta',label:'Cuenta (si no es efectivo)',tipo:'opcion' as const,valor:m.cuenta_id||'',opciones:cuentas}]:[]),
    {k:'valor',label:'Valor',tipo:'numero',valor:String(m.valor)},campoMotivo(i.motivo,'Por qué se corrige (mínimo 5 letras).')],
   datos:{movimiento:m.id,categoria:m.categoria,descripcion:m.descripcion},boton:'Guardar corrección',aviso:'Si la caja de ese día ya está cerrada, el ERP solo deja corregir a quien tiene ese permiso.'},
   ensenar:'La próxima vez: Cierres de caja › el día › Editar en el movimiento.'};
 }
 if(i.intent==='corregir_deposito'){
  const lista=await buscarContratos(db,i,ruta,perfil);
  if(!lista.length)return sinContrato('corregir el depósito');
  if(lista.length>1)return elegirContrato(lista,'Corregir el depósito de');
  const c=lista[0];
  return {texto:'Revisa y confirma:',tarjeta:{accion:'corregir_deposito',titulo:`Depósito de ${c.numero_contrato}`,resumen:[c.cliente_nombre,`Depósito actual ${money(c.valor_deposito)}`],
   campos:[{k:'valor',label:'Valor correcto del depósito',tipo:'numero',valor:i.valor?String(i.valor):'',requerido:true},campoMotivo(i.motivo,'Por qué cambia (mínimo 5 letras).')],
   datos:{contrato:c.id},boton:'Guardar depósito'},ensenar:'La próxima vez: Devoluciones de depósitos › el contrato › Corregir valor.'};
 }
 if(i.intent==='llamada'){
  const nombre=i.cliente.trim().replace(/[%_,]/g,'');if(nombre.length<3)return {texto:'¿A qué clienta llamaste? Dime su nombre.'};
  let q=db.from('primeras_citas').select('id,cliente_nombre,fecha,hora,estado').ilike('cliente_nombre',`%${nombre}%`).gte('fecha',hoy).in('estado',['agendada','confirmada']).order('fecha').limit(5);
  if(perfil.sede_id&&!perfil.admin)q=q.eq('sede_id',perfil.sede_id);
  const {data}=await q;const cs=(data||[]) as {id:string;cliente_nombre:string;fecha:string;hora:string}[];
  if(!cs.length)return {texto:`No encontré una cita próxima de «${nombre}» en tu sede.`,enlace:{href:'/dashboard/primeras-citas#llamar',label:'Ver Por llamar'}};
  if(cs.length>1)return {texto:'Hay varias citas con ese nombre. Dime el nombre completo:',tabla:{cols:['Clienta','Cita'],filas:cs.map(c=>[c.cliente_nombre,`${fechaCorta(c.fecha)} ${String(c.hora).slice(0,5)}`])}};
  const c=cs[0];
  return {texto:'Confirma el resultado:',tarjeta:{accion:'llamada',titulo:`Llamada a ${c.cliente_nombre}`,resumen:[`Cita ${fechaCorta(c.fecha)} ${String(c.hora).slice(0,5)}`],
   campos:[{k:'resultado',label:'Resultado',tipo:'opcion',valor:i.resultado||'',opciones:RESULTADOS_LLAMADA.map(x=>({v:x,l:x})),requerido:true}],datos:{cita:c.id},boton:'Registrar llamada',
   aviso:'«Contestó y viene» confirma la cita; «No viene» la cancela y libera el cupo.'},ensenar:'La próxima vez: Primeras visitas › 📞 Por llamar.'};
 }
 return {texto:'Todavía no sé hacer eso.'};
}

// ── 4. Actions: running them after the confirmation (same RPCs as the ERP buttons, with her session) ─────────────────────
export async function ejecutar(db:SupabaseClient,accion:Accion,datos:Record<string,unknown>,v:Record<string,unknown>):Promise<string>{
 const txt=(k:string)=>String(v[k]??'').trim(),num=(k:string)=>Number(String(v[k]??'').replace(/[^\d.]/g,''));
 const marca=' · con el Asistente Ámbar';
 if(accion==='abono'){
  const valor=num('valor');if(!(valor>0))throw Error('Escribe el valor del abono.');
  if(valor>Number(datos.saldo))throw Error(`El abono supera el saldo (${money(datos.saldo)}).`);
  const soportes=Array.isArray(v.soportes)?v.soportes:[];if(!soportes.length)throw Error('Adjunta el soporte del pago.');
  if(!MEDIOS.includes(txt('medio') as typeof MEDIOS[number]))throw Error('Elige el medio de pago.');
  if((txt('medio')==='Transferencia'||txt('medio')==='Tarjeta')&&!txt('cuenta'))throw Error('Elige la cuenta donde llegó el dinero.');
  const {error}=await db.rpc('registrar_abono_contrato',{p_contrato:datos.contrato,p_valor:valor,p_medio:txt('medio'),p_recibo:'',p_observaciones:`Abono registrado${marca}`,p_soportes:soportes,p_fecha:txt('fecha'),p_cuenta:txt('medio')==='Efectivo'?null:(txt('cuenta')||null)});
  if(error)throw Error(error.message);
  return `✅ Abono de ${money(valor)} registrado. El recibo se envía solo a Siigo.`;
 }
 if(accion==='gasto'){
  const valor=num('valor');if(!(valor>0))throw Error('Escribe el valor del gasto.');
  if(txt('descripcion').length<3)throw Error('Describe en qué se gastó.');
  if(!txt('comprobante'))throw Error('Adjunta el comprobante.');
  if(txt('medio')!=='Efectivo'&&!txt('cuenta'))throw Error('Elige la cuenta de donde salió el dinero.');
  const {error}=await db.rpc('registrar_movimiento_caja',{p_datos:{sede_id:datos.sede,fecha:txt('fecha'),tipo:'egreso',categoria:txt('categoria')||'Gasto operativo',medio:txt('medio')||'Efectivo',valor,descripcion:`${txt('descripcion')}${marca}`.slice(0,300),comprobante_path:txt('comprobante'),cuenta_id:txt('medio')==='Efectivo'?null:(txt('cuenta')||null)}});
  if(error)throw Error(error.message);
  return `✅ Gasto de ${money(valor)} registrado en la caja del ${fechaCorta(txt('fecha'))}.`;
 }
 if(accion==='corregir_movimiento'){
  const motivo=txt('motivo');if(motivo.length<5)throw Error('Escribe el motivo (mínimo 5 letras).');
  const medio=txt('medio');if(medio!=='Efectivo'&&!txt('cuenta'))throw Error('Elige la cuenta.');
  const {error}=await db.rpc('editar_movimiento_caja',{p_id:datos.movimiento,p_datos:{medio,cuenta_id:medio==='Efectivo'?null:(txt('cuenta')||null),valor:num('valor'),categoria:datos.categoria,descripcion:datos.descripcion,fecha:txt('fecha')},p_motivo:`${motivo}${marca}`});
  if(error)throw Error(error.message);
  return '✅ Movimiento corregido. El cambio queda en el historial de la caja.';
 }
 if(accion==='corregir_deposito'){
  const valor=num('valor'),motivo=txt('motivo');if(!(valor>=0)||!txt('valor'))throw Error('Escribe el valor del depósito.');if(motivo.length<5)throw Error('Escribe el motivo.');
  const {error}=await db.rpc('editar_monto_deposito',{p_contrato:datos.contrato,p_monto:valor,p_motivo:`${motivo}${marca}`});
  if(error)throw Error(error.message);
  return `✅ Depósito corregido a ${money(valor)}.`;
 }
 if(accion==='anular'){
  const motivo=txt('motivo');if(motivo.length<10)throw Error('El motivo debe tener al menos 10 letras.');
  if(datos.pago){const {data,error}=await db.rpc('anular_pago_contrato',{p_pago:datos.pago,p_motivo:`${motivo}${marca}`});if(error)throw Error(error.message);
   const r=data as {ok?:boolean;solicitud?:boolean;mensaje?:string}|null;
   return r?.ok?'✅ Abono anulado. Si ya estaba en Siigo, avísale a la contadora para anular el recibo allá.':`✅ ${r?.mensaje||'Solicitud de anulación enviada.'} La aprueba la líder contable o contabilidad.`;}
  const {error}=await db.rpc('anular_movimiento_caja',{p_id:datos.movimiento,p_motivo:`${motivo}${marca}`});if(error)throw Error(error.message);
  return '✅ Movimiento anulado. Queda tachado en la caja con su motivo.';
 }
 if(accion==='llamada'){
  if(!RESULTADOS_LLAMADA.includes(txt('resultado') as typeof RESULTADOS_LLAMADA[number]))throw Error('Elige el resultado.');
  const {error}=await db.rpc('registrar_llamada_confirmacion',{p_id:datos.cita,p_resultado:txt('resultado')});if(error)throw Error(error.message);
  return `✅ Llamada registrada: ${txt('resultado')}.`;
 }
 throw Error('Acción no válida.');
}

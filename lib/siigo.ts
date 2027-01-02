import type {SupabaseClient} from '@supabase/supabase-js';

/** Siigo API per store (credentials in Configuración › Facturación por sede). The ERP is the only place where people work: this module
 *  turns each queued ERP document (public.siigo_documentos) into its Siigo document. Rental = the dress code (service), sale = code + V
 *  (product), as each store's Siigo already has them; a missing product or customer is created first. */
type Value=Record<string,any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type SiigoCred={sede_id:string;sede:string;usuario_api:string;access_key:string;partner_id:string;parametros:Params};
export type Params={envio_activo?:boolean;tipo_factura_defecto?:'electronica'|'ingreso';vendedor?:number;grupo_inventario?:number;
 documentos?:{factura_electronica?:number;factura_ingreso?:number;recibo_caja?:number;nota_credito?:number;nota_credito_electronica?:number;comprobante_devolucion?:number;comprobante_interno?:number;gasto?:number;compra?:number;soporte?:number};
 formas_pago?:Record<string,number>;cuentas?:Record<string,string>;ciudad?:{state_code:string;city_code:string};
 /** Partner name → cédula (loans) and the store's own NIT for internal journals. */
 socios?:Record<string,string>;tercero_defecto?:string;
 /** Pilot: a higher value goes into the same invoice even if it has cash receipts (they are taken off and created again). */
 adicional_misma_factura?:boolean;
 /** Pilot: a deposit return without an advance receipt in Siigo creates it from the contract's deposit data. */
 anticipo_faltante?:boolean};
const API='https://api.siigo.com';
const CITY:Record<string,{state_code:string;city_code:string}>={villavicencio:{state_code:'50',city_code:'50001'},'bogotá':{state_code:'11',city_code:'11001'},bogota:{state_code:'11',city_code:'11001'},
 pereira:{state_code:'66',city_code:'66001'},barranquilla:{state_code:'08',city_code:'08001'}};
const tokens=new Map<string,{token:string;at:number}>();

export class SiigoError extends Error{constructor(msg:string,public status=0,public body:unknown=null){super(msg);}}
/** Siigo down (5xx, timeout or no connection): retried without spending attempts for 3 days. */
const caidaSiigo=(e:unknown)=>e instanceof SiigoError?e.status>=500:e instanceof Error&&/timeout|aborted|fetch failed|ECONN|socket/i.test(`${e.name} ${e.message}`);
// Siigo answers some endpoints with «Errors/Code/Message» and others (purchases) with «errors/code/message»: both are read.
const errorText=(d:Value)=>{const e=(d?.Errors||d?.errors||[]) as Value[];return e.length?e.map(x=>[x.Code||x.code,x.Message||x.message,(x.Params||x.params)?.join?.(', ')].filter(Boolean).join(': ')).join(' · '):String(d?.Message||d?.message||'')};

export async function siigoToken(c:SiigoCred){
 const hit=tokens.get(c.sede_id);if(hit&&Date.now()-hit.at<20*3600000)return hit.token;
 const r=await fetch(`${API}/auth`,{method:'POST',headers:{'Content-Type':'application/json','Partner-Id':c.partner_id},body:JSON.stringify({username:c.usuario_api,access_key:c.access_key}),signal:AbortSignal.timeout(20000)});
 const d=await r.json().catch(()=>({})) as Value;
 if(!r.ok||!d.access_token)throw new SiigoError(`Siigo no aceptó las credenciales de ${c.sede}: ${errorText(d)||r.status}`,r.status,d);
 tokens.set(c.sede_id,{token:d.access_token,at:Date.now()});return String(d.access_token);
}
export async function siigo(c:SiigoCred,path:string,init:{method?:string;body?:unknown}={}){
 const r=await fetch(`${API}${path}`,{method:init.method||'GET',headers:{'Content-Type':'application/json','Partner-Id':c.partner_id,Authorization:`Bearer ${await siigoToken(c)}`},
  body:init.body===undefined?undefined:JSON.stringify(init.body),signal:AbortSignal.timeout(40000)});
 if(r.status===401)tokens.delete(c.sede_id);
 const d=await r.json().catch(()=>({})) as Value;
 if(!r.ok)throw new SiigoError(errorText(d)||`Siigo respondió ${r.status}`,r.status,d);
 return d;
}
/** All pages of a Siigo list (products: ~3.000 per store). */
export async function siigoAll(c:SiigoCred,path:string,max=60){
 const out:Value[]=[];
 for(let page=1;page<=max;page++){const d=await siigo(c,`${path}${path.includes('?')?'&':'?'}page_size=100&page=${page}`);const rows=(d.results||[]) as Value[];out.push(...rows);if(rows.length<100)break;}
 return out;
}

const hoy=()=>new Date(Date.now()-5*3600000).toISOString().slice(0,10);
const fecha=(v:unknown)=>/^\d{4}-\d{2}-\d{2}/.test(String(v||''))?String(v).slice(0,10):hoy();
const ID_TYPE=(t:string)=>/nit/i.test(t)?'31':/c[eé]dula de extranjer|^ce$/i.test(t)?'22':/tarjeta|^ti$/i.test(t)?'12':/pasaporte|^pp$/i.test(t)?'41':'13';
const name2=(full:string)=>{const p=full.trim().split(/\s+/);return p.length>2?[p.slice(0,p.length-2).join(' '),p.slice(-2).join(' ')]:p.length===2?p:[p[0]||'Cliente','.'];};

/** Customer (or supplier) by identification; created when missing. */
async function ensureThird(c:SiigoCred,t:{documento:string;nombre:string;tipo_documento?:string;email?:string|null;telefono?:string|null;direccion?:string|null},type:'Customer'|'Supplier'){
 const id=String(t.documento||'').replace(/\D/g,'');
 if(id.length<5)throw new SiigoError('Falta la cédula o NIT del tercero.');
 const found=await siigo(c,`/v1/customers?identification=${id}`);
 if((found.results||[]).length)return id;
 const company=ID_TYPE(t.tipo_documento||'')==='31';
 const city=c.parametros.ciudad||CITY[c.sede.toLowerCase()]||CITY.villavicencio;
 const [first,last]=name2(t.nombre||'Cliente');
 await siigo(c,'/v1/customers',{method:'POST',body:{type,person_type:company?'Company':'Person',id_type:ID_TYPE(t.tipo_documento||''),identification:id,
  name:company?[t.nombre||'Proveedor']:[first,last],address:{address:(t.direccion||'Sin dirección').slice(0,100),city:{country_code:'Co',...city}},
  ...(t.telefono?{phones:[{number:String(t.telefono).replace(/\D/g,'').slice(-10)}]}:{}),
  contacts:[{first_name:company?(t.nombre||'Proveedor').slice(0,50):first,last_name:company?'.':last,...(t.email?{email:t.email}:{})}]}});
 return id;
}

/** Product of a dress: rental = code (service), sale = code + V (product with stock). Uses the saved link, else the code, else creates it. */
async function ensureProduct(c:SiigoCred,db:SupabaseClient,v:Value,venta:boolean){
 const linked=venta?v.venta:v.alquiler,code=String(linked||`${String(v.codigo).trim()}${venta?'V':''}`).toUpperCase();
 const found=await siigo(c,`/v1/products?code=${encodeURIComponent(code)}`);
 if(!(found.results||[]).length){
  if(!c.parametros.grupo_inventario)throw new SiigoError('Falta elegir el grupo de inventario de Siigo en Facturación por sede.');
  await siigo(c,'/v1/products',{method:'POST',body:{code,name:`${code} ${String(v.nombre||'').toUpperCase()}${v.talla?` T.${v.talla}`:''}`.slice(0,100),account_group:c.parametros.grupo_inventario,
   type:venta?'Product':'Service',stock_control:venta,tax_classification:'Excluded',prices:[{currency_code:'COP',price_list:[{position:1,value:Number(v.precio)||0}]}]}});
 }
 if(!linked)await db.rpc('siigo_producto_vincular_servidor',{p_sede:c.sede_id,p_vestido:v.id,p_alquiler:venta?null:code,p_venta:venta?code:null,p_origen:'factura'});
 return code;
}

// Siigo product of a contract concept for this store: the one linked in Configuración, or one created here (code ERP###) and linked.
async function ensureConcepto(c:SiigoCred,db:SupabaseClient,cp:Value){
 const map=(cp.siigo_productos||{}) as Record<string,string>;if(map[c.sede_id])return map[c.sede_id];
 const code=`ERP${String(cp.codigo).padStart(3,'0')}`;
 const found=await siigo(c,`/v1/products?code=${encodeURIComponent(code)}`);
 if(!(found.results||[]).length){
  if(!c.parametros.grupo_inventario)throw new SiigoError('Falta elegir el grupo de inventario de Siigo en Facturación por sede.');
  await siigo(c,'/v1/products',{method:'POST',body:{code,name:String(cp.nombre).toUpperCase().slice(0,100),account_group:c.parametros.grupo_inventario,type:'Service',stock_control:false,tax_classification:'Excluded'}});
 }
 const {data:act}=await db.from('conceptos_contrato').select('siigo_productos').eq('id',cp.id).maybeSingle();
 await db.from('conceptos_contrato').update({siigo_productos:{...((act?.siigo_productos||{}) as Record<string,string>),[c.sede_id]:code},updated_at:new Date().toISOString()}).eq('id',cp.id);
 return code;
}

const formaPago=(c:SiigoCred,medio:string,cuenta:string|null)=>{
 const f=c.parametros.formas_pago||{};
 const id=(cuenta&&f[`cuenta:${cuenta}`])||(/efectivo/i.test(medio)?f.efectivo:f.transferencia)||f.transferencia||f.efectivo;
 if(!id)throw new SiigoError('Falta emparejar las formas de pago con Siigo en Facturación por sede.');
 return id;
};
const cuentaCaja=(c:SiigoCred,medio:string,cuenta:string|null)=>{
 const k=c.parametros.cuentas||{};const code=(cuenta&&k[`cuenta:${cuenta}`])||(/efectivo/i.test(medio)?k.efectivo:k.transferencia);
 if(!code)throw new SiigoError('Falta la cuenta contable de caja/banco en Facturación por sede.');return code;
};
const doc=(c:SiigoCred,k:keyof NonNullable<Params['documentos']>,label:string)=>{const id=c.parametros.documentos?.[k];if(!id)throw new SiigoError(`Falta elegir el tipo de documento «${label}» en Facturación por sede.`);return {id};};
/** «FV-2-756» → prefix FV-2, consecutive 756. */
/** Payments of a sale invoice: what was paid with its method and, for a sale with a balance (pilot), the rest on credit. */
const pagosVenta=(c:SiigoCred,d:Value,cuenta:string|null,total:number)=>{
 const pagado=Math.min(total,d.pagado==null?total:Number(d.pagado)),saldo=Math.round((total-pagado)*100)/100,credito=c.parametros.formas_pago?.credito;
 if(saldo>0&&!credito)throw new SiigoError('Falta la forma de pago «crédito / clientes nacionales» en Facturación por sede.');
 return [...(pagado>0?[{id:formaPago(c,String(d.medio||''),d.cuenta_id||cuenta),value:pagado,due_date:fecha(d.fecha)}]:[]),...(saldo>0?[{id:Number(credito),value:saldo,due_date:fecha(d.fecha)}]:[])];
};
const split=(name:string)=>{const m=/^(.*)-(\d+)$/.exec(String(name||''));return m?{prefix:m[1],consecutive:Number(m[2])}:null;};

/** Pilot (Params.adicional_misma_factura): Siigo does not edit an invoice with crossed cash receipts, so its receipts are taken off, the
 *  invoice is edited and the receipts are created again with the same date, value, payment form and note (Siigo gives them a new number,
 *  updated in the ERP). When nothing could be changed it returns {motivo} (the caller reports it; no additional invoice is made). */
async function editarConRecibos(c:SiigoCred,db:SupabaseClient,f:Value,inv:Value,body:Value):Promise<Value>{
 const s=split(String(f.numero||''));if(!s)return {motivo:`No se reconoce el número ${f.numero}.`};
 const cliente=String((inv.customer as Value)?.identification||'');
 const cruza=(it:Value)=>String(it.due?.prefix)===s.prefix&&Number(it.due?.consecutive)===s.consecutive;
 let vs:Value[];
 try{vs=(await siigoAll(c,`/v1/vouchers?created_start=${fecha(inv.date)}`,20)).filter(v=>v.type==='DebtPayment'&&String((v.customer as Value)?.identification||'')===cliente&&((v.items||[]) as Value[]).some(cruza));}catch(e){return {motivo:`No pude leer los recibos en Siigo: ${(e as Error).message}`};}
 if(!vs.length)return {motivo:`No encontré en Siigo los recibos cruzados con ${f.numero}.`};
 const planes=vs.map(v=>({v,b:{document:{id:Number((v.document as Value)?.id)},date:fecha(v.date),type:'DebtPayment',customer:{identification:cliente,branch_office:Number((v.customer as Value)?.branch_office)||0},
  items:((v.items||[]) as Value[]).map(it=>({due:{prefix:String(it.due?.prefix||''),consecutive:Number(it.due?.consecutive),quote:Number(it.due?.quote)||1,date:fecha(it.due?.date)},value:Number(it.value)})),
  payment:{id:Number((v.payment as Value)?.id),value:Number((v.payment as Value)?.value)},observations:String(v.observations||'')}}));
 if(planes.some(p=>!p.b.document.id||!p.b.payment.id||!(p.b.payment.value>0)||!p.b.items.length||p.b.items.some(it=>!it.due.prefix||!(it.value>0))))return {motivo:'Un recibo de Siigo no trae todos sus datos para volver a crearlo.'};
 const quitados:typeof planes=[];
 const reponer=async()=>{const out:Value[]=[];
  for(const p of quitados){let r:Value;
   try{r=await siigo(c,'/v1/vouchers',{method:'POST',body:p.b});}
   catch(e){throw new SiigoError(`Se retiró el recibo ${p.v.name} de ${f.numero} y Siigo no dejó crearlo de nuevo: la contadora debe crearlo igual (${(e as Error).message}).`,0,{recibo:p.v});}
   out.push({antes:String(p.v.name),ahora:String(r.name),id:String(r.id)});
   await db.from('siigo_documentos').update({siigo_id:String(r.id),siigo_numero:String(r.name),updated_at:new Date().toISOString()}).eq('tipo','recibo_caja').eq('siigo_numero',String(p.v.name));}
  return out;};
 try{for(const p of planes){await siigo(c,`/v1/vouchers/${p.v.id}`,{method:'DELETE'});quitados.push(p);}}
 catch(e){const rep=await reponer();return {motivo:`Siigo no dejó retirar los recibos: ${(e as Error).message}`,recibos_rehechos:rep};}
 let r:Value;
 try{r=await siigo(c,`/v1/invoices/${f.siigo_id}`,{method:'PUT',body});}catch(e){const rep=await reponer();return {motivo:`Siigo no dejó editar la factura sin recibos: ${(e as Error).message}`,recibos_rehechos:rep};}
 return {...r,recibos_rehechos:await reponer()};
}

/** A job taken again after an attempt whose answer never came back (siigo_tomar_servidor «retoma»): Siigo may already have the voucher.
 *  Looks for the same receipt (type, customer, value and text) created in the last 7 days, so it is reused instead of created twice. */
async function reciboYaEnSiigo(c:SiigoCred,tipo:'AdvancePayment'|'DebtPayment',cliente:string,valor:number,texto:string){
 const desde=new Date(Date.now()-5*3600000-7*86400000).toISOString().slice(0,10);
 const vs=await siigoAll(c,`/v1/vouchers?created_start=${desde}`,15);
 return vs.find(v=>v.type===tipo&&String((v.customer as Value)?.identification||'')===String(cliente)&&Math.abs(Number((v.payment as Value)?.value)-valor)<1&&String(v.observations||'').startsWith(texto))||null;
}

export type Job={retoma?:boolean;id:string;sede_id:string;tipo:string;datos:Value;intentos:number;contrato_id:string|null;cliente:Value|null;contrato:Value|null;factura:Value|null;cuenta_id:string|null};
export type Sent={siigoId:string|null;numero:string|null;respuesta:Value;esperar?:boolean;mensaje?:string};

/** Builds and sends one queued document. Returns what Siigo answered (or «esperar» when its invoice is not in Siigo yet). */
export async function sendJob(db:SupabaseClient,c:SiigoCred,j:Job):Promise<Sent>{
 const d=j.datos,obs=d.numero_contrato?`Contrato ${d.numero_contrato} · ERP Ámbar`:'ERP Ámbar';
 const noEfectivo=!/efectivo/i.test(String(d.medio||''));
 // Deposits do not go through the cash register: a deposit received or returned by transfer uses the deposits account («solo depósitos»)
 // when the store has it set up in Facturación por sede (Pereira has none: its own bank).
 if((j.tipo==='anticipo'||j.tipo==='devolucion_anticipo')&&!j.cuenta_id&&noEfectivo){
  const {data:dep}=await db.from('cuentas_dinero').select('id').eq('solo_depositos',true).eq('activo',true).or(`sede_id.is.null,sede_id.eq.${c.sede_id}`).limit(1).maybeSingle();
  if(dep?.id&&c.parametros.formas_pago?.[`cuenta:${dep.id}`])j={...j,cuenta_id:String(dep.id)};
 }
 // A contract payment that did not come in cash waits until it is passed to Cierres de caja, where its account (bank) is chosen: that
 // account decides the Siigo payment method. After two days it goes with the store's default bank.
 if(j.tipo==='recibo_caja'&&!j.cuenta_id&&noEfectivo&&fecha(d.fecha)>=new Date(Date.now()-5*3600000-2*86400000).toISOString().slice(0,10))
  return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:'Esperando que se pase a Cierres de caja con su cuenta (banco).'};
 if(j.tipo==='factura'&&d.venta){
  const cli=(d.cliente||{}) as Value,v=(d.vestido||{}) as Value,total=Number(d.total);
  const id=cli.documento?await ensureThird(c,cli as never,'Customer'):'222222222222';
  const electronica=d.tipo_factura!=='ingreso';
  const r=await siigo(c,'/v1/invoices',{method:'POST',body:{document:doc(c,electronica?'factura_electronica':'factura_ingreso',electronica?'Factura electrónica':'Factura de ingreso'),
   date:electronica&&fecha(d.fecha)<hoy()?hoy():fecha(d.fecha),customer:{identification:id,branch_office:0},...(c.parametros.vendedor?{seller:c.parametros.vendedor}:{}),observations:`Venta de vestido${d.numero_venta?` n.º ${d.numero_venta}`:''} · ERP Ámbar`,
   items:[{code:await ensureProduct(c,db,v,true),description:`${v.codigo} ${v.nombre||''}${v.talla?` talla ${v.talla}`:''} · venta`.slice(0,500),quantity:1,price:total}],
   payments:pagosVenta(c,electronica&&fecha(d.fecha)<hoy()?{...d,fecha:hoy()}:d,j.cuenta_id,total),...(electronica?{stamp:{send:true}}:{}),mail:{send:!!cli.email}}});
  return {siigoId:r.id||null,numero:r.name||String(r.number||''),respuesta:{...r,total}};
 }
 if(j.tipo==='factura'){
  const k=j.contrato!,cli=j.cliente!,venta=d.tipo_venta==='venta';
  // A draft with no money is not invoiced yet (it may expire): the invoice goes when it is signed or receives its first payment.
  const {data:est}=await db.from('contratos').select('estado,anticipo,tipo_evento,created_at').eq('id',j.contrato_id).maybeSingle();
  if(est&&String(est.estado||'').toLowerCase()==='borrador'&&!(Number(est.anticipo)>0))return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:'Esperando la firma o el primer abono del contrato.'};
  // The contract's concepts are saved right after the contract: a contract just created waits a moment so its invoice includes them.
  if(est?.created_at&&Date.now()-Date.parse(String(est.created_at))<120000)return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:'Esperando que se guarden los conceptos del contrato.'};
  const id=await ensureThird(c,cli as never,'Customer');
  const vs=(k.vestidos||[]) as Value[];
  // Concepts of the contract (Pre XV, laundry, bows…): one line each with its Siigo product; the dresses take the rest of the value.
  const {data:lin}=await db.from('contrato_conceptos').select('descripcion,cantidad,valor_unitario,concepto:conceptos_contrato(id,codigo,nombre,siigo_productos)').eq('contrato_id',j.contrato_id).order('created_at');
  const conceptos=((lin||[]) as Value[]).filter(x=>Number(x.valor_unitario)*Number(x.cantidad)>0);
  const extras=conceptos.reduce((t,x)=>t+Number(x.valor_unitario)*Number(x.cantidad),0);
  const base=Math.max(0,Number(k.valor_total)-Number(k.descuento)-extras);
  if(!vs.length&&!conceptos.length)throw new SiigoError('El contrato no tiene vestidos con código de inventario.');
  const items:Value[]=[];let resto=base;const uso=String(est?.tipo_evento||'')==='PreXV'?'Alquiler Pre XV':'Alquiler';
  // Several dresses (XV + cambio…): each takes its own value from the contract, in proportion; without values, equal parts.
  const pesos=vs.map(v=>Number(v.valor)||0),sumaPesos=pesos.reduce((a,b)=>a+b,0),porValor=vs.length>1&&pesos.every(p=>p>0);
  if(base>0||!conceptos.length)for(const [i,v] of vs.entries()){const precio=i===vs.length-1?resto:porValor?Math.round(base*pesos[i]/sumaPesos):Math.floor(base/vs.length);resto-=precio;
   items.push({code:await ensureProduct(c,db,v,venta),description:`${uso} · ${v.codigo} ${v.nombre||''}${v.talla?` talla ${v.talla}`:''} · contrato ${k.numero}`.slice(0,500),quantity:1,price:precio});}
  for(const x of conceptos){const cp=x.concepto as Value;
   items.push({code:await ensureConcepto(c,db,cp),description:`${cp.nombre}${x.descripcion?` · ${x.descripcion}`:''} · contrato ${k.numero}`.slice(0,500),quantity:Number(x.cantidad),price:Number(x.valor_unitario)});}
  if(Number(k.total_arreglos)>0)items.push({code:items[0].code,description:`Arreglos contrato ${k.numero}`,quantity:1,price:Number(k.total_arreglos)});
  // Contract edited to a higher value after it was invoiced: an additional invoice only for the difference (private.siigo_ajuste_contrato).
  if(d.adicional)items.splice(0,items.length,{code:items[0].code,description:`Mayor valor del contrato ${k.numero} (ajuste)`,quantity:1,price:Number(d.valor)});
  const total=items.reduce((s,x)=>s+Number(x.price),0);
  // The store may have invoiced the same sale by hand in Siigo: an invoice of this customer in the last 3 days with the same total is
  // linked instead of creating a duplicate (its payments are then already in Siigo).
  const desde=new Date(Date.now()-3*86400000).toISOString().slice(0,10);
  const previa=((await siigo(c,`/v1/invoices?created_start=${desde}&page_size=100`).catch(()=>({results:[]}))).results||[] as Value[])
   .find((x:Value)=>String((x.customer as Value)?.identification||'')===String(id)&&Math.abs(Number(x.total)-total)<=1000&&!/ERP Ámbar/.test(String(x.observations||'')));
  if(previa&&!d.adicional)return {siigoId:String(previa.id),numero:String(previa.name),respuesta:{...previa,total,hecha_en_siigo:true}};
  // Older invoices made by hand in Siigo (imported daily to siigo_historico): an invoice of this customer for the same value within 60
  // days of the contract date is not duplicated; the invoice waits until someone links it to the contract (or annuls it with a credit note).
  if(!d.adicional){
   const ref=Date.parse(String(d.fecha||hoy()));const de=new Date(ref-60*86400000).toISOString().slice(0,10),a2=new Date(ref+60*86400000).toISOString().slice(0,10);
   const {data:hs}=await db.from('siigo_historico').select('numero,fecha,total,contrato_id').eq('sede_id',j.sede_id).eq('tipo','factura').eq('tercero_doc',String(id)).gte('fecha',de).lte('fecha',a2);
   const {data:ncs}=await db.from('siigo_historico').select('datos').eq('sede_id',j.sede_id).eq('tipo','nota_credito').eq('tercero_doc',String(id));
   const anuladas=JSON.stringify(ncs||[]);
   const {data:propias}=await db.from('siigo_documentos').select('siigo_numero').eq('sede_id',j.sede_id).eq('tipo','factura').eq('estado','enviado').not('siigo_numero','is',null);
   const delErp=new Set(((propias||[]) as Value[]).map(x=>String(x.siigo_numero)));
   const dup=((hs||[]) as Value[]).find(h=>Math.abs(Number(h.total)-total)<=1000&&!delErp.has(String(h.numero))&&!new RegExp(`${String(h.numero).replace(/[-]/g,'\\-')}(?![0-9])`).test(anuladas)
    &&(!h.contrato_id||h.contrato_id===j.contrato_id));
   if(dup)throw new SiigoError(`Esta clienta ya tiene en Siigo la factura ${dup.numero} del ${dup.fecha} por el mismo valor: vincúlala al contrato (Facturación por sede › Facturas hechas a mano) o anúlala con nota crédito antes de facturar de nuevo.`);
  }
  const credito=c.parametros.formas_pago?.credito;if(!credito)throw new SiigoError('Falta la forma de pago «crédito / clientes nacionales» en Facturación por sede.');
  const electronica=d.tipo_factura!=='ingreso';
  // The invoice shows what the customer already paid (as the stores did by hand): each payment registered in the ERP whose receipt was
  // not sent yet goes as a payment line (cash, bank…), and only the rest goes on credit. Those receipts are then not sent again.
  const {data:pg}=await db.from('pagos').select('id,valor_pagado,medio_pago,fecha_pago').eq('contrato_id',j.contrato_id).is('anulado_at',null).order('fecha_pago');
  const {data:rcs}=await db.from('siigo_documentos').select('origen_id,estado').eq('contrato_id',j.contrato_id).eq('tipo','recibo_caja');
  const enviados=new Set(((rcs||[]) as Value[]).filter(x=>x.estado==='enviado').map(x=>String(x.origen_id)));
  const abonos:{id:string;valor:number;forma:number}[]=[];let pagado=0;
  for(const p of (d.adicional?[]:pg||[]) as Value[]){if(enviados.has(String(p.id)))continue;const v=Math.min(Number(p.valor_pagado)||0,total-pagado);if(v<=0)break;
   const {data:mov}=await db.from('caja_movimientos').select('cuenta_id').eq('origen','pago').eq('origen_id',p.id).is('anulado_at',null).limit(1).maybeSingle();
   abonos.push({id:String(p.id),valor:v,forma:formaPago(c,String(p.medio_pago||''),(mov?.cuenta_id as string|null)||null)});pagado+=v;}
  const porCobrar=Math.round((total-pagado)*100)/100;
  // An electronic invoice cannot be dated back (DIAN numbers them in date order): a contract registered late goes out with today's date;
  // the contract and its payments keep their real dates.
  const fFac=electronica&&fecha(d.fecha)<hoy()?hoy():fecha(d.fecha);
  const payments=[...abonos.map(a=>({id:a.forma,value:a.valor,due_date:fFac})),...(porCobrar>0?[{id:credito,value:porCobrar,due_date:fecha(k.fecha_evento&&String(k.fecha_evento)>hoy()?k.fecha_evento:hoy())}]:[])];
  const r=await siigo(c,'/v1/invoices',{method:'POST',body:{document:doc(c,electronica?'factura_electronica':'factura_ingreso',electronica?'Factura electrónica':'Factura de ingreso'),
   date:fFac,customer:{identification:id,branch_office:0},...(c.parametros.vendedor?{seller:c.parametros.vendedor}:{}),observations:fFac!==fecha(d.fecha)?`${obs} · contrato del ${fecha(d.fecha)}`:obs,items,payments,
   ...(electronica?{stamp:{send:true}}:{}),mail:{send:!!cli.email}}});
  if(abonos.length)await db.from('siigo_documentos').update({estado:'enviado',siigo_numero:`Incluido en ${r.name||'la factura'}`,error:null,updated_at:new Date().toISOString()})
   .eq('tipo','recibo_caja').eq('origen','pago').in('origen_id',abonos.map(a=>a.id)).neq('estado','enviado');
  return {siigoId:r.id||null,numero:r.name||String(r.number||''),respuesta:{...r,total,abonos_incluidos:abonos.map(a=>a.id)}};
 }
 if(j.tipo==='recibo_caja'){
  const f=j.factura;if(!f||f.estado!=='enviado'||!f.numero)return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:'Esperando que la factura llegue a Siigo.'};
  // A payment made on or before the date of an invoice the store made by hand in Siigo is already in that invoice.
  if((f.respuesta as Value|null)?.hecha_en_siigo&&fecha(d.fecha)<=fecha((f.respuesta as Value).date))return {siigoId:null,numero:`Incluido en ${f.numero}`,respuesta:{omitido:true}};
  const due=split(f.numero);if(!due)throw new SiigoError(`No se reconoce el número de factura ${f.numero}.`);
  // The receipt goes to the invoice's customer (it may differ from the contract's document, e.g. invoiced to the mother).
  const idCli=String((f.respuesta?.customer as Value)?.identification||'')||String((j.cliente||{}).documento||'').replace(/\D/g,'');
  const valor=Number(d.valor),medio=String(d.medio||'');
  // The payment is crossed with what is really pending in Siigo: the contract's invoices are read live (balance) and the payment goes
  // to the one queued first, then to the others with balance (an additional invoice, a replacement…), split if it covers several.
  let items:Value[]=[{due:{...due,quote:1,date:fecha(f.respuesta?.date||f.datos?.fecha)},value:valor}];
  if(j.contrato_id){
   const {data:fs}=await db.from('siigo_documentos').select('siigo_id,siigo_numero,created_at').eq('contrato_id',j.contrato_id).eq('tipo','factura').eq('estado','enviado').order('created_at');
   const lista=((fs||[]) as Value[]).filter(x=>x.siigo_id).sort((a,b)=>(b.siigo_numero===f.numero?1:0)-(a.siigo_numero===f.numero?1:0));
   const vivas:{name:string;date:string;balance:number;cuotas:number[]}[]=[];
   for(const x of lista){try{const v=await siigo(c,`/v1/invoices/${x.siigo_id}`) as Value;
    // Credit lines (with due date) are the invoice's quotes in order; what is already paid covers the first ones.
    const cuotas=((v.payments||[]) as Value[]).filter(p=>p.due_date).map(p=>Number(p.value)||0);
    vivas.push({name:String(v.name||x.siigo_numero),date:String(v.date||''),balance:Number(v.balance)||0,cuotas});}catch{/* annulled or not readable: skip */}}
   let resta=valor;const rep:Value[]=[];
   for(const v of vivas){if(resta<=0)break;const s=split(v.name);if(!s||v.balance<=0)continue;
    const cuotas=v.cuotas.length>1?v.cuotas:[v.balance];let pagado=Math.max(0,cuotas.reduce((a,b)=>a+b,0)-v.balance);
    for(const [i,q] of cuotas.entries()){if(resta<=0)break;const libre=Math.max(0,q-pagado);pagado=Math.max(0,pagado-q);if(libre<=0)continue;
     const parte=Math.min(resta,libre);rep.push({due:{...s,quote:i+1,date:fecha(v.date)},value:parte});resta=Math.round((resta-parte)*100)/100;}}
   if(rep.length&&resta<=0)items=rep;
   else if(vivas.length&&resta>0)throw new SiigoError(`El abono ($${valor.toLocaleString('es-CO')}) supera lo pendiente en las facturas de Siigo del contrato: revisa si ya estaba pagado.`);
  }
  if(j.retoma){const ya=await reciboYaEnSiigo(c,'DebtPayment',idCli,valor,`Abono ${obs}`);if(ya)return {siigoId:String(ya.id||'')||null,numero:String(ya.name||'')||null,respuesta:{...ya,recuperado:true}};}
  const r=await siigo(c,'/v1/vouchers',{method:'POST',body:{document:doc(c,'recibo_caja','Recibo de caja'),date:fecha(d.fecha),type:'DebtPayment',customer:{identification:idCli,branch_office:0},
   items,payment:{id:formaPago(c,medio,j.cuenta_id),value:valor},observations:`Abono ${obs}${d.recibo?` · recibo ${d.recibo}`:''}`}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 if(j.tipo==='anticipo'){
  const id=await ensureThird(c,(j.cliente||d.cliente) as never,'Customer'),valor=Number(d.valor);
  if(j.retoma){const ya=await reciboYaEnSiigo(c,'AdvancePayment',String(id),valor,`Depósito en garantía ${obs}`);if(ya)return {siigoId:String(ya.id||'')||null,numero:String(ya.name||'')||null,respuesta:{...ya,recuperado:true}};}
  const r=await siigo(c,'/v1/vouchers',{method:'POST',body:{document:doc(c,'recibo_caja','Recibo de caja'),date:fecha(d.fecha),type:'AdvancePayment',customer:{identification:id,branch_office:0},
   payment:{id:formaPago(c,String(d.medio||''),j.cuenta_id),value:valor},observations:`Depósito en garantía ${obs}`}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 if(j.tipo==='devolucion_anticipo'){
  const id=await ensureThird(c,(j.cliente||d.cliente) as never,'Customer'),valor=Number(d.valor),k=c.parametros.cuentas||{};
  if(!k.anticipo)throw new SiigoError('Falta la cuenta de anticipos (2805) en Facturación por sede.');
  const cust={identification:id,branch_office:0},desc=`Devolución de depósito ${obs}`;
  // Siigo crosses the 2805 debit with the advance receipt being returned («due»): the receipt the ERP sent for this contract, or else the
  // customer's latest advance receipt in Siigo (deposits received before the store was connected).
  const {data:ant}=await db.from('siigo_documentos').select('siigo_numero,respuesta').eq('contrato_id',j.contrato_id).eq('tipo','anticipo').eq('estado','enviado').order('created_at',{ascending:false}).limit(1).maybeSingle();
  let rc:{name:string;date:string}|null=ant?.siigo_numero?{name:String(ant.siigo_numero),date:String((ant.respuesta as Value|null)?.date||d.fecha)}:null;
  if(!rc){const desde=new Date(Date.now()-400*86400000).toISOString().slice(0,10);
   const vs=(await siigoAll(c,`/v1/vouchers?created_start=${desde}`,15)).filter(v=>v.type==='AdvancePayment'&&String((v.customer as Value)?.identification||'')===String(id)).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
   if(vs[0])rc={name:String(vs[0].name),date:String(vs[0].date)};}
  const due=rc&&split(rc.name)?{...split(rc.name),quote:1,date:fecha(rc.date)}:null;
  // Pilot (Params.anticipo_faltante): a deposit paid before Siigo was connected has no advance receipt there; it is created now with the
  // contract's deposit data (signing date, value, method) and kept in the ERP, so the return below is crossed with it.
  if(!due&&c.parametros.anticipo_faltante&&j.contrato_id){
   const {data:k2}=await db.from('contratos').select('created_at,valor_deposito,deposito_pagado_previo,medio_deposito,numero_contrato').eq('id',j.contrato_id).maybeSingle();
   const dep=Number(k2?.deposito_pagado_previo)||Number(k2?.valor_deposito)||0;
   if(k2&&dep>=valor+(Number(d.descuento)||0)){
    const fdep=new Date(Date.parse(String(k2.created_at))-5*3600000).toISOString().slice(0,10);
    const r0=await siigo(c,'/v1/vouchers',{method:'POST',body:{document:doc(c,'recibo_caja','Recibo de caja'),date:fdep,type:'AdvancePayment',customer:cust,
     payment:{id:formaPago(c,String(k2.medio_deposito||''),null),value:dep},observations:`Depósito en garantía (pagado antes de conectar Siigo) ${obs}`}});
    await db.from('siigo_documentos').insert({sede_id:j.sede_id,contrato_id:j.contrato_id,tipo:'anticipo',origen:'deposito_previo',origen_id:j.contrato_id,estado:'enviado',
     siigo_id:r0.id?String(r0.id):null,siigo_numero:r0.name?String(r0.name):null,respuesta:r0,enviado_at:new Date().toISOString(),
     datos:{valor:dep,medio:k2.medio_deposito,fecha:fdep,numero_contrato:k2.numero_contrato,previo:true}});
   }
  }
  // Deposit paid in parts: each advance receipt of the contract is crossed with its share (oldest first). Retained amount for damages or
  // missing items goes in the same voucher to «Ingreso por daños» (account in Facturación por sede, by default 41700502).
  const retenido=Number(d.descuento)||0,total=valor+retenido;
  const {data:ants}=await db.from('siigo_documentos').select('siigo_numero,respuesta,datos').eq('contrato_id',j.contrato_id).eq('tipo','anticipo').eq('estado','enviado').order('created_at');
  if(!due&&!((ants||[]) as Value[]).length){
   const cop=(n:number)=>`$${Math.round(n).toLocaleString('es-CO')}`,cli=String(((j.cliente||d.cliente||{}) as Value).nombre||'la clienta');
   throw new SiigoError(`Falta en Siigo el recibo de anticipo del depósito de ${cli} (CC ${id}) para cruzar la devolución de ${cop(total)}: el depósito se pagó antes de conectar Siigo y no se registró allá. `+
    `Cómo resolverlo: 1) La asesora confirma con el soporte la fecha, el medio y la cuenta en que entró el depósito y se lo pasa a la contadora. `+
    `2) La contadora crea en Siigo un Recibo de caja tipo Anticipo a la CC ${id} por el valor del depósito, con esa fecha y cuenta. 3) Aquí toca Reintentar: la devolución se cruza sola.`);
  }
  const debitos:Value[]=[];let resta=total;
  for(const a of (ants||[]) as Value[]){const s=split(String(a.siigo_numero||''));const v=Math.min(resta,Number((a.datos as Value)?.valor)||0);if(!s||v<=0)continue;
   debitos.push({account:{code:k.anticipo,movement:'Debit'},customer:cust,description:desc,value:v,due:{...s,quote:1,date:fecha((a.respuesta as Value|null)?.date||(a.datos as Value)?.fecha)}});resta=Math.round((resta-v)*100)/100;}
  if(resta>0&&!due)throw new SiigoError(`Los anticipos del depósito en Siigo suman menos que la devolución (faltan $${Math.round(resta).toLocaleString('es-CO')}): la contadora revisa el depósito en Siigo y toca Reintentar.`);
  if(resta>0)debitos.push({account:{code:k.anticipo,movement:'Debit'},customer:cust,description:desc,value:resta,due});
  const creditos:Value[]=[];
  if(valor>0)creditos.push({account:{code:cuentaCaja(c,String(d.medio||''),j.cuenta_id),movement:'Credit'},customer:cust,description:desc,value:valor});
  if(retenido>0){
   // Siigo asks for a product on an income account: the store's «arreglo» service/product (or the one set in Facturación por sede).
   let prod=k.producto_danos||'';
   if(!prod){const {data:cat}=await db.from('siigo_catalogos').select('datos').eq('sede_id',j.sede_id).eq('tipo','productos').maybeSingle();
    prod=String((((cat?.datos||[]) as Value[]).find(x=>/arregl/i.test(String(x.name||'')))||{}).code||'');}
   // Store without an «arreglo» service in Siigo (owner's order 23/12/2026): the ERP creates ARREGLO1 once, as it does with dress and concept products.
   if(!prod){
    const found=await siigo(c,'/v1/products?code=ARREGLO1');
    if(!(found.results||[]).length){
     if(!c.parametros.grupo_inventario)throw new SiigoError('Falta elegir el grupo de inventario de Siigo en Facturación por sede (lo hace administración).');
     await siigo(c,'/v1/products',{method:'POST',body:{code:'ARREGLO1',name:'SERVICIO DE ARREGLO',account_group:c.parametros.grupo_inventario,type:'Service',stock_control:false,tax_classification:'Excluded'}});
    }
    prod='ARREGLO1';
   }
   creditos.push({account:{code:k.ingreso_danos||'41700502',movement:'Credit'},customer:cust,product:{code:prod,quantity:1},description:`Ingreso por daños ${d.motivo_descuento?`· ${d.motivo_descuento} `:''}${obs}`.slice(0,100),value:retenido});
  }
  const r=await siigo(c,'/v1/journals',{method:'POST',body:{document:doc(c,'comprobante_devolucion','Devolución de depósitos'),date:fecha(d.fecha),observations:desc,items:[...debitos,...creditos]}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 // Contract value adjusted (private.siigo_ajuste_contrato): the same invoice is corrected. A «factura de ingreso» is edited in
 // Siigo; an electronic one (DIAN) cannot be edited, so it gets a partial credit note (lower) or a total credit note plus a new invoice (higher).
 if(j.tipo==='correccion_factura'){
  const f=j.factura;if(!f||f.estado!=='enviado'||!f.siigo_id)throw new SiigoError('La factura a corregir no está en Siigo.');
  const inv=await siigo(c,`/v1/invoices/${f.siigo_id}`) as Value,dif=Math.round(Number(d.valor)),docId=Number((inv.document as Value|undefined)?.id);
  const ingreso=docId===Number(c.parametros.documentos?.factura_ingreso)&&docId!==Number(c.parametros.documentos?.factura_electronica);
  // A payment included in the invoice had its method corrected in Cierres de caja: move its value to the new payment form.
  if(d.pago_medio){
   if(!ingreso)throw new SiigoError('La factura electrónica no se puede editar: contabilidad debe ajustar la forma de pago en Siigo.');
   const viejo=formaPago(c,String(d.medio_anterior||''),d.cuenta_anterior||null),nuevo=/cr[eé]dito/i.test(String(d.medio_nuevo||''))&&c.parametros.formas_pago?.credito?c.parametros.formas_pago.credito:formaPago(c,String(d.medio_nuevo||''),d.cuenta_nuevo||null),valor=Number(d.valor);
   const pays=((inv.payments||[]) as Value[]).map(p=>({id:Number(p.id),value:Number(p.value)||0,...(p.due_date?{due_date:fecha(p.due_date)}:{})}));
   const o=pays.find(p=>p.id===Number(viejo)&&p.value>=valor-1);
   if(!o)throw new SiigoError('No encontré en la factura el pago a corregir: contabilidad debe ajustarlo en Siigo.');
   if(Number(viejo)!==Number(nuevo)){o.value=Math.round((o.value-valor)*100)/100;const n=pays.find(p=>p.id===Number(nuevo));if(n)n.value+=valor;else pays.push({id:Number(nuevo),value:valor});}
   const cu=(inv.customer||{}) as Value;
   const items=((inv.items||[]) as Value[]).map(x=>({code:x.code,description:x.description,quantity:Number(x.quantity)||1,price:Number(x.price)||0,...(x.taxes?{taxes:x.taxes}:{})}));
   const r=await siigo(c,`/v1/invoices/${f.siigo_id}`,{method:'PUT',body:{document:{id:docId},date:fecha(inv.date),customer:{identification:cu.identification,branch_office:Number(cu.branch_office)||0},
    ...(inv.seller?{seller:inv.seller}:{}),observations:String(inv.observations||obs).slice(0,4000),items,payments:pays.filter(p=>p.value>0)}});
   return {siigoId:String(r.id||f.siigo_id),numero:String(r.name||f.numero),respuesta:{...r,total:Number(r.total)||Number(inv.total),editada:true}};
  }
  if(!ingreso){
   const {data:orig}=await db.from('siigo_documentos').select('id').eq('tipo','factura').eq('siigo_id',f.siigo_id).limit(1).maybeSingle();
   if(!orig)throw new SiigoError('No se encontró la factura original en el ERP.');
   const {data:prev}=await db.from('siigo_documentos').select('datos').eq('factura_id',orig.id).eq('tipo','nota_credito').neq('estado','anulado');
   const base={sede_id:j.sede_id,contrato_id:j.contrato_id,factura_id:orig.id,origen:'nota_credito'};
   const hoyB=hoy();
   if(dif<0){
    await db.from('siigo_documentos').insert({...base,tipo:'nota_credito',origen_id:crypto.randomUUID(),datos:{tipo:'parcial',valor:-dif,total_factura:Number(inv.total)||0,motivo:'Ajuste del valor del contrato',fecha:hoyB,numero_contrato:d.numero_contrato}});
    return {siigoId:null,numero:`Nota crédito a ${f.numero}`,respuesta:{electronica:true}};
   }
   const total=(Number(inv.total)||0)-((prev||[]) as Value[]).reduce((s,x)=>s+Number((x.datos as Value)?.valor||0),0);
   if(total>0)await db.from('siigo_documentos').insert({...base,tipo:'nota_credito',origen_id:crypto.randomUUID(),datos:{tipo:'total',valor:total,total_factura:total,motivo:'Ajuste del valor del contrato (se reemplaza la factura)',fecha:hoyB,numero_contrato:d.numero_contrato}});
   await db.from('siigo_documentos').insert({sede_id:j.sede_id,contrato_id:j.contrato_id,tipo:'factura',origen:'ajuste',origen_id:crypto.randomUUID(),
    datos:{fecha:hoyB,tipo_factura:'electronica',tipo_venta:d.tipo_venta||'alquiler',numero_contrato:d.numero_contrato,reemplaza:true}});
   return {siigoId:null,numero:`Nota crédito y factura nueva (reemplaza ${f.numero})`,respuesta:{electronica:true}};
  }
  const items=((inv.items||[]) as Value[]).map(x=>({code:x.code,description:x.description,quantity:Number(x.quantity)||1,price:Number(x.price)||0,...(x.taxes?{taxes:x.taxes}:{})}));
  if(!items.length)throw new SiigoError('La factura no tiene ítems en Siigo.');
  // Concepts added to the contract (laundry, bows…) go as their own line with their Siigo product; only the rest adjusts the dress line.
  const meta=Math.round(((Number(inv.total)||items.reduce((s,x)=>s+x.price*x.quantity,0))+dif)*100)/100;
  // d.conceptos: relabel an invoice (e.g. an additional one) with the contract's concepts without changing its total.
  if((dif>0||d.conceptos)&&j.contrato_id){
   const {data:lin}=await db.from('contrato_conceptos').select('descripcion,cantidad,valor_unitario,concepto:conceptos_contrato(id,codigo,nombre,siigo_productos)').eq('contrato_id',j.contrato_id).order('created_at');
   for(const x of ((lin||[]) as Value[]).filter(x=>Number(x.valor_unitario)*Number(x.cantidad)>0)){
    const cp=x.concepto as Value,code=await ensureConcepto(c,db,cp);
    if(items.some(it=>String(it.code)===String(code)))continue;
    items.push({code,description:`${cp.nombre}${x.descripcion?` · ${x.descripcion}`:''} · contrato ${d.numero_contrato||''}`.slice(0,500),quantity:Number(x.cantidad),price:Number(x.valor_unitario)});
   }
  }
  const resto=Math.round((meta-items.reduce((s,x)=>s+x.price*x.quantity,0))*100)/100;
  items[0].price=Math.round((items[0].price+resto/items[0].quantity)*100)/100;
  if(items[0].price===0&&items.length>1)items.shift();
  if(items[0].price<=0)throw new SiigoError('El nuevo valor deja la factura en cero o negativo: corrígela con nota crédito.');
  const credito=c.parametros.formas_pago?.credito;if(!credito)throw new SiigoError('Falta la forma de pago «crédito / clientes nacionales» en Facturación por sede.');
  const payments=((inv.payments||[]) as Value[]).map(p=>({id:Number(p.id),value:Number(p.value)||0,due_date:fecha(p.due_date||inv.date)}));
  const cr=payments.find(p=>p.id===Number(credito));
  if(cr)cr.value=Math.round((cr.value+dif)*100)/100;else if(dif>0)payments.push({id:Number(credito),value:dif,due_date:fecha(inv.date)});
  if(!cr&&dif<0||cr&&cr.value<0)throw new SiigoError('La factura ya tiene pagos por más del nuevo valor: la contadora debe corregirla en Siigo.');
  const cust=(inv.customer||{}) as Value;
  let r:Value;
  const body={document:{id:docId},date:fecha(inv.date),customer:{identification:cust.identification,branch_office:Number(cust.branch_office)||0},
    ...(inv.seller?{seller:inv.seller}:{}),observations:String(inv.observations||obs).slice(0,4000),items,payments:payments.filter(p=>p.value>0)};
  try{
   r=await siigo(c,`/v1/invoices/${f.siigo_id}`,{method:'PUT',body});
  }catch(e){
   // Siigo does not edit an invoice that already has cash receipts crossed with it: the difference goes as an additional «factura de
   // ingreso» (higher value) or a partial credit note (lower), and later payments are crossed with what is pending (recibo_caja).
   if(!(e instanceof SiigoError)||!/update_not_allowed/.test(e.message))throw e;
   // Pilot: no additional invoice; if the same invoice cannot be edited the job stays in error with the reason for the accountant.
   const misma=dif>0&&c.parametros.adicional_misma_factura?await editarConRecibos(c,db,f as Value,inv,body):null;
   if(misma?.motivo)throw new SiigoError(`Piloto misma factura: ${misma.motivo}`,0,misma);
   if(misma)return {siigoId:String(misma.id||f.siigo_id),numero:String(misma.name||f.numero),respuesta:{...misma,total:Number(misma.total)||Number(inv.total)+dif,editada:true}};
   const {data:orig}=await db.from('siigo_documentos').select('id').eq('tipo','factura').eq('siigo_id',f.siigo_id).limit(1).maybeSingle();
   if(dif<0){
    if(!orig)throw e;
    await db.from('siigo_documentos').insert({sede_id:j.sede_id,contrato_id:j.contrato_id,factura_id:orig.id,tipo:'nota_credito',origen:'nota_credito',origen_id:crypto.randomUUID(),datos:{tipo:'parcial',valor:-dif,total_factura:Number(inv.total)||0,motivo:'Ajuste del valor del contrato',fecha:hoy(),numero_contrato:d.numero_contrato}});
    return {siigoId:null,numero:`Nota crédito a ${f.numero} (la factura ya tiene recibos)`,respuesta:{con_recibos:true}};
   }
   await db.from('siigo_documentos').insert({sede_id:j.sede_id,contrato_id:j.contrato_id,tipo:'factura',origen:'ajuste',origen_id:crypto.randomUUID(),
    datos:{fecha:hoy(),tipo_factura:'ingreso',tipo_venta:d.tipo_venta||'alquiler',numero_contrato:d.numero_contrato,adicional:true,valor:dif}});
   return {siigoId:null,numero:`Factura adicional de ingreso (${f.numero} ya tiene recibos)`,respuesta:{con_recibos:true}};
  }
  return {siigoId:String(r.id||f.siigo_id),numero:String(r.name||f.numero),respuesta:{...r,total:Number(r.total)||Number(inv.total)+dif,editada:true}};
 }
 if(j.tipo==='nota_credito'){
  const f=j.factura;if(!f||f.estado!=='enviado'&&f.estado!=='anulado'||!f.siigo_id)throw new SiigoError('La factura original no está en Siigo.');
  const fr=(f.respuesta||{}) as Value,items=((fr.items||[]) as Value[]).map(x=>({code:x.code,description:x.description,quantity:Number(x.quantity)||1,price:Number(x.price)||0}));
  const valor=Number(d.valor),parcial=d.tipo==='parcial';
  const lines=parcial?[{code:items[0]?.code,description:`Descuento / devolución parcial · ${d.motivo}`.slice(0,500),quantity:1,price:valor}]:items;
  const credito=c.parametros.formas_pago?.credito;if(!credito)throw new SiigoError('Falta la forma de pago «crédito» en Facturación por sede.');
  // An electronic invoice takes the electronic credit note when the store has one configured.
  const elec=!!c.parametros.documentos?.nota_credito_electronica&&Number((fr.document as Value|undefined)?.id)===Number(c.parametros.documentos?.factura_electronica);
  const r=await siigo(c,'/v1/credit-notes',{method:'POST',body:{document:doc(c,elec?'nota_credito_electronica':'nota_credito',elec?'Nota crédito electrónica':'Nota crédito'),date:fecha(d.fecha),invoice:f.siigo_id,reason:parcial?'3':'2',
   items:lines,payments:[{id:credito,value:lines.reduce((s,x)=>s+Number(x.price)*Number(x.quantity),0),due_date:fecha(d.fecha)}],observations:`${d.motivo} · ${obs}`.slice(0,500)}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 if(j.tipo==='gasto'||j.tipo==='soporte_gasto'||j.tipo==='soporte_producto'){
  const p=d.proveedor as Value,id=await ensureThird(c,{documento:p.documento,nombre:p.nombre||'Proveedor',tipo_documento:String(p.documento||'').length>=9?'NIT':'CC'},'Supplier'),valor=Number(d.valor),k=c.parametros.cuentas||{};
  let items:Value[];
  if(j.tipo==='soporte_producto'){const vs=(d.vestidos||[]) as Value[],each=Math.floor(valor/vs.length);
   items=[];for(const [i,v] of vs.entries())items.push({type:'Product',code:await ensureProduct(c,db,{...v,precio:0},true),description:String(v.descripcion||v.codigo).slice(0,500),quantity:1,price:i===vs.length-1?valor-each*(vs.length-1):each});}
  else{const cuenta=k[`gasto:${String(d.categoria||'').toLowerCase()}`]||k.gasto_defecto;if(!cuenta)throw new SiigoError('Falta la cuenta contable de gastos en Facturación por sede.');
   items=[{type:'Account',code:cuenta,description:String(d.descripcion||d.categoria||'Gasto').slice(0,500),quantity:1,price:valor}];}
  const fe=String(d.factura_numero||''),pf=/^([A-Za-z]+)-?(\d+)$/.exec(fe);
  const r=await siigo(c,j.tipo==='gasto'?'/v1/purchases':'/v1/purchase-support-documents',{method:'POST',body:{document:doc(c,j.tipo==='gasto'?'gasto':'soporte',j.tipo==='gasto'?'Gasto / compra':'Documento soporte'),date:fecha(d.fecha),
   supplier:{identification:id,branch_office:0},...(j.tipo==='gasto'?{provider_invoice:{prefix:pf?pf[1]:'FE',number:pf?pf[2]:fe.replace(/\D/g,'')||fe}}:{}),
   items,payments:[{id:formaPago(c,String(d.medio||''),j.cuenta_id),value:valor,due_date:fecha(d.fecha)}],observations:`${d.descripcion||d.categoria||'Gasto'} · ERP Ámbar`.slice(0,500)}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 if(j.tipo==='compra'){
  // Opción C: held by contabilidad, or a cash-register expense whose day is not closed yet, waits (it can still be corrected).
  if(d.retenido===true)return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:'Retenido por contabilidad.'};
  if(d.caja_fecha){const {data:cierre}=await db.from('caja_cierres').select('id').eq('sede_id',j.sede_id).eq('fecha',String(d.caja_fecha)).is('reabierto_at',null).limit(1).maybeSingle();
   if(!cierre)return {siigoId:null,numero:null,respuesta:{},esperar:true,mensaje:`Se envía a Siigo cuando se cierre la caja del ${String(d.caja_fecha)}.`};}
  // Cierres de caja › egreso › Siigo: «Compra o gasto» (FC, with the supplier's invoice number) or «Documento soporte» (DS); lines of
  // product (raises stock) or ledger account, with their taxes; paid with the chosen purchase payment method of the company.
  const p=d.proveedor as Value,id=await ensureThird(c,{documento:p.documento,nombre:p.nombre||'Proveedor',tipo_documento:String(p.documento||'').length>=9?'NIT':'CC'},'Supplier');
  const items=((d.items||[]) as Value[]).map(it=>({type:it.tipo,code:String(it.codigo),description:String(it.descripcion||'').slice(0,500)||'Gasto',quantity:Number(it.cantidad)||1,price:Number(it.valor),
   ...(((it.impuestos||[]) as number[]).length?{taxes:((it.impuestos||[]) as number[]).map(t=>({id:t}))}:{})}));
  const fc=d.comprobante==='FC',producto=items.some(x=>x.type==='Product');
  const documento=fc?(producto&&c.parametros.documentos?.compra?{id:c.parametros.documentos.compra}:doc(c,'gasto','Compra o gasto')):doc(c,'soporte','Documento soporte');
  const fe=String(d.factura_numero||''),pf=/^([A-Za-z0-9]*?)-?(\d+)$/.exec(fe.replace(/\s+/g,''));
  // El documento soporte (DS) va a /v1/purchase-support-documents (Siigo, 29/12/2026): /v1/purchases solo recibe compras (FC) y rechaza el
  // tipo DS con «document.id inválido». La factura del proveedor (provider_invoice) es solo de la compra.
  // El documento soporte es electrónico (DIAN): Siigo no deja emitirlo con fecha atrasada («invalid_date»). Se emite con la fecha de envío y la
  // fecha real del gasto queda en las observaciones.
  const hoy=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date()),fechaDoc=fc||String(d.fecha)>=hoy?fecha(d.fecha):fecha(hoy);
  const enviar=(valor:number)=>siigo(c,fc?'/v1/purchases':'/v1/purchase-support-documents',{method:'POST',body:{document:documento,date:fechaDoc,supplier:{identification:id,branch_office:0},
   // Documento soporte: Siigo exige el N.º de la cuenta de cobro del proveedor; si no se escribió, uno fijo derivado del documento del ERP.
   ...(fc?{provider_invoice:{prefix:pf?.[1]||'FE',number:pf?pf[2]:fe.replace(/\D/g,'')||fe}}:{supplier_receipt_number:{prefix:pf?.[1]||'CC',number:String(Number(fe.replace(/\D/g,'').slice(-9))||parseInt(String(j.id).replace(/-/g,'').slice(0,8),16)%1000000000)}}),items,
   payments:[{id:Number(d.forma_pago),value:valor,due_date:fechaDoc}],observations:`${d.descripcion||d.categoria||'Gasto de caja'} · ERP Ámbar${!fc&&String(d.fecha)<hoy?` · gasto del ${String(d.fecha).split('-').reverse().join('/')}`:''}`.slice(0,500)}});
  // The base is typed without taxes in whole pesos, so Siigo's total can differ by cents (4.748 + 19 % = 5.650,12 against a paid 5.650):
  // «invalid_total_payments». Then the payment is sent with the total Siigo calculated, only when it differs by less than 1 peso.
  let r:Value;
  try{r=await enviar(Number(d.total));}
  catch(e){
   const calc=e instanceof SiigoError?Number(/total purchase calculated is (\d+(?:\.\d+)?)/i.exec(e.message)?.[1]):NaN;
   if(!(Number.isFinite(calc)&&Math.abs(calc-Number(d.total))<1))throw e;
   r=await enviar(calc);
  }
  // Accounts typed by code that Siigo accepted join the store's catalog.
  const nuevas=((d.items||[]) as Value[]).filter(it=>it.tipo==='Account'&&it.nueva).map(it=>({codigo:String(it.codigo),nombre:String(it.descripcion||'')}));
  if(nuevas.length)await db.rpc('siigo_cuentas_agregar_servidor',{p_sede:j.sede_id,p_cuentas:nuevas});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 if(j.tipo==='comprobante'){
  // Internal journal (money between stores, partner loans, cash deposited in the bank): accounts from the parameters, caja/banco by the ERP account used.
  const k=c.parametros.cuentas||{},valor=Number(d.valor);
  const tercero=String((d.socio&&c.parametros.socios?.[String(d.socio)])||c.parametros.tercero_defecto||'').replace(/\D/g,'');
  if(!tercero)throw new SiigoError(d.socio?`Falta la cédula del socio «${d.socio}» en Facturación por sede.`:'Falta el NIT de la empresa (tercero de comprobantes internos) en Facturación por sede.');
  const items=((d.lineas||[]) as Value[]).map(l=>{const code=l.cuenta==='caja'?cuentaCaja(c,String(l.medio||'Transferencia'),(l.cuenta_id as string)||null):k[String(l.cuenta)];
   if(!code)throw new SiigoError(`Falta la cuenta contable «${l.cuenta==='entre_sedes'?'Entre sedes':l.cuenta==='socios'?'Préstamos de socios':l.cuenta}» en Facturación por sede.`);
   return {account:{code,movement:l.mov},customer:{identification:tercero,branch_office:0},description:String(d.descripcion||'').slice(0,100),value:valor};});
  const r=await siigo(c,'/v1/journals',{method:'POST',body:{document:doc(c,'comprobante_interno','Comprobante interno (traslados)'),date:fecha(d.fecha),observations:String(d.descripcion||'').slice(0,500),items}});
  return {siigoId:r.id||null,numero:r.name||null,respuesta:r};
 }
 throw new SiigoError(`Tipo de documento no soportado: ${j.tipo}`);
}

/** Sends the queue (cron every 10 minutes). Each document is independent: one failure does not stop the others. */
/** Siigo lists for the purchase form (Cierres de caja › Siigo): purchase payment methods (FC and DS), taxes and products of a company. */
export async function refreshCatalogs(db:SupabaseClient,c:SiigoCred,productos=true){
 const pick=(x:unknown)=>((Array.isArray(x)?x:[]) as Value[]).filter(v=>v.active!==false);
 const [fc,ds,tx]=await Promise.all([siigo(c,'/v1/payment-types?document_type=FC'),siigo(c,'/v1/payment-types?document_type=DS'),siigo(c,'/v1/taxes')]);
 const rows:{tipo:string;datos:Value[]}[]=[{tipo:'formas_pago_fc',datos:pick(fc).map(v=>({id:v.id,name:v.name}))},{tipo:'formas_pago_ds',datos:pick(ds).map(v=>({id:v.id,name:v.name}))},
  {tipo:'impuestos',datos:pick(tx).map(v=>({id:v.id,name:v.name,type:v.type,percentage:Number(v.percentage)||0}))}];
 if(productos)rows.push({tipo:'productos',datos:(await siigoAll(c,'/v1/products',40)).filter(v=>v.active!==false).map(v=>({code:v.code,name:v.name,type:v.type}))});
 const now=new Date().toISOString();
 await db.from('siigo_catalogos').upsert(rows.map(r=>({sede_id:c.sede_id,...r,updated_at:now})),{onConflict:'sede_id,tipo'});
}
export async function processSiigoQueue(db:SupabaseClient,limite=50){
 const [{data:jobs,error},{data:creds,error:e2}]=await Promise.all([db.rpc('siigo_tomar_servidor',{p_limite:limite}),db.rpc('siigo_credenciales_activas_servidor')]);
 if(error||e2)throw Error((error||e2)!.message);
 const bySede=new Map(((creds||[]) as SiigoCred[]).map(c=>[c.sede_id,{...c,parametros:(c.parametros||{}) as Params}]));
 const out={enviados:0,esperando:0,errores:0};
 // Contracts whose invoice was sent in this run: their receipts were taken before it (and some are now included in the invoice), so
 // they are left for the next run, which reads them again.
 const facturados=new Set<string>();
 // Time budget: the route stops at 60 s; what is not reached is released for the next run (every 10 minutes) instead of timing out.
 const inicio=Date.now(),sinTiempo:string[]=[];
 for(const j of (jobs||[]) as Job[]){
  if(Date.now()-inicio>40000){sinTiempo.push(j.id);continue;}
  const c=bySede.get(j.sede_id);
  if(j.tipo==='recibo_caja'&&j.contrato_id&&facturados.has(j.contrato_id))continue;
  try{
   if(!c)throw new SiigoError('La sede no tiene credenciales de Siigo.');
   // Freno antiduplicados (30/12/2026): si en Siigo ya hay un documento hecho a mano del mismo cliente, valor y fecha cercana, no se envía.
   if(['anticipo','recibo_caja','devolucion_anticipo'].includes(j.tipo)){const {data:dup}=await db.rpc('siigo_duplicado_de',{p_id:j.id});
    if(dup)throw new SiigoError(`Posible duplicado: en Siigo ya existe ${dup} del mismo cliente, por el mismo valor y con fecha cercana. Si es el mismo movimiento, toca «Ya está en Siigo» y escribe ${dup}; si es otro, toca «Enviar igual».`);}
   const r=await sendJob(db,c,j);
   if(j.tipo==='factura'&&!r.esperar&&j.contrato_id)facturados.add(j.contrato_id);
   await db.rpc('siigo_resultado_servidor',{p_id:j.id,p_ok:!r.esperar,p_siigo_id:r.siigoId,p_numero:r.numero,p_error:r.mensaje||null,p_respuesta:r.respuesta,p_esperar:!!r.esperar});
   if(r.esperar)out.esperando++;else out.enviados++;
  }catch(e){
   out.errores++;
   await db.rpc('siigo_resultado_servidor',{p_id:j.id,p_ok:false,p_siigo_id:null,p_numero:null,p_error:caidaSiigo(e)?`Siigo caído: ${e instanceof Error?e.message:'sin respuesta'}`:e instanceof Error?e.message:'Error al enviar a Siigo',p_respuesta:e instanceof SiigoError&&e.body?{error:e.body}:null,p_esperar:false});
  }
 }
 if(sinTiempo.length)await db.from('siigo_documentos').update({tomado_at:null}).in('id',sinTiempo);
 // One store a run refreshes its Siigo lists when they are older than a day (products included).
 if(Date.now()-inicio<35000)try{const {data:cat}=await db.from('siigo_catalogos').select('sede_id,updated_at').eq('tipo','productos');
  const fresh=new Map(((cat||[]) as {sede_id:string;updated_at:string}[]).map(x=>[x.sede_id,Date.parse(x.updated_at)]));
  const stale=[...bySede.values()].find(c=>!fresh.has(c.sede_id)||Date.now()-(fresh.get(c.sede_id)||0)>20*3600000);
  if(stale)await refreshCatalogs(db,stale);}catch(e){console.error('Catálogos Siigo:',e);}
 return out;
}

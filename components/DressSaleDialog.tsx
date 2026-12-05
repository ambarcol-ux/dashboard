'use client';
import {useEffect,useState} from 'react';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';
import {accountLabel,accountsFor,CASH_METHODS,needsAccount,type CashAccount} from '@/lib/cash';
import DataAuthorization,{saveDataAuthorization} from '@/components/DataAuthorization';
import {commercialPending,type AuthChoice,type AuthState} from '@/lib/data-authorization';

type SaleDress={id:string|number;codigo:string;nombre?:string|null;precio_venta?:number|null;sede_actual_id?:string|null};
const money=(n:number)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}).format(n);
const digits=(v:string)=>v.replace(/\D/g,'');
const hoyBogota=(d=0)=>new Date(Date.now()-5*3600000-d*86400000).toISOString().slice(0,10);

/** Sale of a dress (cash sale, no contract): sale price minus an optional discount with reason, buyer data for the invoice.
 * The income goes into today's cash register as «Venta de vestido»; Siigo will use the code + V. */
export default function DressSaleDialog({dress,onClose,onSaved}:{dress:SaleDress;onClose:()=>void;onSaved:(ventaId?:string)=>void}){
 const precio=Number(dress.precio_venta)||0;
 const [f,setF]=useState({descuento:'',motivo_descuento:'',medio_pago:'Efectivo',cuenta_id:'',cliente_nombre:'',cliente_documento:'',cliente_telefono:'',cliente_email:'',numero_factura:'',pago_hoy:'',fecha:hoyBogota(),tipo_factura:'electronica'}),[busy,setBusy]=useState(false),[revisar,setRevisar]=useState(false);
 const [cuentas,setCuentas]=useState<CashAccount[]>([]);
 // Data authorization of the buyer: processing required, commercial «Sí/No» required (same as citas and contratos).
 const [auth,setAuth]=useState<AuthChoice>({tratamiento:false,comercial:null}),[authState,setAuthState]=useState<AuthState>(null);
 const faltaAutorizacion=(authState?.estado!=='autorizada'&&!auth.tratamiento)||commercialPending(auth,authState);
 useEffect(()=>{let live=true;void supabase.rpc('cuentas_dinero_lista').then(({data})=>{if(live)setCuentas((data||[]) as CashAccount[]);});return()=>{live=false;};},[]);
 const dto=Number(f.descuento)||0,total=Math.max(0,precio-dto),pagoHoy=f.pago_hoy?Number(f.pago_hoy):total,saldo=Math.max(0,total-pagoHoy);
 const opciones=accountsFor(f.medio_pago,cuentas,String(dress.sede_actual_id||''));
 const faltaCuenta=needsAccount(f.medio_pago,opciones)&&!f.cuenta_id;
 const invalido=!precio||dto>=precio||(dto>0&&f.motivo_descuento.trim().length<5)||f.cliente_nombre.trim().length<3||!/^[0-9A-Za-z-]{5,20}$/.test(f.cliente_documento.replace(/[\s.]/g,''))||faltaCuenta||faltaAutorizacion||!(pagoHoy>0&&pagoHoy<=total);
 const save=async()=>{setBusy(true);
  const {data,error}=await supabase.rpc('registrar_venta_vestido',{p_datos:{vestido_id:dress.id,...f,descuento:String(dto),pago_hoy:String(pagoHoy)}});
  setBusy(false);
  if(error){toast.error(error.message);return;}
  try{await saveDataAuthorization({documento:f.cliente_documento.replace(/[\s.]/g,''),telefono:f.cliente_telefono,nombre:f.cliente_nombre.trim(),email:f.cliente_email.trim(),sede:dress.sede_actual_id?String(dress.sede_actual_id):null,origen:'venta',choice:auth,state:authState});}
  catch(e){toast.error('Venta registrada, pero no se guardó la autorización de datos: '+(e instanceof Error?e.message:''));}
  toast.success(`Venta registrada: ${dress.codigo} por ${money(total)}. Entró a la caja de hoy ${money(pagoHoy)}${saldo?` · saldo ${money(saldo)}`:''}.`);onSaved(data?String(data):undefined);};
 const input='w-full mt-1 px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none';
 const label='block text-[10px] font-black text-gray-400 uppercase tracking-widest';
 return <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={()=>{if(!busy)onClose();}}>
  <div className="bg-white rounded-3xl w-full max-w-lg p-8 space-y-4 max-h-[92vh] overflow-y-auto" onClick={e=>e.stopPropagation()}>
   <h2 className="text-xl font-black text-gray-900 uppercase">Vender vestido {dress.codigo}</h2>
   <p className="text-sm text-gray-500">{dress.nombre} · Precio de venta <b>{precio?money(precio):'sin precio'}</b>. Venta de contado: entra a la caja de hoy y queda para facturar en Siigo con el código <b>{String(dress.codigo).trim().toUpperCase()}V</b>.</p>
   {!precio&&<p className="text-sm font-bold text-rose-600">Este vestido no tiene precio de venta. Edítalo y escríbelo antes de vender.</p>}
   <div className="grid grid-cols-2 gap-4">
    <label className={label}>Descuento (opcional)<input className={input} inputMode="numeric" value={f.descuento?Number(f.descuento).toLocaleString('es-CO'):''} onChange={e=>setF({...f,descuento:digits(e.target.value)})} placeholder="0"/></label>
    <div className={label}>Total a cobrar<p className="mt-1 px-4 py-3 rounded-xl bg-emerald-50 text-emerald-700 text-lg font-black">{money(total)}</p></div>
   </div>
   <label className={label}>Paga hoy (si deja saldo)<input className={input} inputMode="numeric" value={f.pago_hoy?Number(f.pago_hoy).toLocaleString('es-CO'):''} onChange={e=>setF({...f,pago_hoy:digits(e.target.value)})} placeholder={money(total)}/></label>
   {saldo>0&&<p className="text-xs font-bold text-amber-700">Queda un saldo de {money(saldo)}: la factura sale con ese saldo a crédito y los pagos siguientes se registran en Ventas del mes › Abono.</p>}
   {dto>0&&<label className={label}>Motivo del descuento *<input className={input} maxLength={500} value={f.motivo_descuento} onChange={e=>setF({...f,motivo_descuento:e.target.value})}/></label>}
   <div className="grid grid-cols-2 gap-4">
    <label className={label}>Medio de pago<select className={input} value={f.medio_pago} onChange={e=>setF({...f,medio_pago:e.target.value,cuenta_id:''})}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
    {opciones.length>0&&f.medio_pago!=='Efectivo'&&<label className={label}>Cuenta que recibió *<select className={input} value={f.cuenta_id} onChange={e=>setF({...f,cuenta_id:e.target.value})}><option value="">Elige…</option>{opciones.map(c=><option key={c.id} value={c.id}>{accountLabel(c)}</option>)}</select></label>}
   </div>
   <p className="text-xs font-black text-gray-500 uppercase tracking-widest pt-2">Datos para la factura</p>
   <label className={label}>Nombre de quien compra *<input className={input} maxLength={140} value={f.cliente_nombre} onChange={e=>setF({...f,cliente_nombre:e.target.value})}/></label>
   <div className="grid grid-cols-2 gap-4">
    <label className={label}>Cédula o NIT *<input className={input} maxLength={20} value={f.cliente_documento} onChange={e=>setF({...f,cliente_documento:e.target.value.replace(/[^0-9A-Za-z-]/g,'')})}/></label>
    <label className={label}>Teléfono<input className={input} inputMode="tel" maxLength={20} value={f.cliente_telefono} onChange={e=>setF({...f,cliente_telefono:e.target.value})}/></label>
    <label className={label}>Correo<input className={input} type="email" maxLength={160} value={f.cliente_email} onChange={e=>setF({...f,cliente_email:e.target.value})}/></label>
    <label className={label}>Fecha de la venta<input className={input} type="date" min={hoyBogota(31)} max={hoyBogota()} value={f.fecha} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
    <label className={label}>Tipo de factura<select className={input} value={f.tipo_factura} onChange={e=>setF({...f,tipo_factura:e.target.value})}><option value="electronica">Electrónica</option><option value="ingreso">De ingreso</option></select></label>
    <label className={label}>N° de factura (si ya existe)<input className={input} maxLength={40} value={f.numero_factura} onChange={e=>setF({...f,numero_factura:e.target.value})}/></label>
   </div>
   <DataAuthorization documento={f.cliente_documento} telefono={f.cliente_telefono} value={auth} onChange={setAuth} onState={setAuthState}/>
   {faltaAutorizacion&&<p className="text-xs font-bold text-amber-700">Falta la autorización de datos: marca el tratamiento (obligatorio) y elige Sí o No en información comercial.</p>}
   {/* Final check (owner's order): summary and confirmation before saving. */}
   {revisar&&<div role="alert" className="rounded-2xl border-2 border-rose-200 bg-rose-50 p-4 space-y-1 text-sm">
    <p className="font-black text-rose-800">Verificación final antes de registrar</p>
    <p>Vestido <b>{dress.codigo}</b> · total <b>{money(total)}</b>{dto>0?` (descuento ${money(dto)}: ${f.motivo_descuento})`:''}</p>
    <p>Paga hoy <b>{money(pagoHoy)}</b>{saldo?<> · saldo <b>{money(saldo)}</b></>:null} · <b>{f.medio_pago}</b>{f.cuenta_id?` · ${accountLabel(opciones.find(c=>c.id===f.cuenta_id)||{id:'',nombre:''} as CashAccount)}`:''}</p>
    <p>Fecha <b>{f.fecha.split('-').reverse().join('/')}</b> · factura <b>{f.tipo_factura==='ingreso'?'de ingreso':'electrónica'}</b></p>
    <p>Factura a nombre de <b>{f.cliente_nombre}</b> · {f.cliente_documento} · {f.cliente_email||'sin correo'}</p>
    <p className="font-black text-rose-700 pt-1">¿Estás segura de que todo está correcto y ya hiciste los últimos cambios?</p>
   </div>}
   <div className="flex gap-3 justify-end pt-2"><button onClick={()=>{if(revisar)setRevisar(false);else onClose();}} disabled={busy} className="px-5 py-3 rounded-xl border font-bold text-sm">{revisar?'Volver a revisar':'Cancelar'}</button>
    <button onClick={()=>{if(revisar)void save();else setRevisar(true);}} disabled={busy||invalido} className="px-5 py-3 rounded-xl bg-emerald-600 text-white font-black text-sm disabled:opacity-50">{busy?'Registrando…':revisar?'Sí, registrar venta':`Registrar venta · ${money(total)}`}</button></div>
  </div>
 </div>;
}

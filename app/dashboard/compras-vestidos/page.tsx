'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {ShoppingBag} from 'lucide-react';
import SupplierShell,{type ShellProfile} from '@/components/suppliers/SupplierShell';
import MoneyInput from '@/components/MoneyInput';
import {supabase} from '@/lib/supabase';
import {CASH_METHODS} from '@/lib/cash';

type Compra={id:string;sede:string;proveedor:string;fecha:string;documento_tipo:string;documento_numero:string|null;soporte_path:string|null;medio_pago:string;total:number;
 notas:string|null;anulada:boolean;motivo_anulacion:string|null;registrado_por:string|null;vestidos:{codigo:string;nombre:string|null;costo:number}[]|null};
type Item={vestido_id:string;codigo:string;nombre:string|null;costo:string};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
const cop=(n:number)=>`$${Math.round(Number(n)||0).toLocaleString('es-CO')}`;
const hoy=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const motivo=(e:unknown)=>e instanceof Error?e.message:e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):'No se pudo guardar.';
const DOCS=['Factura','Contrato de compraventa','Cuenta de cobro','Otro'];

async function api(body:Record<string,unknown>){
 const {data:s}=await supabase.auth.getSession();
 const r=await fetch('/api/finanzas/compras-vestidos/soporte',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${s.session?.access_token||''}`},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo continuar.');return d;
}

/** Finanzas › Compras de vestidos: each purchase that adds dresses to the inventory (supplier, document with its support, payment, store and
 *  the cost of each dress). Saving fills the dress cost used by the Tablero CEO. Only administración and contabilidad. */
export default function ComprasVestidosPage(){
 return <SupplierShell activePage="compras-vestidos" crumb="Finanzas / Compras de vestidos" title="Compras de vestidos" icon={<ShoppingBag/>} adminOnly permiso="panel.compras-vestidos"
  description="Registra cada compra de vestidos que entra al inventario: a quién se le compró, el documento (factura o contrato de compraventa), cómo se pagó, a qué sede llegó y el costo de cada vestido. Solo la ven administración y contabilidad.">
  {p=><Compras profile={p}/>}
 </SupplierShell>;
}

function Compras({profile}:{profile:ShellProfile}){
 const [desde,setDesde]=useState(`${hoy().slice(0,4)}-01-01`),[hasta,setHasta]=useState(hoy());
 const [lista,setLista]=useState<Compra[]|null>(null),[error,setError]=useState(''),[nueva,setNueva]=useState(false);
 const load=useCallback(async()=>{const {data,error:e}=await supabase.rpc('compras_vestidos_listar',{p_desde:desde,p_hasta:hasta});if(e)setError(e.message);else{setError('');setLista((data||[]) as Compra[]);}},[desde,hasta]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const total=useMemo(()=>(lista||[]).filter(c=>!c.anulada).reduce((a,c)=>a+Number(c.total),0),[lista]);
 const ver=async(path:string)=>{try{const d=await api({accion:'ver',path});window.open(d.url,'_blank','noopener');}catch(e){alert(motivo(e));}};
 const anular=async(c:Compra)=>{const m=prompt(`¿Por qué se anula la compra de ${c.proveedor} por ${cop(c.total)}?`);if(!m)return;const {error:e}=await supabase.rpc('compra_vestidos_anular',{p_id:c.id,p_motivo:m});if(e)alert(motivo(e));else void load();};
 return <div className="space-y-4">
  <div className="flex flex-wrap items-end gap-2">
   <label className="text-xs font-bold text-gray-600">Desde<input type="date" className={input} value={desde} onChange={e=>setDesde(e.target.value)}/></label>
   <label className="text-xs font-bold text-gray-600">Hasta<input type="date" className={input} value={hasta} onChange={e=>setHasta(e.target.value)}/></label>
   <p className="text-sm text-gray-600 px-2">Total comprado: <b>{cop(total)}</b></p>
   <button type="button" onClick={()=>setNueva(true)} className="ml-auto px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">+ Registrar compra</button>
  </div>
  {error&&<p role="alert" className="text-red-600 text-sm font-bold">{error}</p>}
  {!lista?<p role="status" className="text-gray-400 text-sm">Cargando…</p>:!lista.length?<p className="text-sm text-gray-500">No hay compras registradas en estas fechas.</p>:
  <ul className="space-y-2">{lista.map(c=><li key={c.id} className={`bg-white rounded-2xl border p-3 space-y-1 ${c.anulada?'opacity-60 border-gray-100':'border-gray-100'}`}>
   <div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-black text-gray-900">{c.proveedor} · {cop(c.total)}{c.anulada&&<span className="text-red-600"> · ANULADA</span>}</p>
    <span className="text-xs text-gray-500">{c.fecha} · {c.sede}</span></div>
   <p className="text-xs text-gray-600">{c.documento_tipo}{c.documento_numero?` ${c.documento_numero}`:''} · {c.medio_pago}{c.registrado_por?` · registró ${c.registrado_por}`:''}{c.notas?` · ${c.notas}`:''}</p>
   <p className="text-xs text-gray-700">{(c.vestidos||[]).map(v=>`${v.codigo} (${cop(v.costo)})`).join(' · ')}</p>
   {c.anulada&&c.motivo_anulacion&&<p className="text-xs text-red-600">Motivo: {c.motivo_anulacion}</p>}
   <div className="flex gap-2">{c.soporte_path&&<button type="button" onClick={()=>void ver(c.soporte_path!)} className="px-3 py-1 rounded-xl border text-xs font-black">Ver soporte</button>}
    {profile.rol==='admin'&&!c.anulada&&<button type="button" onClick={()=>void anular(c)} className="px-3 py-1 rounded-xl border text-xs font-black text-red-600">Anular</button>}</div>
  </li>)}</ul>}
  {nueva&&<NuevaCompra onClose={()=>setNueva(false)} onSaved={()=>{setNueva(false);void load();}}/>}
 </div>;
}

function NuevaCompra({onClose,onSaved}:{onClose:()=>void;onSaved:()=>void}){
 const [sedes,setSedes]=useState<{id:string;nombre:string}[]>([]),[provs,setProvs]=useState<{id:string;nombre:string}[]>([]);
 const [f,setF]=useState({sede_id:'',proveedor_id:'',proveedor_nombre:'',fecha:hoy(),documento_tipo:'Factura',documento_numero:'',medio_pago:'Transferencia',notas:''});
 const [items,setItems]=useState<Item[]>([]),[q,setQ]=useState(''),[res,setRes]=useState<{id:string;codigo:string;nombre:string|null;sede:string|null}[]>([]);
 const [archivo,setArchivo]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{void supabase.from('sedes').select('id,nombre').eq('activo',true).order('nombre').then(({data})=>setSedes(data||[]));
  void supabase.from('proveedores').select('id,nombre').order('nombre').then(({data})=>setProvs(data||[]));},[]);
 useEffect(()=>{
  if(q.trim().length<2){const t=setTimeout(()=>setRes([]),0);return()=>clearTimeout(t);}
  let live=true;const t=setTimeout(()=>void supabase.from('vestidos').select('id,codigo,nombre,sedes:sede_actual_id(nombre)').eq('archivado',false).ilike('codigo',`%${q.trim()}%`).order('codigo').limit(8)
   .then(({data})=>{if(live)setRes(((data||[]) as unknown as {id:string;codigo:string;nombre:string|null;sedes:{nombre:string}|null}[]).map(v=>({id:v.id,codigo:v.codigo,nombre:v.nombre,sede:v.sedes?.nombre||null})));}),250);
  return()=>{live=false;clearTimeout(t);};
 },[q]);
 const total=items.reduce((a,i)=>a+(Number(i.costo)||0),0);
 const guardar=async()=>{
  setBusy(true);setError('');
  try{
   let soporte:string|null=null;
   if(archivo){const d=await api({tipo:archivo.type});const {error:e}=await supabase.storage.from('comprobantes_caja').uploadToSignedUrl(d.ruta,d.token,archivo,{contentType:archivo.type});if(e)throw e;soporte=String(d.ruta);}
   const {error:e}=await supabase.rpc('compra_vestidos_registrar',{p:{...f,proveedor_id:f.proveedor_id||null,soporte_path:soporte,items:items.map(i=>({vestido_id:i.vestido_id,costo:Number(i.costo)||0}))}});
   if(e)throw e;onSaved();
  }catch(e){setError(motivo(e));}finally{setBusy(false);}
 };
 return <div role="dialog" aria-modal="true" aria-label="Registrar compra" className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
  <div className="bg-gray-50 w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 space-y-3" onClick={e=>e.stopPropagation()}>
   <div className="flex justify-between items-center"><h2 className="font-black text-gray-900">Registrar compra de vestidos</h2><button type="button" onClick={onClose} className="text-gray-500 font-black px-2" aria-label="Cerrar">✕</button></div>
   <label className="text-xs font-bold text-gray-600 block">Sede a la que llegan<select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Elige la sede…</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600 block">¿A quién se le compró?<select className={input} value={f.proveedor_id} onChange={e=>setF({...f,proveedor_id:e.target.value})}><option value="">No está en proveedores: lo escribo</option>{provs.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
   {!f.proveedor_id&&<label className="text-xs font-bold text-gray-600 block">Nombre del vendedor<input className={input} value={f.proveedor_nombre} onChange={e=>setF({...f,proveedor_nombre:e.target.value})} placeholder="Diseñador, fábrica o persona"/></label>}
   <div className="grid grid-cols-2 gap-2">
    <label className="text-xs font-bold text-gray-600 block">Fecha de la compra<input type="date" className={input} max={hoy()} value={f.fecha} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
    <label className="text-xs font-bold text-gray-600 block">Forma de pago<select className={input} value={f.medio_pago} onChange={e=>setF({...f,medio_pago:e.target.value})}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
    <label className="text-xs font-bold text-gray-600 block">Documento<select className={input} value={f.documento_tipo} onChange={e=>setF({...f,documento_tipo:e.target.value})}>{DOCS.map(d=><option key={d}>{d}</option>)}</select></label>
    <label className="text-xs font-bold text-gray-600 block">Número (opcional)<input className={input} value={f.documento_numero} onChange={e=>setF({...f,documento_numero:e.target.value})}/></label>
   </div>
   <label className="text-xs font-bold text-gray-600 block">Soporte (foto o PDF del documento)<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className={input} onChange={e=>setArchivo(e.target.files?.[0]||null)}/></label>
   <div className="bg-white rounded-2xl border p-3 space-y-2">
    <p className="text-xs font-black text-gray-700">Vestidos de la compra</p>
    <p className="text-[11px] text-gray-500">Si el vestido aún no existe, créalo primero en Inventario › Nuevo vestido y luego búscalo aquí por su código.</p>
    <input className={input} value={q} onChange={e=>setQ(e.target.value)} placeholder="Busca el código del vestido…"/>
    {res.length>0&&<ul className="border rounded-xl divide-y">{res.filter(r=>!items.some(i=>i.vestido_id===r.id)).map(r=><li key={r.id}><button type="button" className="w-full text-left px-3 py-2 text-xs hover:bg-rose-50"
     onClick={()=>{setItems([...items,{vestido_id:r.id,codigo:r.codigo,nombre:r.nombre,costo:''}]);setQ('');setRes([]);}}><b>{r.codigo}</b> {r.nombre}{r.sede?` · ${r.sede}`:''}</button></li>)}</ul>}
    {items.map((i,k)=><div key={i.vestido_id} className="flex items-center gap-2 text-xs"><span className="flex-1"><b>{i.codigo}</b> {i.nombre}</span>
     <MoneyInput className="border border-gray-200 rounded-xl px-2 py-1 w-32" value={i.costo} placeholder="Costo" onChange={e=>setItems(items.map((x,j)=>j===k?{...x,costo:e.target.value}:x))}/>
     <button type="button" onClick={()=>setItems(items.filter((_,j)=>j!==k))} className="text-red-600 font-black px-1" aria-label="Quitar">✕</button></div>)}
    <p className="text-sm text-right">Total: <b>{cop(total)}</b></p>
   </div>
   <label className="text-xs font-bold text-gray-600 block">Notas (opcional)<input className={input} value={f.notas} onChange={e=>setF({...f,notas:e.target.value})}/></label>
   {error&&<p role="alert" className="text-red-600 text-xs font-bold">{error}</p>}
   <button type="button" disabled={busy||!f.sede_id||!items.length||total<=0} onClick={()=>void guardar()} className="w-full py-2.5 rounded-xl bg-rose-600 text-white font-black disabled:opacity-50">{busy?'Guardando…':'Guardar compra'}</button>
  </div>
 </div>;
}

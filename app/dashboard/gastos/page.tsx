'use client';
import MoneyInput from '@/components/MoneyInput';
import ConfigSelect from '@/components/ConfigSelect';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {Receipt} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import SiigoGasto from '@/components/SiigoGasto';
import SiigoCompra from '@/components/SiigoCompra';
import EstadoResultados from '@/components/EstadoResultados';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,sumaColumna,type Reporte,type ReporteSoporte} from '@/lib/reporte-descarga';
import {ofrecerPagoFijo} from '@/lib/pagos-fijos-vincular';
import {supabase} from '@/lib/supabase';
import {CASH_METHODS,accountLabel,needsAccount,type CashAccount} from '@/lib/cash';

type Sede={id:string;nombre:string};
type Gasto={id:string;sede_id:string|null;sede:string;clase:'gasto'|'retiro_utilidades';categoria:string;fecha:string;valor:number;medio:string;cuenta:string|null;
 beneficiario:string|null;descripcion:string;comprobante_path:string;comprobantes_extra?:string[]|null;anulado:boolean;motivo_anulacion:string|null;registrado_por:string|null;cuenta_id?:string|null;puede_editar?:boolean};
type Mov={id:string;fecha:string;tipo:'traslado'|'prestamo'|'devolucion'|'saldo_inicial'|'gasto_compartido';origen:string;destino:string;cuenta_origen:string|null;cuenta_destino:string|null;valor:number;
 descripcion:string|null;comprobante_path:string|null;comprobantes_extra?:string[]|null;anulado:boolean;motivo_anulacion:string|null};
type Deuda={deudor:string;acreedor:string;saldo:number};
type MovSocio={id:string;fecha:string;tipo:'prestamo'|'devolucion'|'saldo_inicial';socio:string;sede:string;cuenta:string|null;valor:number;descripcion:string|null;
 comprobante_path:string|null;comprobantes_extra?:string[]|null;anulado:boolean;motivo_anulacion:string|null};
type Socios={movimientos:MovSocio[];saldos:{socio:string;sede:string;saldo:number}[];puede_registrar:boolean};
/** Cut-off date of the debts that existed before the ERP (agreed with the stores and partners). */
const CORTE='2026-10-30';
const CATEGORIAS=['Nómina y prestaciones','Arriendo','Servicios públicos','Internet y telefonía','Publicidad y redes','Transporte y envíos','Compras e insumos',
 'Mantenimiento y arreglos','Honorarios (contador, abogado)','Software y suscripciones','Impuestos','Gastos bancarios','Seguros','Papelería y aseo','Otro gasto'];
const TIPOS:Record<Mov['tipo'],string>={traslado:'Traslado',prestamo:'Préstamo',devolucion:'Devolución o pago de deuda',saldo_inicial:'Saldo inicial al 30/10',gasto_compartido:'Parte de gasto compartido'};
const TIPOS_SOCIO:Record<MovSocio['tipo'],string>={prestamo:'Préstamo del socio',devolucion:'Devolución al socio',saldo_inicial:'Saldo inicial al 30/10'};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
const cop=(n:number)=>`$${Math.round(n).toLocaleString('es-CO')}`;
// Database errors are plain objects with a message (not Error instances): show their reason.
const motivo=(e:unknown,porDefecto:string):string=>{if(e instanceof Error)return e.message;const m=e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):'';return m||porDefecto;};
const hoyBogota=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
const fecha=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString('es-CO',{day:'numeric',month:'short'});

async function api(body:Record<string,unknown>){
 const {data:s}=await supabase.auth.getSession();
 const r=await fetch('/api/finanzas/gastos/comprobante',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${s.session?.access_token||''}`},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo continuar.');return d;
}
async function subir(archivo:File,datos:Record<string,unknown>){
 const d=await api({...datos,tipo:archivo.type});
 const {error}=await supabase.storage.from('comprobantes_caja').uploadToSignedUrl(d.ruta,d.token,archivo,{contentType:archivo.type});
 if(error)throw error;return String(d.ruta);
}
/** Receipt picker: several files (up to 10); the first one is the main receipt. */
function Comprobantes({archivos,setArchivos}:{archivos:File[];setArchivos:React.Dispatch<React.SetStateAction<File[]>>}){
 return <>Comprobantes (foto o PDF, obligatorio; puedes elegir varios, hasta 10)<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="block mt-1 text-sm" onChange={e=>{const n=Array.from(e.target.files||[]);setArchivos(p=>[...p,...n].slice(0,10));e.target.value='';}}/>
    {archivos.length>0&&<span className="block mt-1 font-normal text-gray-500">{archivos.map((x,i)=><span key={i} className="inline-flex items-center gap-1 mr-2">{x.name}<button type="button" onClick={()=>setArchivos(p=>p.filter((_,j)=>j!==i))} className="text-red-600 font-black" aria-label={`Quitar ${x.name}`}>×</button></span>)}</span>}</>;
}
/** Uploads every receipt; returns the main path and the extra ones. */
async function subirVarios(archivos:File[],datos:Record<string,unknown>){const rutas:string[]=[];for(const x of archivos)rutas.push(await subir(x,datos));return {ruta:rutas[0],extra:rutas.slice(1)};}
const verComprobante=async(path:string)=>{try{const d=await api({accion:'ver',path});window.open(d.url,'_blank','noopener');}catch(e){alert(e instanceof Error?e.message:'No se pudo abrir.');}};

/** Finanzas › Gastos: expenses of each store and of the administration (with receipt; when paid from a store's cash or account they
 *  also go to its Cierres de caja), profit withdrawals, and transfers or loans between stores with what each store owes. */
type Tab='gastos'|'sedes'|'socios'|'resultados';
/** Tells the page whether the user sees finance tabs (Entre sedes) once it is known. */
function AvisarFinanzas({finanzas,setFinanzasTop}:{finanzas:boolean;setFinanzasTop:(v:boolean)=>void}){useEffect(()=>{setFinanzasTop(finanzas);},[finanzas,setFinanzasTop]);return null;}
export default function GastosPage(){
 const [tab,setTabS]=useState<Tab>(()=>{const v=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('v'):null;return v==='sedes'||v==='socios'||v==='resultados'?v:'gastos';}),[finanzas,setFinanzas]=useState(false);
 const setTab=(v:string)=>{const t=(['gastos','sedes','socios','resultados'].includes(v)?v:'gastos') as Tab;setTabS(t);window.history.replaceState(null,'',t==='gastos'?'/dashboard/gastos':`/dashboard/gastos?v=${t}`);};
 return <SupplierShell activePage="gastos" crumb="Finanzas / Salidas de dinero" title="Salidas de dinero" icon={<Receipt/>} subTab={tab} onSubTab={setTab} finanzas={finanzas}
  description="Registra los gastos de cada sede y de la administración con su comprobante, los retiros de utilidades, los traslados o préstamos entre sedes y los préstamos de los socios a las sedes. Lo que sale de la caja o la cuenta de una sede queda también en sus Cierres de caja.">
  {()=><Gastos tab={tab} setFinanzasTop={setFinanzas}/>}
 </SupplierShell>;
}

function Gastos({tab,setFinanzasTop}:{tab:Tab;setFinanzasTop:(v:boolean)=>void}){
 const [desde,setDesde]=useState(()=>`${hoyBogota().slice(0,7)}-01`),[hasta,setHasta]=useState(hoyBogota),[filtro,setFiltro]=useState('todas');
 const [siigoG,setSiigoG]=useState<Record<string,{tipo:string;estado:string;numero:string|null;error:string|null}>>({});
 // Siigo from this panel (contadora's request, 29/12/2026): each expense's cash outflow and its Siigo purchase, the same as Cierres de caja.
 type MovG={id:string;origen_id:string;sede_id:string;valor:number;descripcion:string|null;categoria:string|null};
 type CompraG={estado:string;numero:string|null;error:string|null;datos?:Record<string,unknown>};
 const [movG,setMovG]=useState<Record<string,MovG>>({}),[compraG,setCompraG]=useState<Record<string,CompraG>>({}),[siigoAbrir,setSiigoAbrir]=useState<{mov:MovG;beneficiario:string|null}|null>(null);
 const cargarSiigo=async(ids:string[])=>{
  const {data:ms}=await supabase.rpc('gastos_movimientos_caja',{p_ids:ids});
  const map:Record<string,MovG>={};for(const m of (ms||[]) as MovG[])if(!map[m.origen_id])map[m.origen_id]=m;setMovG(map);
  const mids=Object.values(map).map(m=>m.id);if(mids.length){const {data:c}=await supabase.rpc('siigo_compras_estado',{p_ids:mids});setCompraG((c||{}) as Record<string,CompraG>);}else setCompraG({});
  return map;
 };
 const [gastos,setGastos]=useState<Gasto[]|null>(null),[movs,setMovs]=useState<Mov[]>([]),[deudas,setDeudas]=useState<Deuda[]>([]),[finanzas,setFinanzas]=useState(false);
 const [sedes,setSedes]=useState<Sede[]>([]),[cuentas,setCuentas]=useState<CashAccount[]>([]),[error,setError]=useState('');
 const [editar,setEditar]=useState<Gasto|null>(null);
 // From Pagos fijos › «Registrar en Gastos»: the form opens filled in and the expense pays that installment.
 const [pagoFijo,setPagoFijo]=useState<PagoFijoPrefill|null>(null);
 useEffect(()=>{const q=new URLSearchParams(window.location.search);const id=q.get('pago_fijo');if(id)queueMicrotask(()=>setPagoFijo({id,sede_id:q.get('sede')||'',categoria:q.get('categoria')||'',valor:q.get('valor')||'',beneficiario:q.get('proveedor')||'',descripcion:q.get('concepto')||''}));},[]);
 const [nuevo,setNuevo]=useState(false),[nuevoMov,setNuevoMov]=useState(false),[saldoSedes,setSaldoSedes]=useState(false),[socios,setSocios]=useState<Socios|null>(null),[nuevoSocio,setNuevoSocio]=useState<'mov'|'saldo'|null>(null);
 const load=useCallback(async()=>{
  const [{data:g,error:e},{data:s},{data:k},{data:m,error:em},{data:ps}]=await Promise.all([supabase.rpc('gastos_listar',{p_desde:desde,p_hasta:hasta}),supabase.rpc('gastos_sedes'),
   supabase.rpc('cuentas_dinero_lista'),supabase.rpc('entre_sedes_listar',{p_desde:desde,p_hasta:hasta}),supabase.rpc('prestamos_socios_listar')]);
  setSocios((ps as Socios|null)||null);
  if(e)setError(e.message);else{setError('');setGastos((g||[]) as Gasto[]);
   // What each expense already has in Siigo (Configuración › Facturación por sede).
   const ids=((g||[]) as Gasto[]).map(x=>x.id);if(ids.length){const {data:sg}=await supabase.rpc('siigo_gastos_registrados',{p_ids:ids});setSiigoG((sg||{}) as typeof siigoG);void cargarSiigo(ids);}}
  setSedes((s||[]) as Sede[]);setCuentas((Array.isArray(k)?k:[]) as CashAccount[]);
  setFinanzas(!em);if(!em&&m){const x=m as {movimientos:Mov[];deudas:Deuda[]};setMovs(x.movimientos||[]);setDeudas(x.deudas||[]);}
 },[desde,hasta]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const visibles=useMemo(()=>(gastos||[]).filter(g=>filtro==='todas'||(filtro==='admin'?!g.sede_id:g.sede_id===filtro)),[gastos,filtro]);
 const activos=visibles.filter(g=>!g.anulado),soloGastos=activos.filter(g=>g.clase==='gasto'),retiros=activos.filter(g=>g.clase==='retiro_utilidades');
 const porCategoria=Object.entries(soloGastos.reduce<Record<string,number>>((a,g)=>({...a,[g.categoria]:(a[g.categoria]||0)+Number(g.valor)}),{})).sort((a,b)=>b[1]-a[1]);
 const porSede=Object.entries(soloGastos.reduce<Record<string,number>>((a,g)=>({...a,[g.sede]:(a[g.sede]||0)+Number(g.valor)}),{})).sort((a,b)=>b[1]-a[1]);
 const anular=async(fn:'gastos_anular'|'entre_sedes_anular'|'prestamos_socios_anular',id:string)=>{
  const motivoAnul=prompt('Motivo de la anulación (también se anula en Cierres de caja):');if(!motivoAnul)return;
  const {error:e}=await supabase.rpc(fn,{p_id:id,p_motivo:motivoAnul});if(e)alert(e.message);else void load();
 };
 const dmy=(d:string)=>d.split('-').reverse().join('/'),periodo=`Del ${dmy(desde)} al ${dmy(hasta)}`;
 const filtroNombre=filtro==='todas'?'Todas las sedes':filtro==='admin'?'Administración':sedes.find(x=>x.id===filtro)?.nombre||'';
 // «PDF con soportes»: every receipt of the rows shown (main and extra ones), opened through the same receipt API as the button.
 const soportesDe=(rows:{fecha:string;comprobante_path:string|null;comprobantes_extra?:string[]|null;anulado:boolean}[],titulo:(r:never)=>string):ReporteSoporte[]=>rows.filter(r=>!r.anulado).flatMap(r=>{const ps=[r.comprobante_path,...(r.comprobantes_extra||[])].filter((x):x is string=>!!x);
  return ps.map((path,i)=>({titulo:`${titulo(r as never)}${ps.length>1?` · comprobante ${i+1} de ${ps.length}`:''}`,path,abrir:async()=>(await api({accion:'ver',path})).url as string}));});
 const reporte=():Reporte|null=>{
  if(tab==='gastos'){
   const filas=visibles.map(g=>[dmy(g.fecha),g.sede,g.clase==='retiro_utilidades'?'Retiro de utilidades':'Gasto',g.categoria,g.descripcion,g.beneficiario||'',g.medio,g.cuenta||'',g.anulado?0:Number(g.valor),g.registrado_por||'',g.anulado?`Anulado: ${g.motivo_anulacion||''}`:'']);
   return {titulo:'Salidas de dinero · Gastos',sede:filtroNombre,periodo,archivo:nombreArchivo('gastos',filtroNombre,desde,hasta),
    resumen:[['Gastos del periodo',soloGastos.reduce((a,g)=>a+Number(g.valor),0)],['Retiros de utilidades',retiros.reduce((a,g)=>a+Number(g.valor),0)],...porSede.map(([k,v])=>[`Gastos · ${k}`,v] as [string,number])],
    soportes:soportesDe(visibles,(g:Gasto)=>`${dmy(g.fecha)} · ${g.sede} · ${g.categoria} · ${cop(Number(g.valor))} · ${g.beneficiario||g.descripcion}`),
    tablas:[...(porCategoria.length?[{titulo:'Por categoría',columnas:[{t:'Categoría'},{t:'Valor',tipo:'dinero' as const}],filas:porCategoria.map(([k,v])=>[k,v]),totales:['Total',porCategoria.reduce((a,[,v])=>a+Number(v),0)]}]:[]),
     {titulo:`Detalle (${visibles.length})`,columnas:[{t:'Fecha',ancho:9},{t:'Sede',ancho:12},{t:'Clase',ancho:10},{t:'Categoría',ancho:14},{t:'Descripción',ancho:28},{t:'Beneficiario',ancho:14},{t:'Medio',ancho:11},{t:'Cuenta',ancho:14},{t:'Valor',tipo:'dinero',ancho:12},{t:'Registró',ancho:12},{t:'Estado',ancho:12}],filas,totales:['Total','','','','','','','',sumaColumna(filas,8),'','']}]};
  }
  if(tab==='sedes'){
   const filas=movs.map(m=>[dmy(m.fecha),TIPOS[m.tipo],m.origen,m.cuenta_origen||'',m.destino,m.cuenta_destino||'',m.anulado?0:Number(m.valor),m.descripcion||'',m.anulado?`Anulado: ${m.motivo_anulacion||''}`:'']);
   return {titulo:'Salidas de dinero · Entre sedes',periodo,archivo:nombreArchivo('entre-sedes',desde,hasta),soportes:soportesDe(movs,(m:Mov)=>`${dmy(m.fecha)} · ${TIPOS[m.tipo]} · ${m.origen} → ${m.destino} · ${cop(Number(m.valor))}`),
    tablas:[{titulo:'Préstamos pendientes entre sedes',columnas:[{t:'Sede que debe'},{t:'Le debe a'},{t:'Saldo',tipo:'dinero'}],filas:deudas.map(d=>[d.deudor,d.acreedor,Number(d.saldo)])},
     {titulo:`Movimientos (${movs.length})`,columnas:[{t:'Fecha',ancho:9},{t:'Tipo',ancho:14},{t:'Origen',ancho:12},{t:'Cuenta origen',ancho:14},{t:'Destino',ancho:12},{t:'Cuenta destino',ancho:14},{t:'Valor',tipo:'dinero',ancho:12},{t:'Descripción',ancho:24},{t:'Estado',ancho:12}],filas,totales:['Total','','','','','',sumaColumna(filas,6),'','']}]};
  }
  if(tab==='socios'&&socios){
   const filas=socios.movimientos.map(m=>[dmy(m.fecha),TIPOS_SOCIO[m.tipo],m.socio,m.sede,m.cuenta||'',m.anulado?0:Number(m.valor),m.descripcion||'',m.anulado?`Anulado: ${m.motivo_anulacion||''}`:'']);
   return {titulo:'Salidas de dinero · Préstamos de socios',archivo:nombreArchivo('prestamos-socios'),soportes:soportesDe(socios.movimientos,(m:MovSocio)=>`${dmy(m.fecha)} · ${TIPOS_SOCIO[m.tipo]} · ${m.socio} · ${cop(Number(m.valor))}`),
    tablas:[{titulo:'Saldos por socio',columnas:[{t:'Socio'},{t:'Sede'},{t:'Saldo',tipo:'dinero'}],filas:socios.saldos.map(x=>[x.socio,x.sede,Number(x.saldo)])},
     {titulo:`Movimientos (${filas.length})`,columnas:[{t:'Fecha',ancho:9},{t:'Tipo',ancho:16},{t:'Socio',ancho:14},{t:'Sede',ancho:12},{t:'Cuenta',ancho:14},{t:'Valor',tipo:'dinero',ancho:12},{t:'Descripción',ancho:26},{t:'Estado',ancho:12}],filas}]};
  }
  return null;
 };
 return <div className="space-y-4">
  <AvisarFinanzas finanzas={finanzas} setFinanzasTop={setFinanzasTop}/>
  {/* Toolbar: dates and filter on the left; download and the main action of this tab on the right. */}
  <div className="flex flex-wrap gap-2 items-center bg-white border border-gray-100 rounded-2xl p-2">
   <label className="text-xs font-bold text-gray-600 flex items-center gap-1">Desde<input type="date" className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm bg-white" value={desde} max={hasta} onChange={e=>e.target.value&&setDesde(e.target.value)}/></label>
   <label className="text-xs font-bold text-gray-600 flex items-center gap-1">Hasta<input type="date" className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm bg-white" value={hasta} min={desde} onChange={e=>e.target.value&&setHasta(e.target.value)}/></label>
   {tab!=='resultados'&&<DescargarReporte conSoportes disabled={tab==='gastos'&&!gastos} reporte={reporte}/>}
   {tab==='gastos'&&<select className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm bg-white" value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="todas">Todas</option>{finanzas&&<option value="admin">Administración</option>}{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select>}
   {tab==='sedes'&&<button type="button" onClick={()=>setSaldoSedes(true)} className="ml-auto px-4 py-2 rounded-xl border bg-white text-gray-700 text-sm font-black">+ Saldo inicial al 30/10</button>}
   {tab==='socios'&&socios?.puede_registrar&&<button type="button" onClick={()=>setNuevoSocio('saldo')} className="ml-auto px-4 py-2 rounded-xl border bg-white text-gray-700 text-sm font-black">+ Saldo inicial al 30/10</button>}
   {tab!=='resultados'&&(tab!=='socios'||socios?.puede_registrar)&&<button type="button" onClick={()=>tab==='gastos'?setNuevo(true):tab==='sedes'?setNuevoMov(true):setNuevoSocio('mov')} className={`${tab==='gastos'?'ml-auto ':''}px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black`}>{tab==='gastos'?'+ Registrar gasto':tab==='sedes'?'+ Registrar movimiento':'+ Préstamo o devolución'}</button>}</div>
  {error&&<p role="alert" className="text-red-600 text-sm font-bold">{error}</p>}
  {tab==='gastos'&&<>
   <div className="grid sm:grid-cols-3 gap-3">
    <div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500">Gastos del periodo</p><p className="text-2xl font-black text-gray-900">{cop(soloGastos.reduce((a,g)=>a+Number(g.valor),0))}</p><p className="text-xs text-gray-400">{soloGastos.length} registros</p></div>
    <div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500">Por sede</p>{porSede.length?porSede.map(([k,v])=><p key={k} className="text-sm flex justify-between"><span>{k}</span><b>{cop(v)}</b></p>):<p className="text-sm text-gray-400">—</p>}</div>
    <div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500">Retiros de utilidades</p><p className="text-2xl font-black text-violet-700">{cop(retiros.reduce((a,g)=>a+Number(g.valor),0))}</p><p className="text-xs text-gray-400">Aparte de los gastos</p></div>
   </div>
   {porCategoria.length>0&&<div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500 mb-2">Por categoría</p><div className="grid sm:grid-cols-2 gap-x-6">{porCategoria.map(([k,v])=><p key={k} className="text-sm flex justify-between border-b py-1"><span>{k}</span><b>{cop(v)}</b></p>)}</div></div>}
   <div className="bg-white rounded-2xl border p-4">
    {!gastos?<p className="text-sm text-gray-400">Cargando…</p>:!visibles.length?<p className="text-sm text-gray-400">No hay gastos en estas fechas.</p>:visibles.map(g=><div key={g.id} className={`flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 ${g.anulado?'opacity-50 line-through':''}`}>
     <div className="min-w-0"><p className="font-black text-sm text-gray-900">{g.clase==='retiro_utilidades'?'💜 ':''}{g.categoria} · {cop(g.valor)} <span className="text-xs font-bold text-gray-400">· {g.sede} · {fecha(g.fecha)}</span></p>
      <p className="text-xs text-gray-500">{g.descripcion}{g.beneficiario?` · ${g.beneficiario}`:''} · {g.medio}{g.cuenta?` · ${g.cuenta}`:''}{g.registrado_por?` · por ${g.registrado_por}`:''}{g.anulado&&g.motivo_anulacion?` · anulado: ${g.motivo_anulacion}`:''}</p></div>
     <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void verComprobante(g.comprobante_path)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante</button>
      {(g.comprobantes_extra||[]).map((c,i)=><button key={c} type="button" onClick={()=>void verComprobante(c)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante {i+2}</button>)}
      {!g.anulado&&(siigoG[g.id]||!movG[g.id]?<SiigoGasto gastoId={g.id} beneficiario={g.beneficiario} estado={siigoG[g.id]} onDone={()=>void load()}/>
       :(()=>{const c=compraG[movG[g.id].id];return c?.estado==='enviado'?<span title={c.error||''} className="px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-50 text-emerald-700">Siigo: enviado{c.numero?` ${c.numero}`:''}</span>
        :<button type="button" title={c?.error||(c?'Guardado para Siigo: se envía al cerrar la caja del día. Puedes corregirlo.':'Elige compra o documento soporte, la cuenta y la forma de pago.')} onClick={()=>setSiigoAbrir({mov:movG[g.id],beneficiario:g.beneficiario})} className={`px-3 py-1.5 rounded-xl border text-xs font-black ${c?.estado==='error'?'text-rose-700 border-rose-200':c?'text-amber-700':'text-indigo-700'}`}>{c?.estado==='error'?'Siigo: corregir error':c?'Siigo: guardado · corregir':'Enviar a Siigo'}</button>;})())}
      {!g.anulado&&g.puede_editar&&<button type="button" onClick={()=>setEditar(g)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-blue-700">Editar</button>}
      {!g.anulado&&<button type="button" onClick={()=>void anular('gastos_anular',g.id)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-red-600">Anular</button>}</div></div>)}
   </div></>}
  {tab==='sedes'&&finanzas&&<>
   <div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500 mb-2">Préstamos pendientes entre sedes</p>
    {deudas.length?deudas.map(d=><p key={d.deudor+d.acreedor} className="text-sm"><b>{d.deudor}</b> le debe a <b>{d.acreedor}</b>: <b className="text-red-600">{cop(d.saldo)}</b></p>):<p className="text-sm text-gray-400">Ninguna sede le debe a otra.</p>}</div>
   <div className="bg-white rounded-2xl border p-4">{!movs.length?<p className="text-sm text-gray-400">No hay movimientos entre sedes en estas fechas.</p>:movs.map(m=><div key={m.id} className={`flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 ${m.anulado?'opacity-50 line-through':''}`}>
    <div><p className="font-black text-sm text-gray-900">{TIPOS[m.tipo]} · {cop(m.valor)} <span className="text-xs font-bold text-gray-400">· {fecha(m.fecha)}</span></p>
     <p className="text-xs text-gray-500">{m.tipo==='saldo_inicial'?`${m.destino} le debía a ${m.origen}`:m.tipo==='gasto_compartido'?`${m.destino} le debe a ${m.origen}`:`${m.origen} (${m.cuenta_origen}) → ${m.destino} (${m.cuenta_destino})`}{m.descripcion?` · ${m.descripcion}`:''}{m.anulado&&m.motivo_anulacion?` · anulado: ${m.motivo_anulacion}`:''}</p></div>
    <div className="flex flex-wrap gap-2">{m.comprobante_path&&<button type="button" onClick={()=>void verComprobante(m.comprobante_path!)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante</button>}{(m.comprobantes_extra||[]).map((c,i)=><button key={c} type="button" onClick={()=>void verComprobante(c)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante {i+2}</button>)}
     {!m.anulado&&<button type="button" onClick={()=>void anular('entre_sedes_anular',m.id)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-red-600">Anular</button>}</div></div>)}</div></>}
  {tab==='resultados'&&<EstadoResultados desde={desde} hasta={hasta} finanzas={finanzas}/>}
  {tab==='socios'&&<>
   <div className="bg-white rounded-2xl border p-4"><p className="text-xs font-bold text-gray-500 mb-2">Lo que cada sede le debe a cada socio (préstamos sin interés)</p>
    {!socios?<p className="text-sm text-gray-400">Cargando…</p>:socios.saldos.length?socios.saldos.map(d=><p key={d.socio+d.sede} className="text-sm"><b>{d.sede}</b> le debe a <b>{d.socio}</b>: <b className={d.saldo>0?'text-red-600':'text-emerald-700'}>{cop(d.saldo)}</b>{d.saldo<0?' (le devolvió de más)':''}</p>)
     :<p className="text-sm text-gray-400">Ninguna sede le debe a un socio.</p>}</div>
   <div className="bg-white rounded-2xl border p-4">{!socios?.movimientos.length?<p className="text-sm text-gray-400">Aún no hay préstamos de socios registrados.</p>:socios.movimientos.map(m=><div key={m.id} className={`flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 ${m.anulado?'opacity-50 line-through':''}`}>
    <div><p className="font-black text-sm text-gray-900">{TIPOS_SOCIO[m.tipo]} · {cop(m.valor)} <span className="text-xs font-bold text-gray-400">· {fecha(m.fecha)}</span></p>
     <p className="text-xs text-gray-500">{m.socio} · {m.sede}{m.cuenta?` · ${m.cuenta}`:''}{m.descripcion?` · ${m.descripcion}`:''}{m.anulado&&m.motivo_anulacion?` · anulado: ${m.motivo_anulacion}`:''}</p></div>
    <div className="flex flex-wrap gap-2">{m.comprobante_path&&<button type="button" onClick={()=>void verComprobante(m.comprobante_path!)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante</button>}{(m.comprobantes_extra||[]).map((c,i)=><button key={c} type="button" onClick={()=>void verComprobante(c)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-gray-600">Comprobante {i+2}</button>)}
     {!m.anulado&&socios.puede_registrar&&<button type="button" onClick={()=>void anular('prestamos_socios_anular',m.id)} className="px-3 py-1.5 rounded-xl border text-xs font-black text-red-600">Anular</button>}</div></div>)}</div></>}
  {saldoSedes&&<FormSaldoSedes sedes={sedes} onClose={()=>setSaldoSedes(false)} onDone={()=>{setSaldoSedes(false);void load();}}/>}
  {nuevoSocio&&<FormSocio modo={nuevoSocio} sedes={sedes} cuentas={cuentas} onClose={()=>setNuevoSocio(null)} onDone={()=>{setNuevoSocio(null);void load();}}/>}
  {editar&&<FormEditarGasto g={editar} sedes={sedes} cuentas={cuentas} enSiigo={!!siigoG[editar.id]&&siigoG[editar.id].estado!=='anulado'} onClose={()=>setEditar(null)} onDone={()=>{setEditar(null);void load();}}/>}
  {(nuevo||!!pagoFijo)&&<FormGasto sedes={sedes} cuentas={cuentas} finanzas={finanzas} pagoFijo={pagoFijo} onClose={()=>{setNuevo(false);setPagoFijo(null);}} onDone={async(gid?:string,beneficiario?:string|null)=>{setNuevo(false);setPagoFijo(null);void load();
   // Right after registering, the Siigo data is asked in the same flow (contadora's request): no second trip to send it.
   if(gid){const map=await cargarSiigo([gid]);if(map[gid])setSiigoAbrir({mov:map[gid],beneficiario:beneficiario||null});}}}/>}
  {siigoAbrir&&<SiigoCompra movimiento={siigoAbrir.mov} proveedor={{nombre:siigoAbrir.beneficiario}} existente={(compraG[siigoAbrir.mov.id]?.datos||null) as never} onClose={()=>setSiigoAbrir(null)} onDone={m=>{setSiigoAbrir(null);window.alert(m);void load();}}/>}
  {nuevoMov&&<FormMovimiento cuentas={cuentas} onClose={()=>setNuevoMov(false)} onDone={()=>{setNuevoMov(false);void load();}}/>}
 </div>;
}

function Modal({titulo,children,onClose}:{titulo:string;children:React.ReactNode;onClose:()=>void}){
 return <div className="fixed inset-0 z-[120] bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
  <div className="bg-white rounded-2xl p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3" onClick={e=>e.stopPropagation()}>
   <p className="font-black text-lg text-gray-900">{titulo}</p>{children}
  </div>
 </div>;
}

type PagoFijoPrefill={id:string;sede_id:string;categoria:string;valor:string;beneficiario:string;descripcion:string};
const FRECUENCIAS:[string,string][]=[['mensual','Mensual'],['bimestral','Cada 2 meses'],['trimestral','Cada 3 meses'],['semestral','Cada 6 meses'],['anual','Anual']];
function FormGasto({sedes,cuentas,finanzas,onClose,onDone,pagoFijo}:{sedes:Sede[];cuentas:CashAccount[];finanzas:boolean;onClose:()=>void;onDone:(gid?:string,beneficiario?:string|null)=>void;pagoFijo?:PagoFijoPrefill|null}){
 const [f,setF]=useState({clase:'gasto',sede_id:pagoFijo?.sede_id||(sedes.length===1&&!finanzas?sedes[0].id:''),categoria:pagoFijo?.categoria||CATEGORIAS[0],fecha:hoyBogota(),valor:pagoFijo?.valor?String(Math.round(Number(pagoFijo.valor))):'',medio:'Transferencia',cuenta_id:'',beneficiario:pagoFijo?.beneficiario||'',descripcion:pagoFijo?.descripcion||''});
 // Shared among stores (owner's order, 22/12/2026): the paying store keeps the expense, the others owe it their part in Entre sedes.
 const [compartido,setCompartido]=useState(false),[reparto,setReparto]=useState<Record<string,string>>({}),[fijo,setFijo]=useState('');
 const iguales=(ids:string[])=>{const n=ids.length,t=Number(f.valor)||0,base=n?Math.floor(t/n):0;setReparto(Object.fromEntries(ids.map((id,i)=>[id,String(i===0?t-base*(n-1):base)])));};
 const sumaReparto=Object.values(reparto).reduce((a,v)=>a+(Number(v)||0),0),repartoOk=!compartido||(Object.keys(reparto).length>=2&&sumaReparto===Number(f.valor));
 const [archivos,setArchivos]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const archivo=archivos[0]||null;
 // Suppliers registered in the ERP (name and service) to pick from; another name can still be typed.
 const [proveedores,setProveedores]=useState<{nombre:string;tipo_servicio:string|null}[]>([]);
 useEffect(()=>{void supabase.rpc('gastos_proveedores').then(({data})=>setProveedores((data||[]) as {nombre:string;tipo_servicio:string|null}[]));},[]);
 // Any active bank account or wallet can pay an expense (the store whose account it is gets the egreso in its cash register);
 // the store's own accounts first, then the others. Deposit accounts never.
 const opciones=f.medio==='Efectivo'?[]:cuentas.filter(c=>c.activo&&c.tipo!=='efectivo'&&!c.solo_depositos)
  .sort((x,y)=>Number(y.sede_id===f.sede_id)-Number(x.sede_id===f.sede_id)||String(x.sede||'').localeCompare(String(y.sede||'')));
 const pideCuenta=needsAccount(f.medio,opciones),sinSede=!f.sede_id&&f.medio==='Efectivo';
 const guardar=async()=>{
  if(!archivo)return;setBusy(true);setError('');
  try{
   const cuenta=f.medio==='Efectivo'?null:f.cuenta_id||null;
   // Several receipts allowed (owner's order, 10/12/2026): the first is the main one, the rest go in comprobantes_extra.
   const rutas:string[]=[];for(const x of archivos)rutas.push(await subir(x,{sede_id:f.sede_id||null,cuenta_id:cuenta,medio:f.medio}));
   const {data:gid,error:e}=await supabase.rpc('gastos_registrar',{p:{...f,sede_id:f.sede_id||null,cuenta_id:cuenta,valor:Number(f.valor),comprobante_path:rutas[0],comprobantes_extra:rutas.slice(1),
    ...(compartido?{reparto:Object.entries(reparto).map(([sede_id,v])=>({sede_id,valor:Number(v)||0}))}:{}),...(fijo&&!pagoFijo?{fijo:{frecuencia:fijo}}:{})}});
   if(e)throw e;let pf='';
   if(pagoFijo){const {error:ev}=await supabase.rpc('pagos_fijos_vincular',{p_cuota:pagoFijo.id,p_gasto:gid});pf=ev?`El gasto quedó registrado, pero no se pudo marcar el pago fijo: ${ev.message}`:'Pago fijo marcado como pagado con este gasto.';}
   else if(!fijo)pf=await ofrecerPagoFijo({gasto:gid as string});
   else pf='Gasto fijo creado en Pagos fijos: este mes queda pagado y los próximos vencimientos aparecen en el calendario.';if(pf)window.alert(pf);setBusy(false);onDone(gid as string,f.beneficiario||null);return true;
  }catch(e){const m=motivo(e,'No se pudo registrar el gasto.');setError(m);setCerrado(/ya está cerrada/i.test(m));}
  setBusy(false);return false;
 };
 // The cash day of that date is closed: the store whose cash register gets the expense (its account's store, or the expense's store).
 const [cerrado,setCerrado]=useState(false),[aviso,setAviso]=useState('');
 const sedeCaja=f.medio==='Efectivo'?f.sede_id:(cuentas.find(c=>c.id===f.cuenta_id)?.sede_id||f.sede_id);
 const nombreSedeCaja=sedes.find(x=>x.id===sedeCaja)?.nombre||cuentas.find(c=>c.sede_id===sedeCaja)?.sede||'la sede';
 const reabrirYRegistrar=async()=>{
  const m=window.prompt(`Motivo para reabrir la caja de ${nombreSedeCaja} del ${f.fecha.split('-').reverse().join('/')} (mínimo 5 caracteres):`,'Registrar gasto pagado ese día');
  if(m===null)return;setBusy(true);setError('');
  const {error:e}=await supabase.rpc('reabrir_caja',{p_sede:sedeCaja,p_fecha:f.fecha,p_motivo:m});
  setBusy(false);
  if(e){setError(e.message);return;}
  setCerrado(false);setAviso(`Caja de ${nombreSedeCaja} del ${f.fecha.split('-').reverse().join('/')} reabierta. Al terminar, ciérrala de nuevo en Finanzas › Cierres de caja.`);
  if(await guardar())window.alert(`Gasto registrado. Ahora vuelve a cerrar la caja de ${nombreSedeCaja} del ${f.fecha.split('-').reverse().join('/')} en Finanzas › Cierres de caja.`);
 };
 return <Modal titulo="Registrar gasto" onClose={onClose}>
  <p className="text-xs text-gray-500">Si sale de la caja o de una cuenta de una sede, queda también como egreso en sus Cierres de caja: la fecha debe ser de los últimos 31 días y ese día de caja debe estar abierto.</p>
  <div className="grid sm:grid-cols-2 gap-3">
   {finanzas&&<label className="text-xs font-bold text-gray-600">Tipo<select className={input} value={f.clase} onChange={e=>setF({...f,clase:e.target.value})}><option value="gasto">Gasto</option><option value="retiro_utilidades">Retiro de utilidades (socios)</option></select></label>}
   <label className="text-xs font-bold text-gray-600">¿De quién es el gasto?<select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value,cuenta_id:''})}>{finanzas?<option value="">Administración general</option>:<option value="">Elige la sede</option>}{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   {f.clase==='gasto'&&<label className="text-xs font-bold text-gray-600">Categoría<ConfigSelect lista="gastos_categorias" className={input} placeholder={null} value={f.categoria} onChange={v=>setF(p=>({...p,categoria:v}))}/></label>}
   <label className="text-xs font-bold text-gray-600">Fecha<input type="date" className={input} value={f.fecha} max={hoyBogota()} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Valor<MoneyInput className={input} inputMode="numeric" value={f.valor} onChange={e=>setF({...f,valor:e.target.value.replace(/\D/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">Medio<select className={input} value={f.medio} onChange={e=>setF({...f,medio:e.target.value,cuenta_id:''})}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
   {f.medio!=='Efectivo'&&opciones.length>0&&<label className="text-xs font-bold text-gray-600">¿De qué cuenta salió?<select className={input} value={f.cuenta_id} onChange={e=>setF({...f,cuenta_id:e.target.value})}><option value="">{pideCuenta?'Elige la cuenta':'Sin cuenta'}</option>{opciones.map(o=><option key={o.id} value={o.id}>{accountLabel(o)} ({o.sede||'todas las sedes'})</option>)}</select></label>}
   <label className="text-xs font-bold text-gray-600">A quién se pagó<input className={input} maxLength={120} list="gastos-proveedores" value={f.beneficiario} onChange={e=>setF({...f,beneficiario:e.target.value})} placeholder="Elige un proveedor o escribe el nombre"/><datalist id="gastos-proveedores">{proveedores.map(p=><option key={p.nombre} value={p.nombre}>{p.tipo_servicio||'Proveedor'}</option>)}</datalist></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Descripción<input className={input} maxLength={500} value={f.descripcion} onChange={e=>setF({...f,descripcion:e.target.value})} placeholder="Ej.: pago honorarios contador noviembre"/></label>
   {f.clase==='gasto'&&f.sede_id&&sedes.length>1&&<div className="sm:col-span-2 rounded-xl border border-gray-200 p-3 space-y-2">
    <label className="text-xs font-bold text-gray-600 flex items-center gap-2"><input type="checkbox" checked={compartido} onChange={e=>{setCompartido(e.target.checked);if(e.target.checked)iguales(sedes.map(s=>s.id));else setReparto({});}}/>¿Lo asumen varias sedes? (la sede elegida arriba es la que pagó)</label>
    {compartido&&<><div className="grid sm:grid-cols-2 gap-2">{sedes.map(s=><label key={s.id} className="text-xs font-bold text-gray-600 flex items-center gap-2"><input type="checkbox" checked={s.id in reparto} onChange={e=>{const ids=e.target.checked?[...Object.keys(reparto),s.id]:Object.keys(reparto).filter(x=>x!==s.id);iguales(ids);}}/>{s.nombre}{s.id===f.sede_id?' (pagó)':''}{s.id in reparto&&<MoneyInput className={input} inputMode="numeric" value={reparto[s.id]} onChange={e=>setReparto({...reparto,[s.id]:e.target.value.replace(/\D/g,'')})}/>}</label>)}</div>
     <div className="flex flex-wrap items-center gap-2 text-xs"><button type="button" className="px-3 py-1 rounded-lg border font-black" onClick={()=>iguales(Object.keys(reparto))}>Repartir en partes iguales</button><span className={repartoOk?'text-emerald-700 font-bold':'text-red-600 font-bold'}>Suma {cop(sumaReparto)} de {cop(Number(f.valor)||0)}</span></div>
     <p className="text-xs text-gray-500">El gasto queda una sola vez, en la sede que pagó, y solo ese se envía a Siigo. Las demás sedes quedan debiéndole su parte en Entre sedes; cuando paguen, se registra como «Devolución o pago de deuda».</p></>}
   </div>}
   {f.clase==='gasto'&&f.sede_id&&!pagoFijo&&<label className="text-xs font-bold text-gray-600">¿Es un gasto fijo o recurrente?<select className={input} value={fijo} onChange={e=>setFijo(e.target.value)}><option value="">No</option>{FRECUENCIAS.map(([k,v])=><option key={k} value={k}>Sí · {v}</option>)}</select></label>}
   {pagoFijo&&<p className="sm:col-span-2 text-xs font-bold text-emerald-700">Este gasto paga el pago fijo «{pagoFijo.descripcion}»: al guardarlo queda marcado como pagado en Pagos fijos.</p>}
   <label className="text-xs font-bold text-gray-600 sm:col-span-2"><Comprobantes archivos={archivos} setArchivos={setArchivos}/></label>
  </div>
  {sinSede&&<p className="text-amber-700 text-xs font-bold">Un gasto en efectivo sale de la caja menor de una sede: elige la sede.</p>}
  {error&&!cerrado&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  {cerrado&&<div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm">
   <p className="font-black text-amber-900">La caja de {nombreSedeCaja} del {f.fecha.split('-').reverse().join('/')} ya está cerrada.</p>
   <p className="text-amber-900">Para registrar el gasto en esa fecha hay que reabrir ese día. Elige una opción:</p>
   <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy} onClick={()=>void reabrirYRegistrar()} className="px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-black disabled:opacity-40">1. Reabrir ese día y registrar el gasto</button>
    <button type="button" disabled={busy} onClick={()=>{setF(x=>({...x,fecha:hoyBogota(),descripcion:x.descripcion.includes('Pagado el')?x.descripcion:`${x.descripcion} (pagado el ${x.fecha.split('-').reverse().join('/')})`}));setCerrado(false);setError('');}} className="px-3 py-2 rounded-xl border border-amber-400 bg-white text-amber-900 text-xs font-black">2. Usar la fecha de hoy</button>
   </div>
   <p className="text-xs text-amber-800">Con la opción 1, al terminar vuelve a cerrar ese día en <a href="/dashboard/caja" target="_blank" rel="noopener" className="underline font-bold">Finanzas › Cierres de caja</a> (si fue por transferencia, el efectivo del día no cambia). Con la opción 2, el gasto queda con fecha de hoy y en la descripción se anota el día real.</p>
  </div>}
  {aviso&&<p className="text-emerald-700 text-xs font-bold">{aviso}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!archivo||!Number(f.valor)||f.descripcion.trim().length<3||(pideCuenta&&!f.cuenta_id)||sinSede||(!finanzas&&!f.sede_id)||!repartoOk} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Registrando…':'Registrar gasto'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

/** Edit a registered expense (owner's order, 10/12/2026): everything but the store and the type; its Cierres de caja egreso follows. */
function FormEditarGasto({g,sedes,cuentas,enSiigo,onClose,onDone}:{g:Gasto;sedes:Sede[];cuentas:CashAccount[];enSiigo:boolean;onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({sede_id:g.sede_id||'',categoria:g.categoria,fecha:g.fecha,valor:String(Math.round(Number(g.valor))),medio:g.medio,cuenta_id:g.cuenta_id||'',beneficiario:g.beneficiario||'',descripcion:g.descripcion});
 const [actuales,setActuales]=useState<string[]>([g.comprobante_path,...(g.comprobantes_extra||[])].filter(Boolean));
 const [archivos,setArchivos]=useState<File[]>([]),[motivoCambio,setMotivoCambio]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const opciones=f.medio==='Efectivo'?[]:cuentas.filter(c=>(c.activo||c.id===f.cuenta_id)&&c.tipo!=='efectivo'&&!c.solo_depositos)
  .sort((x,y)=>Number(y.sede_id===f.sede_id)-Number(x.sede_id===f.sede_id)||String(x.sede||'').localeCompare(String(y.sede||'')));
 const pideCuenta=needsAccount(f.medio,opciones),total=actuales.length+archivos.length;
 const guardar=async()=>{
  setBusy(true);setError('');
  try{
   const cuenta=f.medio==='Efectivo'?null:f.cuenta_id||null;
   const nuevas:string[]=[];for(const x of archivos)nuevas.push(await subir(x,{sede_id:f.sede_id||null,cuenta_id:cuenta,medio:f.medio}));
   const todas=[...actuales,...nuevas];
   const {error:e}=await supabase.rpc('gastos_editar',{p_id:g.id,p:{...f,sede_id:f.sede_id||null,cuenta_id:cuenta,valor:Number(f.valor),comprobante_path:todas[0],comprobantes_extra:todas.slice(1)},p_motivo:motivoCambio});
   if(e)throw e;setBusy(false);onDone();
  }catch(e){setError(motivo(e,'No se pudo guardar el cambio.'));setBusy(false);}
 };
 return <Modal titulo="Editar gasto" onClose={onClose}>
  <p className="text-xs text-gray-500">El cambio también corrige el egreso en Cierres de caja (ese día debe estar abierto). Puedes cambiar de quién es el gasto si sigue saliendo de la misma caja o cuenta.{enSiigo?' Este gasto ya pasó a Siigo: solo cambia la descripción, a quién se pagó y los comprobantes.':''}</p>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">¿De quién es el gasto?<select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Administración general</option>{sedes.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
   {g.clase==='gasto'&&<label className="text-xs font-bold text-gray-600">Categoría<ConfigSelect lista="gastos_categorias" className={input} placeholder={null} value={f.categoria} onChange={v=>setF(p=>({...p,categoria:v}))}/></label>}
   <label className="text-xs font-bold text-gray-600">Fecha<input type="date" className={input} value={f.fecha} max={hoyBogota()} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600">Valor<MoneyInput className={input} inputMode="numeric" value={f.valor} onChange={e=>setF({...f,valor:e.target.value.replace(/\D/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">Medio<select className={input} value={f.medio} onChange={e=>setF({...f,medio:e.target.value,cuenta_id:''})}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
   {f.medio!=='Efectivo'&&opciones.length>0&&<label className="text-xs font-bold text-gray-600">¿De qué cuenta salió?<select className={input} value={f.cuenta_id} onChange={e=>setF({...f,cuenta_id:e.target.value})}><option value="">{pideCuenta?'Elige la cuenta':'Sin cuenta'}</option>{opciones.map(o=><option key={o.id} value={o.id}>{accountLabel(o)} ({o.sede||'todas las sedes'})</option>)}</select></label>}
   <label className="text-xs font-bold text-gray-600">A quién se pagó<input className={input} maxLength={120} value={f.beneficiario} onChange={e=>setF({...f,beneficiario:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Descripción<input className={input} maxLength={500} value={f.descripcion} onChange={e=>setF({...f,descripcion:e.target.value})}/></label>
   <div className="text-xs font-bold text-gray-600 sm:col-span-2">Comprobantes actuales{actuales.length?<span className="block mt-1 font-normal">{actuales.map((c,i)=><span key={c} className="inline-flex items-center gap-1 mr-3"><button type="button" onClick={()=>void verComprobante(c)} className="underline text-gray-700">Comprobante {i+1}</button><button type="button" onClick={()=>setActuales(p=>p.filter(x=>x!==c))} className="text-red-600 font-black" aria-label={`Quitar comprobante ${i+1}`}>×</button></span>)}</span>:<span className="block mt-1 font-normal text-gray-400">Ninguno</span>}</div>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2"><Comprobantes archivos={archivos} setArchivos={setArchivos}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Motivo del cambio<input className={input} maxLength={500} value={motivoCambio} onChange={e=>setMotivoCambio(e.target.value)} placeholder="Ej.: el valor real era $125.000"/></label>
  </div>
  {total>10&&<p className="text-amber-700 text-xs font-bold">Máximo 10 comprobantes por gasto.</p>}
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!total||total>10||!Number(f.valor)||f.descripcion.trim().length<3||(pideCuenta&&!f.cuenta_id)||motivoCambio.trim().length<5} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar cambios'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

function FormMovimiento({cuentas,onClose,onDone}:{cuentas:CashAccount[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({tipo:'prestamo',fecha:hoyBogota(),valor:'',cuenta_origen:'',cuenta_destino:'',descripcion:''});
 const [archivos,setArchivos]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const archivo=archivos[0]||null;
 const deSede=cuentas.filter(c=>c.activo&&c.sede_id);
 const origen=deSede.find(c=>c.id===f.cuenta_origen),destinos=deSede.filter(c=>!origen||c.sede_id!==origen.sede_id);
 const etiqueta=(c:CashAccount)=>`${c.sede} · ${c.tipo==='efectivo'?'Caja menor (efectivo)':accountLabel(c)}`;
 const guardar=async()=>{
  if(!archivo)return;setBusy(true);setError('');
  try{
   const {ruta,extra}=await subirVarios(archivos,{entre_sedes:true,cuenta_id:f.cuenta_origen});
   const {error:e}=await supabase.rpc('entre_sedes_registrar',{p:{...f,valor:Number(f.valor),comprobante_path:ruta,comprobantes_extra:extra}});
   if(e)throw e;onDone();
  }catch(e){setError(motivo(e,'No se pudo registrar.'));}
  setBusy(false);
 };
 return <Modal titulo="Movimiento entre sedes" onClose={onClose}>
  <p className="text-xs text-gray-500">Sale de la caja o cuenta de origen y entra a la de destino (queda en los Cierres de caja de ambas sedes). No cuenta como venta ni como gasto. Los préstamos quedan como deuda hasta que registres su devolución.</p>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">Tipo<select className={input} value={f.tipo} onChange={e=>setF({...f,tipo:e.target.value})}>{Object.entries(TIPOS).filter(([k])=>k!=='gasto_compartido').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Fecha<input type="date" className={input} value={f.fecha} max={hoyBogota()} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Sale de<select className={input} value={f.cuenta_origen} onChange={e=>setF({...f,cuenta_origen:e.target.value,cuenta_destino:''})}><option value="">Elige la caja o cuenta</option>{deSede.map(c=><option key={c.id} value={c.id}>{etiqueta(c)}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2">Entra a<select className={input} value={f.cuenta_destino} onChange={e=>setF({...f,cuenta_destino:e.target.value})}><option value="">Elige la caja o cuenta</option>{destinos.map(c=><option key={c.id} value={c.id}>{etiqueta(c)}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Valor<MoneyInput className={input} inputMode="numeric" value={f.valor} onChange={e=>setF({...f,valor:e.target.value.replace(/\D/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">Nota<input className={input} maxLength={500} value={f.descripcion} onChange={e=>setF({...f,descripcion:e.target.value})} placeholder="Para qué es"/></label>
   <label className="text-xs font-bold text-gray-600 sm:col-span-2"><Comprobantes archivos={archivos} setArchivos={setArchivos}/></label>
  </div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!archivo||!Number(f.valor)||!f.cuenta_origen||!f.cuenta_destino} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Registrando…':'Registrar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

/** What one store already owed another at the cut-off (30/10), before the ERP: only the debt, no cash nor account moves. */
function FormSaldoSedes({sedes,onClose,onDone}:{sedes:Sede[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({deudor:'',acreedor:'',valor:'',descripcion:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const guardar=async()=>{
  setBusy(true);setError('');
  const {error:e}=await supabase.rpc('entre_sedes_saldo_inicial',{p:{...f,valor:Number(f.valor),fecha:CORTE}});
  if(e)setError(motivo(e,'No se pudo guardar.'));else onDone();
  setBusy(false);
 };
 return <Modal titulo="Saldo inicial entre sedes al 30/10" onClose={onClose}>
  <p className="text-xs text-gray-500">Lo que una sede ya le debía a otra el 30 de octubre, acordado con las administradoras. Solo deja la deuda: no mueve ninguna caja ni cuenta. Va uno por cada pareja de sedes.</p>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-xs font-bold text-gray-600">Sede que debe<select className={input} value={f.deudor} onChange={e=>setF({...f,deudor:e.target.value})}><option value="">Elige</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Le debe a<select className={input} value={f.acreedor} onChange={e=>setF({...f,acreedor:e.target.value})}><option value="">Elige</option>{sedes.filter(s=>s.id!==f.deudor).map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-xs font-bold text-gray-600">Valor<MoneyInput className={input} inputMode="numeric" value={f.valor} onChange={e=>setF({...f,valor:e.target.value.replace(/\D/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">Qué se acordó<input className={input} maxLength={500} value={f.descripcion} onChange={e=>setF({...f,descripcion:e.target.value})} placeholder="Ej.: deuda histórica acordada con las administradoras"/></label>
  </div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!f.deudor||!f.acreedor||!Number(f.valor)||f.descripcion.trim().length<5} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Guardando…':'Guardar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

/** A partner's loan to a store (enters its cash or account) or its repayment (leaves it), with receipt; or the partner's initial balance at 30/10. */
function FormSocio({modo,sedes,cuentas,onClose,onDone}:{modo:'mov'|'saldo';sedes:Sede[];cuentas:CashAccount[];onClose:()=>void;onDone:()=>void}){
 const [f,setF]=useState({tipo:modo==='saldo'?'saldo_inicial':'prestamo',socio:'',fecha:hoyBogota(),valor:'',cuenta_id:'',sede_id:'',descripcion:''});
 const [archivos,setArchivos]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const archivo=archivos[0]||null;
 const deSede=cuentas.filter(c=>c.activo&&c.sede_id&&!c.solo_depositos);
 const etiqueta=(c:CashAccount)=>`${c.sede} · ${c.tipo==='efectivo'?'Caja menor (efectivo)':accountLabel(c)}`;
 const saldo=modo==='saldo';
 const guardar=async()=>{
  setBusy(true);setError('');
  try{
   const {ruta,extra}=saldo?{ruta:null,extra:[] as string[]}:await subirVarios(archivos,{socios:true,cuenta_id:f.cuenta_id});
   const {error:e}=await supabase.rpc('prestamos_socios_registrar',{p:{...f,valor:Number(f.valor),fecha:saldo?CORTE:f.fecha,comprobante_path:ruta,comprobantes_extra:extra}});
   if(e)throw e;onDone();
  }catch(e){setError(motivo(e,'No se pudo registrar.'));}
  setBusy(false);
 };
 const listo=f.socio&&Number(f.valor)&&(saldo?f.sede_id&&f.descripcion.trim().length>=5:f.cuenta_id&&archivo);
 return <Modal titulo={saldo?'Saldo inicial de un socio al 30/10':'Préstamo de socio o devolución'} onClose={onClose}>
  <p className="text-xs text-gray-500">{saldo?'Lo que una sede ya le debía al socio el 30 de octubre. Solo deja la deuda: no mueve ninguna caja ni cuenta.'
   :'Préstamo sin interés: entra a la caja o cuenta de la sede. La devolución sale de ella. Quedan en los Cierres de caja de la sede, pero no cuentan como venta ni como gasto.'}</p>
  <div className="grid sm:grid-cols-2 gap-3">
   {!saldo&&<label className="text-xs font-bold text-gray-600">Tipo<select className={input} value={f.tipo} onChange={e=>setF({...f,tipo:e.target.value})}><option value="prestamo">Préstamo del socio a la sede</option><option value="devolucion">Devolución de la sede al socio</option></select></label>}
   <label className="text-xs font-bold text-gray-600">Socio<ConfigSelect lista="socios_prestamistas" className={input} value={f.socio} onChange={v=>setF({...f,socio:v})} placeholder="Elige el socio"/></label>
   {saldo?<label className="text-xs font-bold text-gray-600">Sede que debe<select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Elige</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
    :<><label className="text-xs font-bold text-gray-600">Fecha<input type="date" className={input} value={f.fecha} max={hoyBogota()} onChange={e=>setF({...f,fecha:e.target.value})}/></label>
     <label className="text-xs font-bold text-gray-600 sm:col-span-2">{f.tipo==='prestamo'?'Entra a':'Sale de'}<select className={input} value={f.cuenta_id} onChange={e=>setF({...f,cuenta_id:e.target.value})}><option value="">Elige la caja o cuenta de la sede</option>{deSede.map(c=><option key={c.id} value={c.id}>{etiqueta(c)}</option>)}</select></label></>}
   <label className="text-xs font-bold text-gray-600">Valor<MoneyInput className={input} inputMode="numeric" value={f.valor} onChange={e=>setF({...f,valor:e.target.value.replace(/\D/g,'')})}/></label>
   <label className="text-xs font-bold text-gray-600">{saldo?'Qué se acordó':'Nota'}<input className={input} maxLength={500} value={f.descripcion} onChange={e=>setF({...f,descripcion:e.target.value})} placeholder={saldo?'Ej.: deuda histórica acordada con la sede':'Para qué es'}/></label>
   {!saldo&&<label className="text-xs font-bold text-gray-600 sm:col-span-2"><Comprobantes archivos={archivos} setArchivos={setArchivos}/></label>}
  </div>
  {error&&<p className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={busy||!listo} onClick={()=>void guardar()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy?'Registrando…':'Registrar'}</button>
   <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
 </Modal>;
}

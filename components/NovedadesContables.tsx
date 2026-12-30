'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';
import {useResponsableContable} from '@/lib/aprobador-contable';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,type Reporte} from '@/lib/reporte-descarga';

type Novedad={clave:string;tipo:string;sede:string;sede_id:string;titulo:string;detalle:string;href:string;responsable:string;resoluble:boolean;fecha:string|null};

/** Accounting alerts (public.novedades_contables): administración and contabilidad see every store, the franquiciado his own.
 *  Each one opens the process where it is solved; manual Siigo actions can be marked done. Shows nothing for other roles. */
export default function NovedadesContables({sedeId=null}:{sedeId?:string|null}){
 const responsable=useResponsableContable();
 const [rows,setRows]=useState<Novedad[]|null>(null),[abierto,setAbierto]=useState<string|null>(null),[busy,setBusy]=useState(''),[revisor,setRevisor]=useState(false);
 useEffect(()=>{void supabase.rpc('novedad_puede_revisar').then(({data})=>setRevisor(data===true));},[]);
 // Reviewed by administración / contabilidad with a note: explained cash differences, old deposits or withdrawals, value differences…
 // «Cómo lo resuelvo»: each kind of alert opens its step-by-step in the manual (search already typed).
 const COMO:Record<string,string>={abosin:'sin recibo',banco:'Bancos',borrador:'borrador',borrev:'borrador',crucesede:'Saldos con Siigo',depfin:'devolución de depósito',desdev:'desistimiento',desliq:'desistimiento',desnc:'Nota crédito',dif:'diferencia',doc:'Novedades contables',docerr:'Documento con error',medio:'medio de pago',sastcaja:'Adaptaciones',sincierre:'sin cerrar',sinfac:'sin factura',toma:'toma física',valfac:'valor distinto'};
 const como=(clave:string)=>{const q=COMO[clave.split(':')[0]];return q?`/dashboard/manuales?q=${encodeURIComponent(q)}`:null;};
 const revisable=(clave:string)=>['dif','depfin','desliq','valfac','sinfac'].includes(clave.split(':')[0]);
 const revisar=async(r:Novedad)=>{const nota=window.prompt(`¿Qué se revisó de «${r.tipo} · ${r.titulo}»? (queda en el historial)`);if(nota===null)return;
  setBusy(r.clave);const {error}=await supabase.rpc('novedad_marcar_revisada',{p_clave:r.clave,p_nota:nota});setBusy('');
  if(error){toast.error(error.message);return;}toast.success('Marcada como revisada.');void load();};
 const load=useCallback(async()=>{const {data,error}=await supabase.rpc('novedades_contables',{p_sede:sedeId});if(!error)setRows((data||[]) as Novedad[]);
  // From the menu «Novedades contables» (#novedades-contables): scroll to this box once it is drawn.
  if(window.location.hash==='#novedades-contables')setTimeout(()=>document.getElementById('novedades-contables')?.scrollIntoView({behavior:'smooth',block:'start'}),60);},[sedeId]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);const i=setInterval(()=>void load(),120000);return()=>{clearTimeout(t);clearInterval(i);};},[load]);
 if(!rows||!rows.length)return null;
 const grupos=Array.from(new Set(rows.map(r=>r.tipo))).map(t=>({tipo:t,items:rows.filter(r=>r.tipo===t)}));
 // A Siigo document with an error that already exists in Siigo: keep its number and stop sending it.
 const yaEnSiigo=async(r:Novedad)=>{const n=window.prompt(`¿Con qué número está ya en Siigo «${r.titulo}»? (por ejemplo RC-1-246)`);if(n===null)return;
  setBusy(r.clave);const {error}=await supabase.rpc('novedad_ya_en_siigo',{p_clave:r.clave,p_numero:n});setBusy('');
  if(error){toast.error(error.message);return;}toast.success('Marcado como ya registrado en Siigo.');void load();};
 // Retry a Siigo document with an error from here (owner's order 23/12/2026): «Ir a resolver» opens Facturación por sede, which only administración sees.
 const reintentar=async(r:Novedad)=>{setBusy(r.clave);const {error}=await supabase.rpc('siigo_documento_accion',{p_id:r.clave.split(':')[1],p_accion:'reintentar'});setBusy('');
  if(error){toast.error(error.message);return;}toast.success('Listo: el ERP lo vuelve a enviar a Siigo en unos minutos.');void load();};
 // Posible duplicado: contabilidad confirma que es otro movimiento y el ERP lo envía sin volver a frenarlo.
 const enviarIgual=async(r:Novedad)=>{if(!window.confirm('¿Confirmas que NO es el mismo movimiento que ya está en Siigo? Se enviará igual.'))return;
  setBusy(r.clave);const {error}=await supabase.rpc('siigo_documento_accion',{p_id:r.clave.split(':')[1],p_accion:'enviar_igual'});setBusy('');
  if(error){toast.error(error.message);return;}toast.success('Listo: se envía a Siigo en unos minutos.');void load();};
 const resolver=async(r:Novedad)=>{setBusy(r.clave);const {error}=await supabase.rpc('novedad_resolver',{p_clave:r.clave});setBusy('');
  if(error){toast.error(error.message);return;}toast.success('Marcada como resuelta.');void load();};
 return <section id="novedades-contables" aria-label="Novedades contables" className="bg-white rounded-2xl border border-amber-200 shadow-sm p-4 space-y-3">
  <div className="flex items-center gap-2"><p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Novedades contables · {rows.length} · toca para ir a resolver</p>
   <DescargarReporte className="ml-auto" reporte={():Reporte=>{const hoy=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());const sede=sedeId?rows[0]?.sede||'':'Todas las sedes';
    return {titulo:'Novedades contables',sede,periodo:`Corte ${hoy.split('-').reverse().join('/')}`,archivo:nombreArchivo('novedades-contables',sede,hoy),
     resumen:grupos.map(g=>[g.tipo,`${g.items.length}`] as [string,string]),
     tablas:[{columnas:[{t:'Tipo',ancho:18},{t:'Sede',ancho:10},{t:'Fecha',ancho:9},{t:'Novedad',ancho:20},{t:'Detalle',ancho:40},{t:'Responsable',ancho:13}],
      filas:rows.map(r=>[r.tipo,r.sede,r.fecha?r.fecha.slice(0,10).split('-').reverse().join('/'):'',r.titulo,r.detalle,r.responsable==='Contabilidad'?responsable(r.sede_id):r.responsable])}]};}}/></div>
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
   {grupos.map(g=><button key={g.tipo} type="button" onClick={()=>setAbierto(abierto===g.tipo?null:g.tipo)}
    className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left bg-amber-50 border-amber-200 text-amber-900 hover:shadow-md ${abierto===g.tipo?'ring-2 ring-amber-400':''}`}>
    <span className="text-2xl font-black leading-none">{g.items.length}</span><span className="text-xs font-bold leading-tight">{g.tipo}<br/><span className="font-medium opacity-70">Responsable: {g.items[0].responsable==='Contabilidad'?responsable(g.items[0].sede_id):g.items[0].responsable}</span></span></button>)}
  </div>
  {abierto&&<div className="max-h-80 overflow-y-auto rounded-xl border border-amber-100 divide-y divide-amber-50">
   {grupos.find(g=>g.tipo===abierto)?.items.map(r=><div key={r.clave} className="flex flex-wrap items-center gap-2 p-3 text-xs">
    <span className="font-black text-gray-800">{r.titulo}</span><span className="text-gray-500">{r.sede}</span>
    <span className="flex-1 min-w-[12rem] text-gray-600">{r.detalle}</span>
    <Link href={r.href} className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white">Ir a resolver</Link>
    {como(r.clave)&&<Link href={como(r.clave)!} className="rounded-lg border border-amber-300 px-3 py-1.5 font-bold text-amber-800">Cómo lo resuelvo</Link>}
    {revisor&&revisable(r.clave)&&<button type="button" disabled={busy===r.clave} onClick={()=>void revisar(r)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-bold text-gray-700 disabled:opacity-50">Marcar revisada</button>}
    {r.clave.startsWith('docerr:')&&!r.detalle.startsWith('Posible duplicado')&&<button type="button" disabled={busy===r.clave} onClick={()=>void reintentar(r)} className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">Reintentar</button>}
    {revisor&&r.clave.startsWith('docerr:')&&r.detalle.startsWith('Posible duplicado')&&<button type="button" disabled={busy===r.clave} onClick={()=>void enviarIgual(r)} className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">Enviar igual</button>}
    {revisor&&r.clave.startsWith('docerr:')&&<button type="button" disabled={busy===r.clave} onClick={()=>void yaEnSiigo(r)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-bold text-gray-700 disabled:opacity-50">Ya está en Siigo</button>}
    {r.resoluble&&<button type="button" disabled={busy===r.clave} onClick={()=>void resolver(r)} className="rounded-lg border border-amber-300 px-3 py-1.5 font-bold text-amber-800 disabled:opacity-50">Ya lo hice en Siigo</button>}
   </div>)}
  </div>}
 </section>;
}

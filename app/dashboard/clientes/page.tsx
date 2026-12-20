'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Users} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import {supabase} from '@/lib/supabase';
import {cop} from '@/lib/rental-price';

type Fila={nombre:string;documento:string|null;telefono:string|null;sede:string|null;contratos:number;citas:number;ventas:number;ultima:string};
type Contrato={id:string;numero:string;nombre:string;documento:string|null;telefono:string|null;email:string|null;sede:string|null;estado:string|null;evento:string|null;fecha_evento:string|null;valor:number|null;saldo:number|null;deposito:number|null;fecha:string|null};
type Cita={id:string;codigo:string|null;nombre:string|null;telefono:string|null;email:string|null;sede:string|null;fecha:string|null;hora:string|null;estado:string|null;llego:boolean;alquilo:boolean|null};
type Venta={id:string;consecutivo:number;nombre:string|null;sede:string|null;fecha:string;total:number;pagado:boolean|null;estado:string|null;anulada:boolean};
type Plan={id:string;numero:string|null;quinceanera:string|null;estado:string|null;cuota:number|null;fecha_evento:string|null};
type Deposito={numero:string;tipo:string;monto:number;metodo:string|null;fecha:string};
type Ficha={contratos:Contrato[];citas:Cita[];ventas:Venta[];planes:Plan[];depositos:Deposito[];chat:{telefono:string;ultimo:string|null}|null};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
const card='bg-white border border-gray-100 rounded-2xl p-4 shadow-sm';
const f=(d:string|null)=>d?new Date(d.length===10?d+'T12:00:00':d).toLocaleDateString('es-CO',{day:'numeric',month:'short',year:'numeric'}):'—';

/** Ventas y CRM › Clientes: search a client by name, ID or phone and see everything the ERP already has about her (read only). */
export default function ClientesPage(){
 return <SupplierShell activePage="clientes" crumb="Ventas y CRM / Clientes" title="Clientes" icon={<Users/>}
  description="Busca una clienta por nombre, cédula o celular y mira en una sola ficha sus contratos, saldos, depósitos, ventas, primeras visitas, plan ahorro y su chat. Es solo consulta: para corregir algo, abre el módulo desde la ficha.">
  {()=><Clientes/>}
 </SupplierShell>;
}

function Clientes(){
 const [q,setQ]=useState(''),[filas,setFilas]=useState<Fila[]>([]),[buscando,setBuscando]=useState(false),[error,setError]=useState('');
 const [sel,setSel]=useState<Fila|null>(null),[ficha,setFicha]=useState<Ficha|null>(null);
 useEffect(()=>{const t=q.trim();if(t.length<3){const x=setTimeout(()=>setFilas([]),0);return()=>clearTimeout(x);}
  const x=setTimeout(async()=>{setBuscando(true);const {data,error}=await supabase.rpc('clientes_buscar',{p_q:t});setBuscando(false);
   if(error)setError(error.message);else{setError('');setFilas((data as Fila[])||[]);}},350);return()=>clearTimeout(x);},[q]);
 const abrir=async(r:Fila)=>{setSel(r);setFicha(null);const {data,error}=await supabase.rpc('cliente_ficha',{p_documento:r.documento,p_telefono:r.telefono});
  if(error)setError(error.message);else setFicha(data as Ficha);};
 if(sel)return <FichaClienta fila={sel} ficha={ficha} volver={()=>{setSel(null);setFicha(null);}}/>;
 return <div className="space-y-4">
  <input autoFocus className={input} placeholder="Nombre, cédula o celular (mínimo 3 letras o 5 números)" value={q} onChange={e=>setQ(e.target.value)}/>
  {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
  {buscando&&<p className="text-sm text-gray-500">Buscando…</p>}
  {!buscando&&q.trim().length>=3&&filas.length===0&&!error&&<p className="text-sm text-gray-500">No encontramos clientas con «{q.trim()}».</p>}
  <div className="grid gap-2">{filas.map((r,i)=><button key={i} type="button" onClick={()=>void abrir(r)} className={`${card} text-left hover:border-rose-200`}>
   <div className="font-black text-gray-800 capitalize">{r.nombre||'Sin nombre'}</div>
   <div className="text-xs text-gray-500">{[r.documento&&`CC ${r.documento}`,r.telefono,r.sede].filter(Boolean).join(' · ')}</div>
   <div className="text-xs text-gray-600 mt-1">{r.contratos} contrato(s) · {r.citas} visita(s) · {r.ventas} venta(s) · última actividad {f(r.ultima)}</div>
  </button>)}</div>
 </div>;
}

function FichaClienta({fila,ficha,volver}:{fila:Fila;ficha:Ficha|null;volver:()=>void}){
 const k=ficha?.contratos.find(c=>c.email||c.telefono),cita=ficha?.citas[0];
 const email=k?.email||cita?.email||null;
 const activos=(ficha?.contratos||[]).filter(c=>!['cancelado','anulado','borrador'].includes(String(c.estado||'').toLowerCase()));
 const comprado=activos.reduce((s,c)=>s+Number(c.valor||0),0)+(ficha?.ventas||[]).filter(v=>!v.anulada).reduce((s,v)=>s+Number(v.total||0),0);
 const saldo=activos.reduce((s,c)=>s+Math.max(0,Number(c.saldo||0)),0);
 const dep=(ficha?.depositos||[]).reduce((s,d)=>s+(d.tipo==='devolucion'?-1:1)*Number(d.monto||0),0);
 const tel=String(ficha?.chat?.telefono||fila.telefono||'').replace(/\D/g,'');
 return <div className="space-y-4">
  <button type="button" onClick={volver} className="text-sm font-black text-rose-600">← Volver a la búsqueda</button>
  <section className={card}>
   <h2 className="text-lg font-black text-gray-800 capitalize">{fila.nombre||'Sin nombre'}</h2>
   <p className="text-sm text-gray-600">{[fila.documento&&`CC ${fila.documento}`,fila.telefono,email,fila.sede].filter(Boolean).join(' · ')}</p>
   {ficha&&<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-sm">
    <div><div className="text-xs text-gray-500">Total comprado</div><strong>{cop(comprado)}</strong></div>
    <div><div className="text-xs text-gray-500">Saldo por cobrar</div><strong className={saldo>0?'text-amber-600':''}>{cop(saldo)}</strong></div>
    <div><div className="text-xs text-gray-500">Depósito en poder de Ámbar</div><strong>{cop(Math.max(0,dep))}</strong></div>
    <div>{tel.length>=10?<Link href={`/dashboard/whatsapp?tel=${tel}`} className="inline-block px-3 py-2 rounded-xl bg-emerald-600 text-white font-black text-xs">Abrir chat de WhatsApp</Link>:<span className="text-xs text-gray-500">Sin chat de WhatsApp</span>}</div>
   </div>}
  </section>
  {!ficha?<p className="text-sm text-gray-500">Cargando ficha…</p>:<>
   <Bloque titulo="Contratos" vacio="Sin contratos.">{ficha.contratos.map(c=><Link key={c.id} href={`/dashboard/pago/${c.id}`} className="flex flex-wrap justify-between gap-2 py-2 border-b last:border-0 text-sm hover:text-rose-600">
    <span><strong>{c.numero}</strong> · {c.evento||'Evento'} {f(c.fecha_evento)} · {c.sede}</span>
    <span>{c.estado} · valor {cop(Number(c.valor||0))} · saldo <strong className={Number(c.saldo||0)>0?'text-amber-600':''}>{cop(Math.max(0,Number(c.saldo||0)))}</strong></span></Link>)}</Bloque>
   <Bloque titulo="Depósitos" vacio="Sin movimientos de depósito.">{ficha.depositos.map((d,i)=><div key={i} className="flex justify-between py-2 border-b last:border-0 text-sm">
    <span>{d.numero} · {d.tipo==='devolucion'?'Devolución':'Pago'} · {d.metodo||'—'}</span><span>{f(d.fecha)} · <strong>{cop(Number(d.monto||0))}</strong></span></div>)}</Bloque>
   <Bloque titulo="Ventas de vestidos" vacio="Sin ventas.">{ficha.ventas.map(v=><Link key={v.id} href={`/dashboard/ventas/${v.id}`} className="flex justify-between py-2 border-b last:border-0 text-sm hover:text-rose-600">
    <span>VTA-{String(v.consecutivo).padStart(6,'0')} · {v.sede}{v.anulada?' · anulada':''}</span><span>{f(v.fecha)} · <strong>{cop(Number(v.total||0))}</strong></span></Link>)}</Bloque>
   <Bloque titulo="Primeras visitas" vacio="Sin primeras visitas.">{ficha.citas.map(c=><Link key={c.id} href={`/dashboard/primeras-citas?abrir=${c.id}${c.fecha?`&dia=${c.fecha}`:''}`} className="flex justify-between py-2 border-b last:border-0 text-sm hover:text-rose-600">
    <span>{f(c.fecha)} {c.hora?.slice(0,5)||''} · {c.sede}</span><span>{c.llego?'Asistió':'No asistió'} · {c.alquilo?'Alquiló':'No alquiló'} · {c.estado}</span></Link>)}</Bloque>
   {ficha.planes.length>0&&<Bloque titulo="Plan ahorro" vacio="">{ficha.planes.map(p=><Link key={p.id} href="/dashboard/plan-ahorro" className="flex justify-between py-2 border-b last:border-0 text-sm hover:text-rose-600">
    <span>{p.numero} · {p.quinceanera}</span><span>{p.estado} · cuota {cop(Number(p.cuota||0))} · evento {f(p.fecha_evento)}</span></Link>)}</Bloque>}
  </>}
 </div>;
}

function Bloque({titulo,vacio,children}:{titulo:string;vacio:string;children:React.ReactNode[]}){
 return <section className={card}><h3 className="font-black text-gray-700 mb-1">{titulo}</h3>{children.length?children:<p className="text-sm text-gray-500">{vacio}</p>}</section>;
}

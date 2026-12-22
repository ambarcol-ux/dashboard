'use client';
import {useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,sumaColumna,type Reporte} from '@/lib/reporte-descarga';
import {RefreshCw} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {COBRO_EXCLUIDOS,COBRO_FIELDS,PLAZOS,diasParaEntrega,fechaEntrega,hoyBogota,porCobrar,plazoCobro,type Cobro,type Plazo} from '@/lib/cobros';
import styles from '@/app/dashboard/caja/caja.module.css';

const money=(n:number)=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}).format(n);
const ORDEN:Plazo[]=['vencido','tres','siete','despues','entregado'];
const COLOR:Record<Plazo,{background:string;color:string}>={vencido:{background:'#fef2f2',color:'#b91c1c'},tres:{background:'#fff7ed',color:'#c2410c'},siete:{background:'#fffbeb',color:'#a16207'},despues:{background:'#f1f5f9',color:'#475569'},entregado:{background:'#eef2ff',color:'#4338ca'}};

/** Finanzas › Cuentas por cobrar: contracts of the user's sites with a balance, filterable, with totals and Excel. */
export default function CobrosModule({userId}:{userId:string}){
 // Dress sales on credit also owe money (owner's order, 10/12/2026): listed apart, paid with «Abono» in the sale.
 const [ventas,setVentas]=useState<{id:string;consecutivo:number;fecha:string;total:number;pagado:number|null;cliente_nombre:string|null;sedes:{nombre:string}|null}[]>([]);
 useEffect(()=>{void supabase.from('ventas_vestidos').select('id,consecutivo,fecha,total,pagado,cliente_nombre,sedes(nombre)').eq('estado','registrada').is('anulada_at',null).then(({data})=>setVentas(((data||[]) as unknown as typeof ventas).filter(v=>Number(v.total)>Number(v.pagado??v.total))));},[]);
 const [rows,setRows]=useState<Cobro[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [sede,setSede]=useState(''),[plazo,setPlazo]=useState<''|'urgentes'|Plazo>('urgentes'),[asesora,setAsesora]=useState(''),[q,setQ]=useState(''),[mios,setMios]=useState(false);
 const fetchRows=()=>supabase.from('contratos').select(COBRO_FIELDS).not('estado','in',`(${COBRO_EXCLUIDOS.join(',')})`).limit(3000);
 const apply=({data,error:e}:{data:unknown;error:unknown})=>{if(e)setError('No se pudieron cargar los contratos.');else{setRows(((data||[]) as Cobro[]).filter(c=>porCobrar(c)>0));setError('');}setLoading(false);};
 useEffect(()=>{let live=true;void fetchRows().then(r=>{if(live)apply(r);});return()=>{live=false;};},[]);
 const refresh=()=>{setLoading(true);void fetchRows().then(apply);};
 const hoy=hoyBogota();
 const asesoraDe=(c:Cobro)=>c.nombre_asesora||c.asesora||'Sin asesora';
 const sedes=[...new Set(rows.map(r=>r.sede||'Sin sede'))].sort();
 const asesoras=[...new Set(rows.map(asesoraDe))].sort();
 const list=useMemo(()=>rows.filter(c=>{const p=plazoCobro(c,hoy);const t=q.trim().toLowerCase();
  return (!sede||(c.sede||'Sin sede')===sede)&&(!asesora||asesoraDe(c)===asesora)&&(!mios||c.asesora_id===userId)
   &&(!plazo||(plazo==='urgentes'?['vencido','tres','siete'].includes(p):p===plazo))
   &&(!t||`${c.numero_contrato} ${c.cliente_nombre}`.toLowerCase().includes(t));})
  .sort((a,b)=>ORDEN.indexOf(plazoCobro(a,hoy))-ORDEN.indexOf(plazoCobro(b,hoy))||String(fechaEntrega(a)).localeCompare(String(fechaEntrega(b)))),[rows,sede,asesora,mios,plazo,q,hoy,userId]);
 const total=list.reduce((s,c)=>s+porCobrar(c),0);
 // The cards follow the same filters as the list (store, adviser, «solo mis contratos», search), except the term itself: each card is one term.
 const base=rows.filter(c=>{const t=q.trim().toLowerCase();return (!sede||(c.sede||'Sin sede')===sede)&&(!asesora||asesoraDe(c)===asesora)&&(!mios||c.asesora_id===userId)&&(!t||`${c.numero_contrato} ${c.cliente_nombre}`.toLowerCase().includes(t));});
 const resumen=ORDEN.map(p=>{const r=base.filter(c=>plazoCobro(c,hoy)===p);return {p,n:r.length,v:r.reduce((s,c)=>s+porCobrar(c),0)};});
 const reporte=():Reporte=>{
  const filas=list.map(c=>[c.numero_contrato,c.cliente_nombre,c.cliente_whatsapp||c.whatsapp||'',c.sede||'',asesoraDe(c),c.estado,fechaEntrega(c)||'',diasParaEntrega(c,hoy)??'',PLAZOS[plazoCobro(c,hoy)],
   (Number(c.valor_total)||0)+(Number(c.total_arreglos)||0),Number(c.anticipo)||0,Number(c.total_multas)||0,porCobrar(c)]);
  const vf=ventas.filter(v=>!sede||(v.sedes?.nombre||'Sin sede')===sede).map(v=>[`Venta #${v.consecutivo}`,v.cliente_nombre||'',v.sedes?.nombre||'',v.fecha,Number(v.total),Number(v.pagado??0),Number(v.total)-Number(v.pagado??0)]);
  const filtros=[sede||'Todas mis sedes',plazo==='urgentes'?'Urgentes (7 días o vencidos)':plazo?PLAZOS[plazo]:'Todos con saldo',asesora&&`Asesora: ${asesora}`,mios&&'Solo mis contratos',q.trim()&&`Búsqueda: ${q.trim()}`].filter(Boolean).join(' · ');
  return {titulo:'Cuentas por cobrar',sede:filtros,periodo:`Corte ${hoy.split('-').reverse().join('/')}`,archivo:nombreArchivo('cuentas-por-cobrar',sede||'todas',hoy),
   resumen:[...resumen.filter(r=>r.n).map(r=>[`${PLAZOS[r.p]} (${r.n})`,r.v] as [string,number]),['Por cobrar en la lista',total],...(vf.length?[['Ventas de vestidos a crédito',sumaColumna(vf,6)] as [string,number]]:[])],
   tablas:[{titulo:`Contratos (${filas.length})`,columnas:[{t:'Contrato',ancho:12},{t:'Cliente',ancho:18},{t:'WhatsApp',ancho:12},{t:'Sede',ancho:10},{t:'Asesora',ancho:13},{t:'Estado',ancho:11},{t:'Entrega',ancho:10},{t:'Días',tipo:'numero',ancho:6},{t:'Plazo',ancho:12},{t:'Total contrato',tipo:'dinero',ancho:12},{t:'Abonado',tipo:'dinero',ancho:12},{t:'Multas',tipo:'dinero',ancho:10},{t:'Por cobrar',tipo:'dinero',ancho:12}],
    filas,totales:['Total','','','','','','','','',sumaColumna(filas,9),sumaColumna(filas,10),sumaColumna(filas,11),sumaColumna(filas,12)]},
    ...(vf.length?[{titulo:`Ventas de vestidos a crédito (${vf.length})`,columnas:[{t:'Venta'},{t:'Cliente'},{t:'Sede'},{t:'Fecha'},{t:'Total',tipo:'dinero' as const},{t:'Pagado',tipo:'dinero' as const},{t:'Por cobrar',tipo:'dinero' as const}],filas:vf,totales:['Total','','','',sumaColumna(vf,4),sumaColumna(vf,5),sumaColumna(vf,6)]}]:[])]};
 };
 return <>
  <div className={styles.stats}>{resumen.filter(r=>r.n).map(r=><div key={r.p} style={{cursor:'pointer',outline:plazo===r.p?'2px solid #e11d48':undefined}} onClick={()=>setPlazo(plazo===r.p?'':r.p)}><span>{PLAZOS[r.p]}</span><strong style={{color:COLOR[r.p].color}}>{money(r.v)}</strong><span>{r.n} contrato{r.n===1?'':'s'}</span></div>)}</div>
  <section className={styles.card}>
   <div className={styles.toolbar} style={{marginBottom:12}}>
    <label>Plazo<select value={plazo} onChange={e=>setPlazo(e.target.value as typeof plazo)}><option value="urgentes">Urgentes (7 días o vencidos)</option><option value="">Todos con saldo</option>{ORDEN.map(p=><option key={p} value={p}>{PLAZOS[p]}</option>)}</select></label>
    <label>Sede<select value={sede} onChange={e=>setSede(e.target.value)}><option value="">Todas mis sedes</option>{sedes.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Asesora<select value={asesora} onChange={e=>setAsesora(e.target.value)}><option value="">Todas</option>{asesoras.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Buscar<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Contrato o cliente"/></label>
    <label className={styles.check}><input type="checkbox" checked={mios} onChange={e=>setMios(e.target.checked)}/>Solo mis contratos</label>
    <button className={styles.button} onClick={refresh} disabled={loading}><RefreshCw size={14} style={{display:'inline',verticalAlign:'-2px'}}/> {loading?'Actualizando…':'Actualizar'}</button>
    <DescargarReporte className="ml-auto" disabled={loading} reporte={reporte}/>
   </div>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <p className={styles.help}><b>{list.length}</b> contrato{list.length===1?'':'s'} · por cobrar <b>{money(total)}</b>. El vestido no se puede entregar mientras el contrato tenga saldo.</p>
   {loading?<p className={styles.empty}>Cargando…</p>:list.length?<div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Contrato</th><th>Entrega</th><th>Sede / asesora</th><th>Total / abonado</th><th>Por cobrar</th><th/></tr></thead>
    <tbody>{list.map(c=>{const p=plazoCobro(c,hoy),d=diasParaEntrega(c,hoy);return <tr key={c.id}>
     <td><strong>{c.numero_contrato}</strong><small>{c.cliente_nombre}{(c.cliente_whatsapp||c.whatsapp)?` · ${c.cliente_whatsapp||c.whatsapp}`:''}</small></td>
     <td>{fechaEntrega(c)||'—'}<small><span className={styles.badge} style={COLOR[p]}>{p==='vencido'?`Vencido hace ${Math.abs(d||0)} día${Math.abs(d||0)===1?'':'s'}`:p==='entregado'?'Entregado':d==null?'Sin fecha':d===0?'Se entrega hoy':`En ${d} día${d===1?'':'s'}`}</span></small></td>
     <td>{c.sede||'—'}<small>{asesoraDe(c)}</small></td>
     <td>{money((Number(c.valor_total)||0)+(Number(c.total_arreglos)||0))}<small>Abonado {money(Number(c.anticipo)||0)}{Number(c.total_multas)?` · multas ${money(Number(c.total_multas))}`:''}</small></td>
     <td><strong style={{color:COLOR[p].color}}>{money(porCobrar(c))}</strong></td>
     <td><div className={styles.actions}><Link className={styles.primary} style={{padding:'6px 10px',borderRadius:10,fontSize:12,fontWeight:800}} href={`/dashboard/pago/${c.id}`}>Registrar abono</Link></div></td>
    </tr>;})}</tbody></table></div>:<p className={styles.empty}>No hay contratos con saldo para estos filtros.</p>}
  </section>
  {(()=>{const vs=ventas.filter(v=>!sede||(v.sedes?.nombre||'Sin sede')===sede);return vs.length>0&&<section className={styles.card}>
   <p className={styles.help}><b>Ventas de vestidos a crédito</b> · {vs.length} · por cobrar <b>{money(vs.reduce((t,v)=>t+Number(v.total)-Number(v.pagado??v.total),0))}</b></p>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Venta</th><th>Fecha</th><th>Sede</th><th>Total / pagado</th><th>Por cobrar</th><th/></tr></thead>
    <tbody>{vs.map(v=><tr key={v.id}><td><strong>VTA-{String(v.consecutivo).padStart(6,'0')}</strong><small>{v.cliente_nombre}</small></td><td>{v.fecha}</td><td>{v.sedes?.nombre||'—'}</td><td>{money(Number(v.total))}<small>Pagado {money(Number(v.pagado??0))}</small></td><td><strong>{money(Number(v.total)-Number(v.pagado??v.total))}</strong></td><td><div className={styles.actions}><Link className={styles.primary} style={{padding:'6px 10px',borderRadius:10,fontSize:12,fontWeight:800}} href={`/dashboard/ventas/${v.id}`}>Ver venta / abono</Link></div></td></tr>)}</tbody></table></div>
  </section>;})()}
 </>;
}

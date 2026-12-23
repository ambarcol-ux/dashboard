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
// Delivered with a balance first: that money is at risk (owner's order, 23/12/2026).
const ORDEN:Plazo[]=['entregado','vencido','tres','siete','despues'];
// WhatsApp link to collect: Colombian numbers without the country code get 57.
const waCobro=(tel:string,c:Cobro,saldo:string)=>{const d=tel.replace(/\D/g,''),n=d.length===10?`57${d}`:d;
 return n?`https://wa.me/${n}?text=${encodeURIComponent(`Hola ${String(c.cliente_nombre||'').trim().split(/\s+/)[0]||''} 💛 Te escribimos de Ámbar Couture. Tu contrato ${c.numero_contrato} tiene un saldo de ${saldo}${fechaEntrega(c)?` y la entrega es el ${fechaEntrega(c)!.split('-').reverse().join('/')}`:''}. El vestido se entrega con el saldo en cero. ¿Te enviamos los datos para pagar?`)}`:'';};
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
 const tq=q.trim().toLowerCase();
 const vs=ventas.filter(v=>(!sede||(v.sedes?.nombre||'Sin sede')===sede)&&(!tq||`vta-${String(v.consecutivo).padStart(6,'0')} ${v.cliente_nombre||''}`.toLowerCase().includes(tq)));
 const totalVentas=vs.reduce((t,v)=>t+Number(v.total)-Number(v.pagado??v.total),0);
 // The cards follow the same filters as the list (store, adviser, «solo mis contratos», search), except the term itself: each card is one term.
 const base=rows.filter(c=>{const t=q.trim().toLowerCase();return (!sede||(c.sede||'Sin sede')===sede)&&(!asesora||asesoraDe(c)===asesora)&&(!mios||c.asesora_id===userId)&&(!t||`${c.numero_contrato} ${c.cliente_nombre}`.toLowerCase().includes(t));});
 const resumen=ORDEN.map(p=>{const r=base.filter(c=>plazoCobro(c,hoy)===p);return {p,n:r.length,v:r.reduce((s,c)=>s+porCobrar(c),0)};});
 const reporte=():Reporte=>{
  const filas=list.map(c=>[c.numero_contrato,c.cliente_nombre,c.cliente_whatsapp||c.whatsapp||'',c.sede||'',asesoraDe(c),c.estado,fechaEntrega(c)||'',diasParaEntrega(c,hoy)??'',PLAZOS[plazoCobro(c,hoy)],
   (Number(c.valor_total)||0)+(Number(c.total_arreglos)||0),Number(c.anticipo)||0,Number(c.total_multas)||0,porCobrar(c)]);
  const vf=vs.map(v=>[`Venta #${v.consecutivo}`,v.cliente_nombre||'',v.sedes?.nombre||'',v.fecha,Number(v.total),Number(v.pagado??0),Number(v.total)-Number(v.pagado??0)]);
  const filtros=[sede||'Todas mis sedes',plazo==='urgentes'?'Urgentes (7 días o vencidos)':plazo?PLAZOS[plazo]:'Todos con saldo',asesora&&`Asesora: ${asesora}`,mios&&'Solo mis contratos',q.trim()&&`Búsqueda: ${q.trim()}`].filter(Boolean).join(' · ');
  return {titulo:'Cuentas por cobrar',sede:filtros,periodo:`Corte ${hoy.split('-').reverse().join('/')}`,archivo:nombreArchivo('cuentas-por-cobrar',sede||'todas',hoy),
   resumen:[...resumen.filter(r=>r.n).map(r=>[`${PLAZOS[r.p]} (${r.n})`,r.v] as [string,number]),['Por cobrar en la lista',total],...(vf.length?[['Ventas de vestidos a crédito',sumaColumna(vf,6)] as [string,number]]:[])],
   tablas:[{titulo:`Contratos (${filas.length})`,columnas:[{t:'Contrato',ancho:12},{t:'Cliente',ancho:18},{t:'WhatsApp',ancho:12},{t:'Sede',ancho:10},{t:'Asesora',ancho:13},{t:'Estado',ancho:11},{t:'Entrega',ancho:10},{t:'Días',tipo:'numero',ancho:6},{t:'Plazo',ancho:12},{t:'Total contrato',tipo:'dinero',ancho:12},{t:'Abonado',tipo:'dinero',ancho:12},{t:'Multas',tipo:'dinero',ancho:10},{t:'Por cobrar',tipo:'dinero',ancho:12}],
    filas,totales:['Total','','','','','','','','',sumaColumna(filas,9),sumaColumna(filas,10),sumaColumna(filas,11),sumaColumna(filas,12)]},
    ...(vf.length?[{titulo:`Ventas de vestidos a crédito (${vf.length})`,columnas:[{t:'Venta'},{t:'Cliente'},{t:'Sede'},{t:'Fecha'},{t:'Total',tipo:'dinero' as const},{t:'Pagado',tipo:'dinero' as const},{t:'Por cobrar',tipo:'dinero' as const}],filas:vf,totales:['Total','','','',sumaColumna(vf,4),sumaColumna(vf,5),sumaColumna(vf,6)]}]:[])]};
 };
 const urg=resumen.filter(r=>['vencido','tres','siete'].includes(r.p)),totalContratos=resumen.reduce((t,r)=>t+r.v,0);
 const tarjetas:{k:''|'urgentes'|Plazo;t:string;v:number;n:number;color?:string}[]=[{k:'',t:'Todos con saldo',v:totalContratos,n:resumen.reduce((t,r)=>t+r.n,0)},
  {k:'urgentes',t:'Urgentes (7 días o vencidos)',v:urg.reduce((t,r)=>t+r.v,0),n:urg.reduce((t,r)=>t+r.n,0),color:'#c2410c'},
  ...resumen.filter(r=>r.n).map(r=>({k:r.p,t:PLAZOS[r.p],v:r.v,n:r.n,color:COLOR[r.p].color}))];
 const elegida=tarjetas.find(x=>x.k===plazo)||tarjetas[0];
 return <>
  {/* Headline: everything owed (contracts + dress sales on credit), with the same store, adviser and search filters. */}
  <section className={styles.card}><p className={styles.help} style={{fontWeight:800,textTransform:'uppercase',letterSpacing:'.05em'}}>Total por cobrar</p>
   <strong style={{display:'block',fontSize:32,fontWeight:900}}>{money(totalContratos+totalVentas)}</strong>
   <p className={styles.help}>Contratos {money(totalContratos)}{vs.length?` · Ventas a crédito ${money(totalVentas)}`:''}. El vestido no se puede entregar mientras el contrato tenga saldo.</p></section>
  <div className={styles.toolbar} style={{marginBottom:12}}>
   <label>Buscar<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Contrato o cliente"/></label>
   <label>Sede<select value={sede} onChange={e=>setSede(e.target.value)}><option value="">Todas mis sedes</option>{sedes.map(s=><option key={s}>{s}</option>)}</select></label>
   <label>Asesora<select value={asesora} onChange={e=>setAsesora(e.target.value)}><option value="">Todas</option>{asesoras.map(s=><option key={s}>{s}</option>)}</select></label>
   <label className={`${styles.check} ml-auto`}><input type="checkbox" checked={mios} onChange={e=>setMios(e.target.checked)}/>Solo míos</label>
   <button className={styles.button} onClick={refresh} disabled={loading}><RefreshCw size={14} style={{display:'inline',verticalAlign:'-2px'}}/> {loading?'Actualizando…':'Actualizar'}</button>
   <DescargarReporte disabled={loading} reporte={reporte}/>
  </div>
  {/* The cards are the only term filter: tap one to see its contracts. */}
  <div className={styles.stats} role="tablist" aria-label="Plazo">{tarjetas.map(x=><button key={x.k||'todos'} type="button" role="tab" aria-selected={plazo===x.k} onClick={()=>setPlazo(x.k)}
   style={{textAlign:'left',cursor:'pointer',background:'#fff',border:`${plazo===x.k?2:1}px solid ${plazo===x.k?'#e11d48':'#e2e8f0'}`,borderRadius:14,padding:14}}>
   <span>{x.t}</span><strong style={{color:x.color}}>{money(x.v)}</strong><span>{x.n} contrato{x.n===1?'':'s'}{plazo===x.k?' · viendo':' · toca para ver'}</span></button>)}</div>
  <section className={styles.card}>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <p className={styles.help}>Viendo <b>{elegida.t}</b>: <b>{list.length}</b> contrato{list.length===1?'':'s'} · <b>{money(total)}</b></p>
   {loading?<p className={styles.empty}>Cargando…</p>:list.length?<div className={styles.tableScroll}><table className={`${styles.table} ${styles.cardsMobile}`}><thead><tr><th>Contrato</th><th>Entrega</th><th>Sede / asesora</th><th>Total / abonado</th><th>Por cobrar</th><th/></tr></thead>
    <tbody>{list.map(c=>{const p=plazoCobro(c,hoy),d=diasParaEntrega(c,hoy),tel=c.cliente_whatsapp||c.whatsapp||'',wa=waCobro(tel,c,money(porCobrar(c)));return <tr key={c.id}>
     <td data-label="Contrato"><strong>{c.numero_contrato}</strong><small>{c.cliente_nombre}{tel?` · ${tel}`:''}</small></td>
     <td data-label="Entrega">{fechaEntrega(c)||'—'}<small><span className={styles.badge} style={COLOR[p]}>{p==='vencido'?`Vencido hace ${Math.abs(d||0)} día${Math.abs(d||0)===1?'':'s'}`:p==='entregado'?'Entregado con saldo':d==null?'Sin fecha':d===0?'Se entrega hoy':`En ${d} día${d===1?'':'s'}`}</span></small></td>
     <td data-label="Sede / asesora">{c.sede||'—'}<small>{asesoraDe(c)}</small></td>
     <td data-label="Total / abonado">{money((Number(c.valor_total)||0)+(Number(c.total_arreglos)||0))}<small>Abonado {money(Number(c.anticipo)||0)}{Number(c.total_multas)?` · multas ${money(Number(c.total_multas))}`:''}</small></td>
     <td data-label="Por cobrar"><strong style={{color:COLOR[p].color,fontSize:16}}>{money(porCobrar(c))}</strong></td>
     <td data-label=""><div className={styles.actions}><Link className={styles.primary} style={{padding:'6px 10px',borderRadius:10,fontSize:12,fontWeight:800}} href={`/dashboard/pago/${c.id}`}>Registrar abono</Link>
      {wa&&<a className={styles.button} style={{fontSize:12}} href={wa} target="_blank" rel="noopener noreferrer">💬 Cobrar por WhatsApp</a>}</div></td>
    </tr>;})}</tbody></table></div>:<p className={styles.empty}>No hay contratos con saldo para estos filtros.</p>}
  </section>
  {vs.length>0&&<section className={styles.card}>
   <p className={styles.help}><b>Ventas de vestidos a crédito</b> · {vs.length} · por cobrar <b>{money(totalVentas)}</b></p>
   <div className={styles.tableScroll}><table className={`${styles.table} ${styles.cardsMobile}`}><thead><tr><th>Venta</th><th>Fecha</th><th>Sede</th><th>Total / pagado</th><th>Por cobrar</th><th/></tr></thead>
    <tbody>{vs.map(v=><tr key={v.id}><td data-label="Venta"><strong>VTA-{String(v.consecutivo).padStart(6,'0')}</strong><small>{v.cliente_nombre}</small></td><td data-label="Fecha">{v.fecha}</td><td data-label="Sede">{v.sedes?.nombre||'—'}</td><td data-label="Total / pagado">{money(Number(v.total))}<small>Pagado {money(Number(v.pagado??0))}</small></td><td data-label="Por cobrar"><strong>{money(Number(v.total)-Number(v.pagado??v.total))}</strong></td><td data-label=""><div className={styles.actions}><Link className={styles.primary} style={{padding:'6px 10px',borderRadius:10,fontSize:12,fontWeight:800}} href={`/dashboard/ventas/${v.id}`}>Ver venta / abono</Link></div></td></tr>)}</tbody></table></div>
  </section>}
 </>;
}

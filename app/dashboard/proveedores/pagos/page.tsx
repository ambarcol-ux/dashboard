'use client';
import ConfigSelect from '@/components/ConfigSelect';
import {Suspense,useCallback,useEffect,useMemo,useState} from 'react';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,sumaColumna,type Reporte} from '@/lib/reporte-descarga';
import {useSearchParams} from 'next/navigation';
import {Banknote} from 'lucide-react';
import SupplierShell,{openSupplierFile} from '@/components/suppliers/SupplierShell';
import SiigoCompra from '@/components/SiigoCompra';
import CuentasCobro from '@/components/suppliers/CuentasCobro';
import {supabase} from '@/lib/supabase';
import {money} from '@/lib/deposits';
import {bogotaDay} from '@/lib/contract-calendar';
import {bogotaDateTime,errorText,supplierFilePath,sumMoney} from '@/lib/suppliers';
import styles from '@/app/dashboard/caja/caja.module.css';

type Pending={id:string;clase?:'servicio'|'arreglo';proveedor_id:string;proveedor:string;servicio:string;descripcion:string;fecha_servicio:string;estado:string;valor_empresa:number;numero_contrato:string;cliente:string;sede_id:string;realizado_at:string|null;banco:string|null;tipo_cuenta:string|null;numero_cuenta:string|null};
type Payment={id:string;proveedor_id:string;proveedor:string;fecha_pago:string;valor_total:number;medio_pago:string;referencia:string|null;comprobante_path:string|null;registrado_por:string|null;anulado_at:string|null;motivo_anulacion:string|null;servicios:number};

export default function SupplierPaymentsPage(){
 return <SupplierShell activePage="proveedores-pagos" backHref="/dashboard/proveedores" crumb="Proveedores / Pagos" title="Pagos a proveedores" icon={<Banknote/>} adminOnly permiso="panel.proveedores-pagos"
  description="Servicios realizados pendientes de pago. Marca los que vas a pagar, adjunta el comprobante y guarda: todo queda en una sola operación.">
  {p=><Suspense fallback={<p className={styles.empty}>Cargando…</p>}><Payments admin={p.rol==='admin'}/></Suspense>}
 </SupplierShell>;
}

/** Administración pays every store; a store with «panel.proveedores-pagos» (franquiciado) pays only its own; annulling stays admin. */
function Payments({admin}:{admin:boolean}){
 const params=useSearchParams();
 const today=bogotaDay(new Date().toISOString())!;
 const [sedes,setSedes]=useState<{id:string;nombre:string}[]>([]),[sede,setSede]=useState(''),[proveedor,setProveedor]=useState(params.get('proveedor')||'');
 const [pending,setPending]=useState<Pending[]>([]),[payments,setPayments]=useState<Payment[]>([]),[picked,setPicked]=useState<string[]>([]);
 const [form,setForm]=useState({fecha_pago:today,medio_pago:'Transferencia',referencia:''}),[file,setFile]=useState<File|null>(null),[fileKey,setFileKey]=useState(0);
 // Siigo: the same form as Cierres de caja (ledger account per line), with the store chosen here (components/SiigoCompra).
 const [siigoP,setSiigoP]=useState<Record<string,{tipo?:string;estado:string;numero:string|null;error:string|null;datos?:Record<string,unknown>}>>({}),[siigoPago,setSiigoPago]=useState<Payment|null>(null),[provDoc,setProvDoc]=useState<{documento:string|null;nombre:string|null}|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');

 const load=useCallback(async()=>{
  const [r,s]=await Promise.all([supabase.rpc('servicios_por_pagar',{p_sede:sede||null,p_proveedor:proveedor||null}),supabase.from('sedes').select('id,nombre').order('nombre')]);
  if(r.error)setError(r.error.message);else{setPending(r.data.pendientes||[]);setPayments(r.data.pagos||[]);setError('');
   const ids=((r.data.pagos||[]) as Payment[]).map(x=>x.id);if(ids.length){const [{data:sp},{data:cp}]=await Promise.all([supabase.rpc('siigo_pagos_proveedor_registrados',{p_ids:ids}),supabase.rpc('siigo_compras_estado',{p_ids:ids})]);setSiigoP({...((sp||{}) as typeof siigoP),...((cp||{}) as typeof siigoP)});}}
  const mias=admin?null:((await supabase.rpc('proveedores_mis_sedes')).data as string[]|null);
  setSedes((s.data||[]).filter(x=>!mias||mias.includes(x.id)));setLoading(false);
 },[sede,proveedor,admin]);
 useEffect(()=>{void load();},[load]);

 const suppliers=useMemo(()=>[...new Map(pending.map(p=>[p.proveedor_id,p.proveedor])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[pending]);
 const payable=(p:Pending)=>p.estado==='Realizado';
 const chosen=pending.filter(p=>picked.includes(p.id));
 const chosenSupplier=chosen[0]?.proveedor_id;
 const total=sumMoney(chosen.map(p=>p.valor_empresa));
 const toggle=(p:Pending)=>{
  if(!payable(p))return;
  if(chosenSupplier&&chosenSupplier!==p.proveedor_id)return setError('Un pago es para un solo proveedor. Termina este pago o desmarca los servicios del otro proveedor.');
  setError('');setPicked(picked.includes(p.id)?picked.filter(x=>x!==p.id):[...picked,p.id]);
 };

 const pay=async()=>{
  if(!chosen.length||!chosenSupplier)return;
  setBusy(true);setError('');setNotice('');
  try{
   let comprobante_path:string|null=null;
   if(file){
    if(file.size>10*1024*1024)throw Error('El comprobante supera 10 MB.');
    comprobante_path=supplierFilePath(chosenSupplier,file.type);
    const up=await supabase.storage.from('comprobantes_proveedores').upload(comprobante_path,file,{contentType:file.type});
    if(up.error)throw up.error;
   }
   const {error}=await supabase.rpc('registrar_pago_proveedor',{p_datos:{proveedor_id:chosenSupplier,servicios:chosen.filter(p=>p.clase!=='arreglo').map(p=>p.id),arreglos:chosen.filter(p=>p.clase==='arreglo').map(p=>p.id),...form,comprobante_path}});
   if(error)throw error;
   setNotice(`Pago de ${money(total)} a ${chosen[0].proveedor} registrado.`);setPicked([]);setFile(null);setFileKey(k=>k+1);setForm({...form,referencia:''});void load();
  }catch(e){setError(errorText(e,'No se pudo registrar el pago.'));}
  finally{setBusy(false);}
 };
 const annul=async(p:Payment)=>{
  const motivo=prompt(`Motivo para anular el pago de ${money(p.valor_total)} a ${p.proveedor}. Sus servicios vuelven a Pendiente.`);
  if(motivo===null)return;
  const {error}=await supabase.rpc('anular_pago_proveedor',{p_id:p.id,p_motivo:motivo});
  if(error)setError(error.message);else{setNotice('Pago anulado; los servicios volvieron a Pendiente.');void load();}
 };

 const first=chosen[0];
 return <>
  <div className={styles.toolbar} style={{marginBottom:16}}>
   <label>Sede<select value={sede} onChange={e=>{setLoading(true);setPicked([]);setSede(e.target.value);}}><option value="">Todas</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label>Proveedor<select value={proveedor} onChange={e=>{setLoading(true);setPicked([]);setProveedor(e.target.value);}}><option value="">Todos</option>{suppliers.map(([id,n])=><option key={id} value={id}>{n}</option>)}{proveedor&&!suppliers.some(([id])=>id===proveedor)&&<option value={proveedor}>Proveedor seleccionado</option>}</select></label>
   <DescargarReporte className="ml-auto" disabled={loading} reporte={():Reporte=>{
    const sedeN=sedes.find(x=>x.id===sede)?.nombre||'Todas las sedes',provN=proveedor?(suppliers.find(([id])=>id===proveedor)?.[1]||payments.find(x=>x.proveedor_id===proveedor)?.proveedor||'Proveedor'):'Todos los proveedores';
    const fp=pending.map(x=>[x.proveedor,x.clase==='arreglo'?'Arreglo':'Servicio',x.servicio,x.descripcion,x.numero_contrato,x.cliente,x.fecha_servicio,x.estado,Number(x.valor_empresa)]);
    const fg=payments.map(x=>[x.fecha_pago,x.proveedor,x.anulado_at?0:Number(x.valor_total),x.servicios,x.medio_pago,x.referencia||'',x.registrado_por||'',x.anulado_at?`Anulado: ${x.motivo_anulacion||''}`:'']);
    return {titulo:'Pagos a proveedores',sede:`${sedeN} · ${provN}`,periodo:`Corte ${today.split('-').reverse().join('/')}`,archivo:nombreArchivo('pagos-proveedores',sedeN,today),
     resumen:[['Servicios por pagar',sumaColumna(fp,8)],['Pagos registrados',sumaColumna(fg,2)]],
     tablas:[{titulo:`Servicios por pagar (${fp.length})`,columnas:[{t:'Proveedor',ancho:14},{t:'Clase',ancho:8},{t:'Servicio',ancho:14},{t:'Descripción',ancho:22},{t:'Contrato',ancho:11},{t:'Cliente',ancho:14},{t:'Fecha',ancho:9},{t:'Estado',ancho:10},{t:'Valor',tipo:'dinero',ancho:11}],filas:fp,totales:['Total','','','','','','','',sumaColumna(fp,8)]},
      {titulo:`Pagos registrados (${fg.length})`,columnas:[{t:'Fecha',ancho:9},{t:'Proveedor',ancho:16},{t:'Valor',tipo:'dinero',ancho:12},{t:'Servicios',tipo:'numero',ancho:8},{t:'Medio',ancho:11},{t:'Referencia',ancho:14},{t:'Registró',ancho:12},{t:'Estado',ancho:16}],filas:fg,totales:['Total','',sumaColumna(fg,2),'','','','','']}]};}}/>
  </div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}
  <CuentasCobro onPaid={()=>void load()}/>
  <div className={styles.grid2}>
   <section className={styles.card}>
    <h2>Servicios por pagar</h2>
    <p>Solo se pagan servicios marcados como Realizados. Los demás aparecen para que sepas lo que viene. Lo que ya está en una cuenta de cobro se paga desde «Cuentas de cobro», cuando el proveedor la firma; aquí se pagan los proveedores de pago el mismo día.</p>
    <div className={styles.tableScroll}><table className={styles.table}>
     <thead><tr><th></th><th>Proveedor</th><th>Servicio</th><th>Contrato</th><th>Valor</th><th>Estado</th></tr></thead>
     <tbody>{pending.map(p=><tr key={p.id} className={payable(p)?styles.clickable:''} onClick={()=>toggle(p)}>
      <td><input type="checkbox" checked={picked.includes(p.id)} disabled={!payable(p)} readOnly/></td>
      <td><b>{p.proveedor}</b></td><td>{p.servicio}<small>{bogotaDateTime(p.fecha_servicio)}</small></td><td>{p.numero_contrato}<small>{p.cliente}</small></td>
      <td>{money(p.valor_empresa)}</td><td><span className={`${styles.badge} ${payable(p)?styles.badgeWarn:''}`}>{payable(p)?'Realizado · pendiente':p.estado}</span></td></tr>)}</tbody>
    </table></div>
    {!pending.length&&!loading&&<p className={styles.empty}>No hay servicios pendientes de pago.</p>}
   </section>
   <section className={styles.card}>
    <h2>Registrar pago</h2>
    {!first?<p>Marca uno o varios servicios del mismo proveedor.</p>:<div className={styles.form}>
     <p><b>{first.proveedor}</b> · {chosen.length} servicio(s)<br/><span className={styles.help}>{first.banco?`${first.banco} ${first.tipo_cuenta||''} ${first.numero_cuenta||''}`:'Sin datos bancarios en la ficha'}</span></p>
     <div className={styles.stats} style={{marginBottom:0}}><div><span>Total a pagar</span><strong>{money(total)}</strong></div></div>
     <div className={styles.row}><label>Fecha del pago<input type="date" max={today} value={form.fecha_pago} onChange={e=>setForm({...form,fecha_pago:e.target.value})}/></label>
      <label>Medio<ConfigSelect lista="prov_medios_pago" placeholder={null} value={form.medio_pago} onChange={v=>setForm({...form,medio_pago:v})}/></label></div>
     <label>Referencia (número de transacción)<input value={form.referencia} onChange={e=>setForm({...form,referencia:e.target.value})}/></label>
     <label>Comprobante (PDF o imagen)<input key={fileKey} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
     <div className={styles.actions}><button className={styles.button} onClick={()=>setPicked([])} disabled={busy}>Limpiar</button><button className={`${styles.button} ${styles.primary}`} onClick={pay} disabled={busy}>{busy?'Guardando…':'Guardar pago'}</button></div>
    </div>}
   </section>
  </div>
  <section className={styles.card}>
   <h2>Pagos registrados</h2>
   <div className={styles.tableScroll}><table className={styles.table}>
    <thead><tr><th>Fecha</th><th>Proveedor</th><th>Valor</th><th>Servicios</th><th>Medio</th><th>Referencia</th><th>Registró</th><th></th></tr></thead>
    <tbody>{payments.map(p=><tr key={p.id} className={p.anulado_at?styles.annulled:''}>
     <td>{p.fecha_pago}</td><td>{p.proveedor}</td><td>{money(p.valor_total)}</td><td>{p.servicios}</td><td>{p.medio_pago}</td><td>{p.referencia||'—'}{p.anulado_at&&<small>Anulado: {p.motivo_anulacion}</small>}</td><td>{p.registrado_por||'—'}</td>
     <td><div className={styles.actions}>{p.comprobante_path&&<button onClick={()=>void openSupplierFile('comprobantes_proveedores',p.comprobante_path!).catch(e=>setError(errorText(e,'')))}>Comprobante</button>}
      {!p.anulado_at&&(siigoP[p.id]?.estado==='enviado'?<span className={styles.badge}>Siigo: enviado {siigoP[p.id].numero||''} ✓</span>:<>
       {siigoP[p.id]&&<span className={styles.badge} title={siigoP[p.id].error||''}>Siigo: {siigoP[p.id].estado==='error'?'error':'en cola'}{siigoP[p.id].error?` · ${siigoP[p.id].error}`:''}</span>}
       <button onClick={()=>{setSiigoPago(p);setProvDoc(null);void supabase.from('proveedores').select('documento,nombre').eq('id',p.proveedor_id).maybeSingle().then(({data})=>setProvDoc(data||{documento:null,nombre:p.proveedor}));}}>{siigoP[p.id]?'Corregir Siigo':'Enviar a Siigo'}</button></>)}
      {admin&&!p.anulado_at&&<button className={styles.danger} onClick={()=>void annul(p)}>Anular</button>}</div></td></tr>)}</tbody>
   </table></div>
   {!payments.length&&<p className={styles.empty}>Aún no hay pagos.</p>}
  </section>
  {siigoPago&&provDoc&&<SiigoCompra origen="proveedor" sedes={sedes} proveedor={provDoc} existente={(siigoP[siigoPago.id]?.datos||null) as never} movimiento={{id:siigoPago.id,sede_id:(siigoP[siigoPago.id]?.datos as {sede_id?:string}|undefined)?.sede_id||sede||'',valor:Number(siigoPago.valor_total),descripcion:`Pago a ${siigoPago.proveedor}`,categoria:'proveedores'}} onClose={()=>setSiigoPago(null)} onDone={m=>{setNotice(m);void load();}}/>}
 </>;
}

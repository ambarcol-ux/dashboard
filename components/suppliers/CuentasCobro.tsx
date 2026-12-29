'use client';
import {Fragment,useCallback,useEffect,useMemo,useState} from 'react';
import ConfigSelect from '@/components/ConfigSelect';
import {supabase} from '@/lib/supabase';
import {money} from '@/lib/deposits';
import {bogotaDay} from '@/lib/contract-calendar';
import {errorText,supplierFilePath} from '@/lib/suppliers';
import {openSupplierFile} from './SupplierShell';
import {dia,type CuentaLinea} from '@/lib/cuentas-cobro-formato';
import styles from '@/app/dashboard/caja/caja.module.css';

type Cuenta={id:string;consecutivo:number;corte:string;estado:string;sede_id:string;sede:string;franquicia:boolean;puede:boolean;proveedor_id:string;proveedor:string;documento:string|null;correo:string|null;
 banco:string|null;tipo_cuenta:string|null;numero_cuenta:string|null;factura_electronica:boolean;bruto:number;retencion:number;neto:number;detalle:CuentaLinea[];validada_at:string|null;enviada_at:string|null;
 envio_error:string|null;firmada_at:string|null;firma_nombre:string|null;declarante:boolean|null;pila_path:string|null;pdf_path:string|null;objecion:string|null;pago_id:string|null;pagada_at:string|null;motivo_anulacion:string|null};
type Bolsillo={sede_id:string;sede:string;por_asignar:number;asignado:number;por_pagar:number;total:number;sin_tarifa:number};
type Empresa={id:string;nombre:string;razon_social:string|null;nit:string|null;agente_retenedor:boolean;correo_cuentas_cobro:string|null;franquicia:boolean;puede:boolean};
const TABS:[string,string,string[]][]=[['revisar','Por revisar',['Por validar','Objetada']],['enviadas','Esperando firma',['Enviada']],['firmadas','Firmadas · por pagar',['Firmada']],['historial','Pagadas y devueltas',['Pagada','Anulada']]];

async function aviso(accion:'enviar'|'devolver'|'pagada',id:string,motivo?:string){
 const {data:{session}}=await supabase.auth.getSession();
 const r=await fetch('/api/proveedores/cuentas-cobro',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token||''}`},body:JSON.stringify({accion,id,motivo})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo completar.');return d as {aviso?:string};
}

/** Pagos a proveedores › Cuentas de cobro: el corte del viernes 12:00 m las arma solas; la contadora (sedes propias) o el
 *  franquiciado (su sede) revisa y envía, el proveedor firma y el sábado se pagan aquí. Arriba, el bolsillo de proveedores. */
export default function CuentasCobro({onPaid}:{onPaid:()=>void}){
 const today=bogotaDay(new Date().toISOString())!;
 const [cuentas,setCuentas]=useState<Cuenta[]>([]),[bolsillo,setBolsillo]=useState<Bolsillo[]>([]),[empresas,setEmpresas]=useState<Empresa[]>([]);
 const [tab,setTab]=useState('revisar'),[abierta,setAbierta]=useState(''),[lote,setLote]=useState<string[]>([]),[verEmpresa,setVerEmpresa]=useState(false);
 const [form,setForm]=useState({fecha_pago:today,medio_pago:'Transferencia',referencia:''}),[file,setFile]=useState<File|null>(null),[fileKey,setFileKey]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async()=>{
  const [c,b,e]=await Promise.all([supabase.rpc('cuentas_cobro_lista',{p_estado:''}),supabase.rpc('bolsillo_proveedores',{p_sede:null}),supabase.rpc('cuentas_cobro_empresas')]);
  if(c.error)return setError(c.error.message);
  setCuentas((c.data||[]) as Cuenta[]);setBolsillo((b.data||[]) as Bolsillo[]);setEmpresas((e.data||[]) as Empresa[]);
 },[]);
 useEffect(()=>{void Promise.resolve().then(load);},[load]);
 const visibles=useMemo(()=>cuentas.filter(k=>TABS.find(t=>t[0]===tab)![2].includes(k.estado)),[cuentas,tab]);
 const cuenta=(n:string)=>cuentas.filter(k=>TABS.find(t=>t[0]===n)![2].includes(k.estado)).length;
 const elegidas=cuentas.filter(k=>lote.includes(k.id));

 const run=async(fn:()=>Promise<string|void>)=>{setBusy(true);setError('');setNotice('');try{const m=await fn();if(m)setNotice(m);await load();}catch(e){setError(errorText(e,'No se pudo completar.'));}finally{setBusy(false);}};
 const enviar=(k:Cuenta)=>run(async()=>{const d=await aviso('enviar',k.id);return d.aviso||`Cuenta N.° ${k.consecutivo} enviada a ${k.proveedor} para firmar.`;});
 const devolver=(k:Cuenta)=>{const m=prompt(`¿Qué debe corregir la sede en la cuenta N.° ${k.consecutivo} de ${k.proveedor}? Se anula y el ERP la arma de nuevo cuando la sede corrija.`);
  if(m!==null)void run(async()=>{await aviso('devolver',k.id,m);return 'Cuenta devuelta a la sede: le llegó el aviso a la líder.';});};
 const pagar=()=>run(async()=>{
  if(!elegidas.length)return;
  if(file&&file.size>10*1024*1024)throw Error('El comprobante supera 10 MB.');
  let pagadas=0;
  for(const k of elegidas){
   let comprobante_path:string|null=null;
   if(file){comprobante_path=supplierFilePath(k.proveedor_id,file.type);const up=await supabase.storage.from('comprobantes_proveedores').upload(comprobante_path,file,{contentType:file.type});if(up.error)throw up.error;}
   const {error}=await supabase.rpc('cuenta_cobro_pagar',{p_id:k.id,p_datos:{...form,comprobante_path}});
   if(error)throw Error(`${k.proveedor}: ${error.message}${pagadas?` (ya se pagaron ${pagadas})`:''}`);
   pagadas++;try{await aviso('pagada',k.id);}catch{/* el aviso al proveedor no bloquea el pago */}
  }
  setLote([]);setFile(null);setFileKey(x=>x+1);onPaid();
  return `${pagadas} cuenta(s) pagada(s) por ${money(elegidas.reduce((s,k)=>s+Number(k.neto),0))}. A cada proveedor le llegó el aviso de pago. Envía cada pago a Siigo desde «Pagos registrados».`;
 });
 const guardarEmpresa=(e:Empresa,p:Partial<Empresa>)=>run(async()=>{const n={...e,...p};const {error}=await supabase.rpc('cuentas_cobro_empresa',{p_sede:e.id,p_datos:n});if(error)throw error;return `Datos de ${e.nombre} guardados.`;});
 const abrir=(path:string)=>void openSupplierFile('comprobantes_proveedores',path).catch(e=>setError(errorText(e,'')));

 const check=(ok:boolean,label:string)=><span className={`${styles.badge} ${ok?'':styles.badgeWarn}`}>{ok?'✓':'✗'} {label}</span>;
 return <section className={styles.card} style={{marginBottom:16}}>
  <h2>Cuentas de cobro</h2>
  <p>El viernes a las 12:00 m el ERP arma la cuenta de cada proveedor con lo realizado en la semana. Revísala y envíala lo más pronto posible para que el proveedor la firme y se le pague el sábado. Lo que se haga después del corte queda para la semana siguiente.</p>
  {bolsillo.length>0&&<div className={styles.stats}>{bolsillo.map(b=><div key={b.sede_id} title={`Por asignar ${money(b.por_asignar)} · Asignado ${money(b.asignado)} · Realizado por pagar ${money(b.por_pagar)}`}>
   <span>Bolsillo de proveedores · {b.sede}</span><strong>{money(b.total)}</strong><small>No es plata de Ámbar: por asignar {money(b.por_asignar)} · por pagar {money(b.por_pagar)}{b.sin_tarifa?` · ${b.sin_tarifa} servicio(s) sin tarifa`:''}</small></div>)}</div>}
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}
  <div className={styles.actions} style={{margin:'8px 0'}}>{TABS.map(([k,l])=><button key={k} className={`${styles.button} ${tab===k?styles.primary:''}`} onClick={()=>{setTab(k);setLote([]);}}>{l} ({cuenta(k)})</button>)}
   <button className={styles.button} onClick={()=>setVerEmpresa(v=>!v)}>{verEmpresa?'Ocultar':'Datos de la empresa por sede'}</button></div>
  {verEmpresa&&<div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Sede</th><th>Razón social</th><th>NIT</th><th>Agente retenedor</th><th>Correo de quien revisa</th></tr></thead>
   <tbody>{empresas.map(e=><tr key={e.id}><td><b>{e.nombre}</b>{e.franquicia&&<small>Franquicia: la revisa el franquiciado</small>}</td>
    <td><input disabled={!e.puede||busy} defaultValue={e.razon_social||''} placeholder="Ámbar Couture" onBlur={x=>{if(x.target.value!==(e.razon_social||''))void guardarEmpresa(e,{razon_social:x.target.value});}}/></td>
    <td><input disabled={!e.puede||busy} defaultValue={e.nit||''} onBlur={x=>{if(x.target.value!==(e.nit||''))void guardarEmpresa(e,{nit:x.target.value});}}/></td>
    <td><input type="checkbox" disabled={!e.puede||busy} checked={e.agente_retenedor} onChange={x=>void guardarEmpresa(e,{agente_retenedor:x.target.checked})}/></td>
    <td><input type="email" disabled={!e.puede||busy} defaultValue={e.correo_cuentas_cobro||''} onBlur={x=>{if(x.target.value!==(e.correo_cuentas_cobro||''))void guardarEmpresa(e,{correo_cuentas_cobro:x.target.value});}}/></td></tr>)}</tbody></table>
   <p className={styles.help}>Con «Agente retenedor» el ERP descuenta la retención en la fuente por servicios (los porcentajes y la UVT están en Configuración › Parámetros). El correo recibe el aviso del viernes.</p></div>}
  <div className={styles.tableScroll}><table className={styles.table}>
   <thead><tr>{tab==='firmadas'&&<th></th>}<th>Cuenta</th><th>Proveedor</th><th>Neto</th><th>Revisión</th><th></th></tr></thead>
   <tbody>{visibles.map(k=><Fragment key={k.id}>
    <tr>
     {tab==='firmadas'&&<td><input type="checkbox" disabled={!k.puede} checked={lote.includes(k.id)} onChange={e=>setLote(e.target.checked?[...lote,k.id]:lote.filter(x=>x!==k.id))}/></td>}
     <td><b>N.° {k.consecutivo}</b><small>{k.sede} · corte {dia(k.corte)}</small></td>
     <td><b>{k.proveedor}</b><small>{k.detalle.length} servicio(s){k.factura_electronica?' · factura electrónicamente':''}</small></td>
     <td><b>{money(k.neto)}</b>{k.retencion>0&&<small>Bruto {money(k.bruto)} · retención {money(k.retencion)}</small>}</td>
     <td><div className={styles.actions}>{check(!!k.correo,'Correo')}{check(!!k.documento,'Documento')}{check(!!k.numero_cuenta,'Cuenta bancaria')}
      {['Firmada','Pagada'].includes(k.estado)&&<>{check(true,`Firmada ${dia(k.firmada_at)}`)}{k.pila_path?check(true,'PILA'):<span className={styles.badge}>Sin PILA</span>}</>}
      {k.estado==='Enviada'&&(k.enviada_at?<span className={styles.badge}>Enviada {dia(k.enviada_at)}</span>:<span className={`${styles.badge} ${styles.badgeWarn}`}>Correo pendiente{k.envio_error?`: ${k.envio_error}`:''}</span>)}
      {k.estado==='Objetada'&&<span className={`${styles.badge} ${styles.badgeWarn}`}>El proveedor dice: {k.objecion}</span>}
      {k.estado==='Anulada'&&<span className={styles.badge}>Devuelta: {k.motivo_anulacion}</span>}
      {k.estado==='Pagada'&&<span className={styles.badge}>Pagada {dia(k.pagada_at)}</span>}</div></td>
     <td><div className={styles.actions}>
      <button onClick={()=>setAbierta(abierta===k.id?'':k.id)}>{abierta===k.id?'Ocultar':'Ver detalle'}</button>
      {k.pdf_path&&<button onClick={()=>abrir(k.pdf_path!)}>PDF firmado</button>}{k.pila_path&&<button onClick={()=>abrir(k.pila_path!)}>PILA</button>}
      {!k.puede&&['Por validar','Enviada','Firmada','Objetada'].includes(k.estado)?<small>{k.franquicia?'La revisa y paga el franquiciado':'La revisa y paga la contadora'}</small>:<>
       {k.estado==='Por validar'&&<button className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={()=>void enviar(k)}>Enviar al proveedor</button>}
       {k.estado==='Enviada'&&<button disabled={busy} onClick={()=>void enviar(k)}>Reenviar correo</button>}
       {['Por validar','Enviada','Objetada','Firmada'].includes(k.estado)&&<button className={styles.danger} disabled={busy} onClick={()=>devolver(k)}>Devolver a la sede</button>}</>}
     </div></td></tr>
    {abierta===k.id&&<tr><td colSpan={tab==='firmadas'?6:5}><table className={styles.table}><tbody>{k.detalle.map(l=><tr key={l.id}><td>{dia(l.fecha)}</td><td>{l.concepto}</td><td>{[l.contrato,l.clienta].filter(Boolean).join(' · ')}</td><td>{money(l.valor)}</td></tr>)}</tbody></table>
     <small>Se consigna a: {[k.banco,k.tipo_cuenta,k.numero_cuenta].filter(Boolean).join(' · ')||'sin datos bancarios: complétalos en la ficha del proveedor'}</small></td></tr>}
   </Fragment>)}</tbody></table></div>
  {!visibles.length&&<p className={styles.empty}>{tab==='revisar'?'No hay cuentas por revisar. El próximo corte es el viernes a las 12:00 m.':'Nada en esta pestaña.'}</p>}
  {tab==='firmadas'&&elegidas.length>0&&<div className={styles.form} style={{marginTop:12}}>
   <div className={styles.stats} style={{marginBottom:0}}><div><span>{elegidas.length} cuenta(s) por pagar</span><strong>{money(elegidas.reduce((s,k)=>s+Number(k.neto),0))}</strong></div></div>
   <div className={styles.row}><label>Fecha del pago<input type="date" max={today} value={form.fecha_pago} onChange={e=>setForm({...form,fecha_pago:e.target.value})}/></label>
    <label>Medio<ConfigSelect lista="prov_medios_pago" placeholder={null} value={form.medio_pago} onChange={v=>setForm({...form,medio_pago:v})}/></label></div>
   <label>Referencia (opcional)<input value={form.referencia} onChange={e=>setForm({...form,referencia:e.target.value})}/></label>
   <label>Comprobante de la transferencia (sirve uno para todo el lote)<input key={fileKey} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
   <div className={styles.actions}><button className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={()=>void pagar()}>{busy?'Pagando…':'Aprobar y pagar'}</button></div>
  </div>}
 </section>;
}

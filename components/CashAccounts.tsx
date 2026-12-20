'use client';
import MoneyInput from '@/components/MoneyInput';
import ConfigSelect from '@/components/ConfigSelect';
import {useEffect,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {money} from '@/lib/deposits';
import {ACCOUNT_TYPES,CASH_METHODS,accountLabel,accountsFor,needsAccount,parseCashAmount,type CashAccount,type CashDay,type CashMovement,type CashStart,type DepositSummary,type WhereIsMoney} from '@/lib/cash';
import Link from 'next/link';
import styles from '@/app/dashboard/caja/caja.module.css';
import {useFieldRequired} from '@/lib/module-config';

const TYPE_ICON:Record<string,string>={efectivo:'💵',banco:'🏦',billetera:'📱',sin_cuenta:'❔'};

/** Destination selector for a payment method: shows the site's petty cash for cash, or the banks and wallets for the rest. */
export function AccountSelect({medio,cuentas,sedeId,value,onChange}:{medio:string;cuentas?:CashAccount[];sedeId:string;value:string;onChange:(id:string)=>void}){
 const options=accountsFor(medio,cuentas,sedeId);
 if(medio==='Efectivo')return <span className={styles.help}>Queda en: <strong>{options[0]?.nombre||'Caja menor de la sede'}</strong></span>;
 if(!options.length)return <span className={styles.help}>Sin cuentas configuradas</span>;
 return <select value={value} onChange={e=>onChange(e.target.value)} aria-label="Cuenta donde llegó el dinero">
  <option value="">{needsAccount(medio,options)?'¿A qué cuenta llegó?':'Sin cuenta'}</option>
  {options.map(c=><option key={c.id} value={c.id}>{accountLabel(c)}</option>)}
 </select>;
}

/** Admin-only editor: method, destination account, amount, category and description, with a mandatory reason. */
export function EditMovement({day,movement,onClose,onDone,soloCuenta=false}:{day:CashDay;movement:CashMovement;onClose:()=>void;onDone:(m:string)=>void;soloCuenta?:boolean}){
 const fromErp=movement.origen==='pago'||movement.origen==='deposito'||movement.origen==='devolucion',deposit=movement.origen==='deposito'||movement.origen==='devolucion';
 const [medio,setMedio]=useState(movement.medio),[cuenta,setCuenta]=useState(movement.medio==='Efectivo'?'':movement.cuenta_id||''),[valor,setValor]=useState(String(movement.valor));
 const [categoria,setCategoria]=useState(movement.categoria),[descripcion,setDescripcion]=useState(movement.descripcion||''),[motivo,setMotivo]=useState('');
 // Date: a movement registered later (e.g. a sale recorded days after) moves to its real day; abonos and deposits keep theirs.
 const [fecha,setFecha]=useState(day.fecha);
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError('');
  const amount=Number(valor)===Number(movement.valor)?Number(movement.valor):parseCashAmount(valor);
  if(!amount){setError('Escribe un valor válido.');return;}
  if(needsAccount(medio,accountsFor(medio,day.cuentas,day.sede_id))&&!cuenta){setError('Elige la cuenta o banco donde llegó el dinero.');return;}
  if(motivo.trim().length<5){setError('Escribe el motivo del cambio (mínimo 5 caracteres).');return;}
  setSaving(true);
  const {error:re}=await supabase.rpc('editar_movimiento_caja',{p_id:movement.id,p_datos:{medio,cuenta_id:medio==='Efectivo'?null:(cuenta||null),valor:amount,categoria,descripcion:descripcion.trim(),...(fecha!==day.fecha?{fecha}:{})},p_motivo:motivo.trim()});
  setSaving(false);
  if(re)setError(re.message);else onDone(fecha!==day.fecha?`Movimiento pasado al ${fecha.split('-').reverse().join('/')}${movement.categoria==='Venta de vestido'?' (la venta y su comprobante también)':''}. El cambio queda en el historial.`:movement.origen==='pago'&&amount!==Number(movement.valor)?'Movimiento editado. El pago y el saldo del contrato se ajustaron.':'Movimiento editado. El cambio queda en el historial.');
 };
 return <div className={styles.overlay} role="dialog" aria-modal="true" onClick={e=>{if(e.target===e.currentTarget&&!saving)onClose();}}>
  <form className={styles.dialog} onSubmit={submit}><h2>Editar movimiento</h2>
   <fieldset disabled={saving} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
    <p className={styles.help}>{movement.tipo==='ingreso'?'Ingreso':'Egreso'} · {movement.categoria}{movement.numero_contrato?` · ${movement.numero_contrato} · ${movement.cliente}`:''}</p>
    <div className={styles.row}><label>Medio<select value={medio} onChange={e=>{setMedio(e.target.value);setCuenta('');}}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
     <label>Cuenta donde está el dinero<AccountSelect medio={medio} cuentas={day.cuentas} sedeId={day.sede_id} value={cuenta} onChange={setCuenta}/></label></div>
    <div className={styles.row}><label>Valor (COP)<MoneyInput inputMode="decimal" value={valor} disabled={deposit||soloCuenta} onChange={e=>setValor(e.target.value)}/>{deposit&&<span className={styles.help}>El valor de un depósito se cambia en Depósitos → Modificar valor.</span>}{movement.origen==='pago'&&<span className={styles.help}>Cambia también el pago y el saldo del contrato.</span>}</label>
     <label>Categoría<ConfigSelect lista={`caja_categorias_${movement.tipo}`} placeholder={null} fijos={movement.tipo==='ingreso'?['Base de caja']:[]} disabled={fromErp||soloCuenta} value={categoria} onChange={setCategoria}/></label></div>
    <label>Fecha del movimiento<input type="date" value={fecha} max={new Date().toLocaleDateString('en-CA',{timeZone:'America/Bogota'})} disabled={fromErp} onChange={e=>setFecha(e.target.value)}/>{fromErp?<span className={styles.help}>La fecha de un abono o depósito no se cambia aquí.</span>:<span className={styles.help}>Si se registró otro día, escoge la fecha real. Ese día debe estar abierto (si está cerrado, reábrelo primero).</span>}</label>
    <label>Descripción<input maxLength={500} value={descripcion} onChange={e=>setDescripcion(e.target.value)}/></label>
    <label>Motivo del cambio (obligatorio)<textarea maxLength={500} value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ej.: la clienta pagó en efectivo, no por transferencia"/></label>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.actions} style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
     <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
     <button type="submit" className={`${styles.button} ${styles.primary}`}>{saving?'Guardando…':'Guardar cambio'}</button>
    </div>
   </fieldset>
  </form>
 </div>;
}

/** "¿Dónde está la plata?": where the money of the period is (each site's petty cash, each bank, each wallet) and what is still not in the cash register. */
export function WhereIsMoneyView({today,sites=[]}:{today:string;sites?:{sede_id:string;sede:string}[]}){
 const [sede,setSede]=useState(''),[desde,setDesde]=useState(today.slice(0,8)+'01'),[hasta,setHasta]=useState(today),[data,setData]=useState<WhereIsMoney|null>(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
 const loading=!error&&(data===null||data.desde!==desde||data.hasta!==hasta||(data as WhereIsMoney&{sede?:string}).sede!==sede);
 useEffect(()=>{
  let live=true;
  void (async()=>{
   const {data:res,error:re}=await supabase.rpc('donde_esta_la_plata',{p_desde:desde,p_hasta:hasta,p_sede:sede||null});
   if(!live)return;
   if(re){setError(re.message);setData(null);}else{setError('');setData({...(res as WhereIsMoney),sede} as WhereIsMoney);}
  })();
  return()=>{live=false;};
 },[desde,hasta,sede,version]);
 const rows=data?.cuentas||[],sum=(k:'ingresos'|'egresos'|'neto')=>rows.reduce((t,r)=>t+Number(r[k]||0),0);
 const cash=rows.filter(r=>r.tipo==='efectivo'),banks=rows.filter(r=>r.tipo==='banco'||r.tipo==='billetera'),unassigned=rows.filter(r=>r.tipo==='sin_cuenta');
 const neto=(list:typeof rows)=>list.reduce((t,r)=>t+Number(r.neto||0),0);
 return <>
  <div className={styles.toolbar} style={{marginBottom:18}}>
   {sites.length>1&&<label>Sede<select value={sede} onChange={e=>{setError('');setSede(e.target.value);}}><option value="">Todas las sedes</option>{sites.map(s=><option key={s.sede_id} value={s.sede_id}>{s.sede}</option>)}</select></label>}
   <label>Desde<input type="date" max={hasta} value={desde} onChange={e=>{if(e.target.value){setError('');setDesde(e.target.value);}}}/></label>
   <label>Hasta<input type="date" max={today} value={hasta} onChange={e=>{if(e.target.value){setError('');setHasta(e.target.value);if(e.target.value<desde)setDesde(e.target.value);}}}/></label>
   <button className={styles.button} onClick={()=>{setData(null);setVersion(v=>v+1);}} disabled={loading}><RefreshCw size={14} style={{display:'inline',verticalAlign:'-2px'}}/> {loading?'Actualizando…':'Actualizar'}</button>
  </div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  <div className={styles.stats}>
   <div><span>Entró ({sede?sites.find(s=>s.sede_id===sede)?.sede:'todas las cuentas'})</span><strong className={styles.in}>{money(sum('ingresos'))}</strong></div>
   <div><span>Salió ({sede?sites.find(s=>s.sede_id===sede)?.sede:'todas las cuentas'})</span><strong className={styles.out}>{money(sum('egresos'))}</strong></div>
   <div><span>💵 Neto en cajas menores</span><strong>{money(neto(cash))}</strong></div>
   <div><span>🏦 Neto en bancos y billeteras</span><strong>{money(neto(banks))}</strong></div>
   {unassigned.length>0&&<div><span>❔ Sin cuenta asignada</span><strong className={styles.out}>{money(neto(unassigned))}</strong><span>Asígnala con “Editar” en la caja del día</span></div>}
   <div><span>Depósitos en garantía (aparte) recibidos / devueltos</span><strong>{money(Number(data?.depositos.recibidos||0))} / {money(Number(data?.depositos.devueltos||0))}</strong><span>No entran a la caja · ver pestaña Depósitos</span></div>
  </div>
  <section className={styles.card}><h2>¿Dónde está la plata?</h2><p>Por cada cuenta: lo que entró y salió en el periodo y de dónde vino, desde el inicio de la caja de cada sede. Solo cuenta lo registrado en los cierres de caja; los depósitos en garantía se llevan aparte.</p>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Cuenta</th><th>Entró</th><th>Salió</th><th>Neto</th><th>Pagos de contratos</th><th>Otros (ingresos y base / egresos)</th><th>Por sede</th><th>Efectivo en caja (último cierre)</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.cuenta_id||r.nombre}>
     <td><strong>{TYPE_ICON[r.tipo]} {r.nombre}</strong>{(r.banco||r.numero)&&<small>{[r.banco,r.numero&&`****${r.numero.slice(-4)}`].filter(Boolean).join(' · ')}</small>}{r.activo===false&&<small>Inactiva</small>}<small>{r.movimientos} movimiento{r.movimientos===1?'':'s'}</small></td>
     <td className={styles.in}>{money(r.ingresos)}</td><td className={styles.out}>{money(r.egresos)}</td><td><strong>{money(r.neto)}</strong></td>
     <td>{money(r.pagos)}</td><td>{money(r.otros_ingresos)} / {money(r.otros_egresos)}</td>
     <td>{Object.entries(r.por_sede||{}).map(([s,v])=><small key={s}>{s}: {money(v)}</small>)}</td>
     <td>{r.efectivo_en_caja===null?'—':money(r.efectivo_en_caja)}</td></tr>)}</tbody></table></div>
   {!rows.length&&<p className={styles.empty}>{loading?'Cargando…':'No hay movimientos de caja en este periodo.'}</p>}
  </section>
  {!!data?.sin_registrar.length&&<section className={styles.card}><h2>Registrado en el ERP pero no en la caja</h2><p>Pagos de contratos del periodo (desde el inicio de la caja) que nadie ha agregado a la caja de su sede: hasta que se agreguen no se sabe a qué cuenta llegaron.</p>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Sede</th><th>Pagos sin registrar</th></tr></thead>
    <tbody>{data.sin_registrar.map(p=><tr key={p.sede_id}><td><strong>{p.sede}</strong></td><td>{p.pagos} · {money(p.valor_pagos)}</td></tr>)}</tbody></table></div>
  </section>}
 </>;
}

type Site={sede_id:string;sede:string};
const EMPTY={id:'',nombre:'',tipo:'banco' as CashAccount['tipo'],banco:'',numero:'',titular:'',tipo_cuenta:'',llave:'',solo_depositos:false,sede_id:'',activo:true,orden:0};

/** Accounts and petty cash: admins add banks and wallets, rename the petty cash of each site and deactivate old accounts. */
export function AccountsAdmin({sites,isAdmin,canManage=isAdmin}:{sites:Site[];isAdmin:boolean;canManage?:boolean}){
 // Leaders and franchisees manage only the accounts of their own sites (sites = the sites they can see).
 const propia=(sedeId:string|null)=>isAdmin||(!!sedeId&&sites.some(s=>s.sede_id===sedeId));
 const cuentaObligatoria=useFieldRequired('cuenta_caja','cuenta');
 const [rows,setRows]=useState<CashAccount[]|null>(null),[form,setForm]=useState(EMPTY),[error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false),[version,setVersion]=useState(0),[verInactivas,setVerInactivas]=useState(false);
 useEffect(()=>{
  let live=true;
  void (async()=>{const {data,error:re}=await supabase.rpc('cuentas_dinero_lista');if(!live)return;if(re)setError(re.message);else setRows((data||[]) as CashAccount[]);})();
  return()=>{live=false;};
 },[version]);
 const edit=(c:CashAccount)=>{setNotice('');setError('');setForm({id:c.id,nombre:c.nombre,tipo:c.tipo,banco:c.banco||'',numero:c.numero||'',titular:c.titular||'',tipo_cuenta:c.tipo_cuenta||'',llave:c.llave||'',solo_depositos:!!c.solo_depositos,sede_id:c.sede_id||'',activo:c.activo,orden:c.orden});document.getElementById('cuenta-form')?.scrollIntoView({behavior:'smooth',block:'start'});};
 // Deactivate or reactivate from the list, with the account's own data (it is never deleted: its history stays).
 const alternar=async(c:CashAccount)=>{
  setNotice('');setError('');
  const {error:re}=await supabase.rpc('guardar_cuenta_dinero',{p_datos:{id:c.id,nombre:c.nombre,tipo:c.tipo,banco:c.banco||'',numero:c.numero||'',titular:c.titular||'',tipo_cuenta:c.tipo_cuenta||'',llave:c.llave||'',solo_depositos:!!c.solo_depositos,sede_id:c.sede_id||null,activo:!c.activo,orden:c.orden}});
  if(re){setError(re.message);return;}
  setNotice(c.activo?`«${c.nombre}» quedó desactivada: ya no aparece al registrar movimientos.`:`«${c.nombre}» quedó activa.`);setVersion(v=>v+1);
 };
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError('');
  // The name is no longer typed: it is built from class, bank, account type and site (e.g. «Bancolombia Ahorros Bogotá»).
  const sedeNombre=sites.find(s=>s.sede_id===form.sede_id)?.sede||'';
  const nombre=(form.tipo==='efectivo'?`Caja menor ${sedeNombre}`:[form.solo_depositos?'Depósitos':'',form.banco.trim()||'Billetera',form.tipo==='banco'&&form.tipo_cuenta?(form.tipo_cuenta==='ahorros'?'Ahorros':'Corriente'):'',form.solo_depositos?'':sedeNombre||'Todas las sedes'].filter(Boolean).join(' ')).trim().slice(0,80);
  if(form.tipo==='efectivo'&&!form.sede_id){setError('La caja menor debe pertenecer a una sede.');return;}
  if(!isAdmin&&!form.sede_id){setError('Elige la sede de la cuenta.');return;}
  if(form.tipo==='banco'&&!form.banco.trim()){setError('Escribe el banco.');return;}
  if(cuentaObligatoria&&form.tipo!=='efectivo'&&!form.numero.trim()&&!form.llave.trim()){setError('Escribe el número de cuenta o la llave.');return;}
  setSaving(true);
  const {error:re}=await supabase.rpc('guardar_cuenta_dinero',{p_datos:{...form,nombre,id:form.id||null,sede_id:form.sede_id||null}});
  setSaving(false);
  if(re){setError(re.message);return;}
  setNotice(form.id?'Cuenta actualizada.':'Cuenta creada.');setForm(EMPTY);setVersion(v=>v+1);
 };
 const set=(k:keyof typeof EMPTY,v:string|boolean|number)=>setForm(f=>({...f,[k]:v}));
 return <>
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}
  <section className={styles.card}><h2>Cuentas y caja menor</h2><p>El efectivo de cada sede queda en su caja menor. Las transferencias y pagos con tarjeta se asignan a la cuenta bancaria o billetera donde llegaron. Una cuenta sin sede sirve para todas las sedes. Las cuentas de depósitos no aparecen en caja, gastos ni abonos.</p>
   {(rows||[]).some(c=>!c.activo)&&<label className={styles.check}><input type="checkbox" checked={verInactivas} onChange={e=>setVerInactivas(e.target.checked)}/> Ver también las cuentas desactivadas</label>}
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Cuenta</th><th>Clase</th><th>Banco / número / llave</th><th>Titular</th><th>Sede</th><th>Estado</th>{canManage&&<th></th>}</tr></thead>
    <tbody>{(rows||[]).filter(c=>c.activo||verInactivas).map(c=><tr key={c.id} className={c.activo?'':styles.annulled}><td><strong>{TYPE_ICON[c.tipo]} {c.nombre}</strong>{c.solo_depositos&&<> <span className={styles.badge}>Solo depósitos</span></>}</td><td>{ACCOUNT_TYPES[c.tipo]}</td><td>{[c.banco,c.tipo_cuenta?(c.tipo_cuenta==='ahorros'?'Ahorros':'Corriente'):null,c.numero,c.llave?`Llave ${c.llave}`:null].filter(Boolean).join(' · ')||'—'}</td><td>{c.titular||'—'}</td><td>{c.sede||'Todas las sedes'}</td>
     <td>{c.activo?<span className={`${styles.badge} ${styles.badgeIn}`}>Activa</span>:<span className={styles.badge}>Inactiva</span>}</td>
     {canManage&&<td>{propia(c.sede_id)&&<div style={{display:'flex',gap:6}}><button className={styles.button} onClick={()=>edit(c)}>Editar</button><button className={styles.button} onClick={()=>void alternar(c)}>{c.activo?'Desactivar':'Activar'}</button></div>}</td>}</tr>)}</tbody></table></div>
   {!rows?.length&&<p className={styles.empty}>{rows?'No hay cuentas configuradas.':'Cargando…'}</p>}
  </section>
  {canManage&&<section id="cuenta-form" className={styles.card}><h2>{form.id?`Editar cuenta · ${form.nombre}`:'Nueva cuenta'}</h2>
   <form className={styles.form} onSubmit={submit}><fieldset disabled={saving} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
    <div className={styles.row}><label>Clase<select value={form.tipo} onChange={e=>set('tipo',e.target.value)}>{Object.entries(ACCOUNT_TYPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>Sede<select value={form.sede_id} onChange={e=>set('sede_id',e.target.value)}>{isAdmin&&form.tipo!=='efectivo'&&<option value="">Todas las sedes</option>}{(!isAdmin||form.tipo==='efectivo')&&<option value="">Elige la sede</option>}{sites.map(s=><option key={s.sede_id} value={s.sede_id}>{s.sede}</option>)}</select></label></div>
    {form.tipo!=='efectivo'&&<div className={styles.row}><label>Banco o plataforma{form.tipo==='banco'?' (obligatorio)':''}<ConfigSelect lista="banco" value={form.banco} onChange={v=>set('banco',v)} placeholder="Elige el banco"/></label>
     {form.tipo==='banco'?<label>Tipo de cuenta<select value={form.tipo_cuenta} onChange={e=>set('tipo_cuenta',e.target.value)}><option value="">Elige</option><option value="ahorros">Ahorros</option><option value="corriente">Corriente</option></select></label>:<label>Titular<input maxLength={120} value={form.titular} onChange={e=>set('titular',e.target.value)}/></label>}</div>}
    {form.tipo!=='efectivo'&&<div className={styles.row}><label>Número de cuenta<input maxLength={40} inputMode="numeric" value={form.numero} onChange={e=>set('numero',e.target.value)}/></label>
     <label>Llave (Bre-B)<input maxLength={60} value={form.llave} onChange={e=>set('llave',e.target.value)} placeholder="Celular, cédula, correo o @llave"/></label></div>}
    {form.tipo==='banco'&&<label>Titular<input maxLength={120} value={form.titular} onChange={e=>set('titular',e.target.value)}/></label>}
    {form.tipo!=='efectivo'&&<label className={styles.check}><input type="checkbox" checked={form.solo_depositos} onChange={e=>set('solo_depositos',e.target.checked)}/> Solo para depósitos en garantía (no aparece en caja, gastos ni abonos)</label>}
    <label className={styles.check}><input type="checkbox" checked={form.activo} onChange={e=>set('activo',e.target.checked)}/> Activa (se puede elegir al registrar movimientos)</label>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div style={{display:'flex',gap:8}}>
     <button type="submit" className={`${styles.button} ${styles.primary}`}>{saving?'Guardando…':form.id?'Guardar cambios':'Crear cuenta'}</button>
     {form.id&&<button type="button" className={styles.button} onClick={()=>{setForm(EMPTY);setError('');}}>Cancelar</button>}
    </div>
   </fieldset></form>
  </section>}
  {!canManage&&error&&<p role="alert" className={styles.error}>{error}</p>}
 </>;
}

/** Guarantee deposits kept apart from the cash register: received, returned and withheld by site and method, from the deposits ledger. */
export function DepositsView({today}:{today:string}){
 const [desde,setDesde]=useState(today.slice(0,8)+'01'),[hasta,setHasta]=useState(today),[data,setData]=useState<(DepositSummary&{key:string})|null>(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
 const key=`${desde}:${hasta}:${version}`,loading=!error&&data?.key!==key;
 useEffect(()=>{
  let live=true;
  void (async()=>{
   const {data:res,error:re}=await supabase.rpc('depositos_resumen',{p_desde:desde,p_hasta:hasta});
   if(!live)return;
   if(re){setError(re.message);setData(null);}else{setError('');setData({...(res as DepositSummary),key:`${desde}:${hasta}:${version}`});}
  })();
  return()=>{live=false;};
 },[desde,hasta,version]);
 const rows=data?.filas||[];
 return <>
  <div className={styles.toolbar} style={{marginBottom:18}}>
   <label>Desde<input type="date" max={hasta} value={desde} onChange={e=>{if(e.target.value){setError('');setDesde(e.target.value);}}}/></label>
   <label>Hasta<input type="date" max={today} value={hasta} onChange={e=>{if(e.target.value){setError('');setHasta(e.target.value);if(e.target.value<desde)setDesde(e.target.value);}}}/></label>
   <button className={styles.button} onClick={()=>setVersion(v=>v+1)} disabled={loading}><RefreshCw size={14} style={{display:'inline',verticalAlign:'-2px'}}/> {loading?'Actualizando…':'Actualizar'}</button>
  </div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  <div className={styles.stats}>
   <div><span>Depósitos recibidos</span><strong className={styles.in}>{money(Number(data?.recibidos||0))}</strong></div>
   <div><span>Depósitos devueltos</span><strong className={styles.out}>{money(Number(data?.devueltos||0))}</strong></div>
   <div><span>Retenido (descuentos)</span><strong>{money(Number(data?.retenidos||0))}</strong></div>
   <div><span>Neto del periodo</span><strong>{money(Number(data?.recibidos||0)-Number(data?.devueltos||0))}</strong></div>
  </div>
  <section className={styles.card}><h2>Depósitos en garantía (contabilidad aparte)</h2>
   <p>Los depósitos no entran a la caja ni a su cierre: se llevan con su propio registro en <Link href="/dashboard/devoluciones-depositos">Depósitos y devoluciones</Link>, donde está el detalle de cada movimiento con su comprobante.</p>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Sede</th><th>Medio</th><th>Recibidos</th><th>Devueltos</th><th>Retenido</th><th>Neto</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.sede_id+r.metodo}><td><strong>{r.sede}</strong></td><td>{r.metodo}</td>
     <td className={styles.in}>{money(r.recibidos)}<small>{r.n_recibidos} movimiento{r.n_recibidos===1?'':'s'}</small></td>
     <td className={styles.out}>{money(r.devueltos)}<small>{r.n_devueltos} devolución{r.n_devueltos===1?'':'es'}</small></td>
     <td>{money(r.retenidos)}</td><td><strong>{money(r.neto)}</strong></td></tr>)}</tbody></table></div>
   {!rows.length&&<p className={styles.empty}>{loading?'Cargando…':'No hay movimientos de depósitos en este periodo.'}</p>}
  </section>
 </>;
}

/** When each site's cash register starts counting and with how much (admins can restart it at 0 from a date). */
export function CashStartAdmin({isAdmin,today}:{isAdmin:boolean;today:string}){
 const [rows,setRows]=useState<CashStart[]|null>(null),[editing,setEditing]=useState<CashStart|null>(null),[fecha,setFecha]=useState(''),[saldo,setSaldo]=useState('0'),[motivo,setMotivo]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false),[version,setVersion]=useState(0);
 useEffect(()=>{
  let live=true;
  void (async()=>{const {data,error:re}=await supabase.rpc('caja_inicios');if(!live)return;if(re)setError(re.message);else setRows((data||[]) as CashStart[]);})();
  return()=>{live=false;};
 },[version]);
 // «Días atrasados»: until a date the store can register movements older than 31 days (to bring an old cash register up to date).
 const atrasos=async(r:CashStart)=>{const hasta=window.prompt(r.atrasos_hasta?`${r.sede} puede registrar días atrasados hasta el ${r.atrasos_hasta}. Escribe la nueva fecha final (AAAA-MM-DD) o déjalo vacío para quitar el permiso.`:`¿Hasta qué fecha puede ${r.sede} registrar días de más de 31 días atrás? (AAAA-MM-DD, máximo 60 días)`,r.atrasos_hasta||'');if(hasta===null)return;
  const fin=hasta.trim()||null;if(fin&&!/^\d{4}-\d{2}-\d{2}$/.test(fin)){setError('Escribe la fecha como AAAA-MM-DD.');return;}
  const motivo=fin?window.prompt('Motivo (por ejemplo: «poner al día la caja de octubre»)')||'':'';
  setError('');setNotice('');const {error:re}=await supabase.rpc('caja_permitir_atrasos',{p_sede:r.sede_id,p_hasta:fin,p_motivo:motivo});
  if(re){setError(re.message);return;}setNotice(fin?`${r.sede} puede registrar días atrasados hasta el ${fin}.`:`${r.sede} vuelve a la regla de 31 días.`);setVersion(v=>v+1);};
 const open=(r:CashStart)=>{setEditing(r);setFecha(r.fecha_inicio||today);setSaldo(String(Number(r.saldo_inicio||0)));setMotivo('');setError('');setNotice('');};
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(!editing||saving)return;setError('');
  const amount=saldo.trim()==='0'?0:parseCashAmount(saldo);
  if(amount===null){setError('Escribe el saldo de inicio (0 si la caja empieza vacía).');return;}
  if(motivo.trim().length<5){setError('Escribe el motivo (mínimo 5 caracteres).');return;}
  setSaving(true);
  const {error:re}=await supabase.rpc('guardar_inicio_caja',{p_sede:editing.sede_id,p_fecha:fecha,p_saldo:amount,p_motivo:motivo.trim()});
  setSaving(false);
  if(re){setError(re.message);return;}
  setNotice(`La caja de ${editing.sede} ahora cuenta desde el ${fecha} con ${money(amount)}.`);setEditing(null);setVersion(v=>v+1);
 };
 return <section className={styles.card}><h2>Inicio de la caja por sede</h2>
  <p>La caja de cada sede cuenta desde su fecha de inicio con el saldo indicado; lo anterior no se tiene en cuenta. Para empezar de 0, pon la fecha desde la que quieres contar y saldo 0.</p>
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Sede</th><th>Cuenta desde</th><th>Saldo de inicio</th><th>Días atrasados</th><th>Último cambio</th>{isAdmin&&<th></th>}</tr></thead>
   <tbody>{(rows||[]).map(r=><tr key={r.sede_id}><td><strong>{r.sede}</strong></td><td>{r.fecha_inicio||'Sin fecha (todo el historial)'}</td><td>{money(Number(r.saldo_inicio||0))}</td>
    <td>{r.atrasos_hasta&&r.atrasos_hasta>=today?<>Hasta el {r.atrasos_hasta}<br/><small>{r.atrasos_motivo}</small></>:'Regla de 31 días'}</td>
    <td>{r.actualizado_por?<small>{r.actualizado_por}</small>:'—'}</td>{isAdmin&&<td style={{whiteSpace:'nowrap'}}><button className={styles.button} onClick={()=>open(r)}>Cambiar</button> <button className={styles.button} onClick={()=>void atrasos(r)}>Días atrasados</button></td>}</tr>)}</tbody></table></div>
  {editing&&<form className={styles.form} onSubmit={submit} style={{marginTop:12}}><fieldset disabled={saving} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
   <strong>{editing.sede}</strong>
   <div className={styles.row}><label>Cuenta desde<input type="date" max={today} value={fecha} onChange={e=>setFecha(e.target.value)}/></label>
    <label>Saldo de inicio en efectivo (COP)<MoneyInput inputMode="decimal" value={saldo} onChange={e=>setSaldo(e.target.value)}/></label></div>
   <label>Motivo (obligatorio)<input maxLength={500} value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ej.: empezamos la caja de cero"/></label>
   <span className={styles.help}>Si ya hay cierres desde esa fecha, primero hay que reabrirlos.</span>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <div style={{display:'flex',gap:8}}><button type="submit" className={`${styles.button} ${styles.primary}`}>{saving?'Guardando…':'Guardar'}</button><button type="button" className={styles.button} onClick={()=>setEditing(null)}>Cancelar</button></div>
  </fieldset></form>}
  {!editing&&error&&<p role="alert" className={styles.error}>{error}</p>}
 </section>;
}

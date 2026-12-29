'use client';
import MoneyInput from '@/components/MoneyInput';
import ConfigSelect from '@/components/ConfigSelect';
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {RefreshCw,Lock,Unlock,Paperclip} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {ofrecerPagoFijo} from '@/lib/pagos-fijos-vincular';
import SiigoCompra from '@/components/SiigoCompra';
import {can,usePermissions} from '@/lib/use-permissions';
import {bogotaDay} from '@/lib/contract-calendar';
import {money} from '@/lib/deposits';
import {AccountSelect,AccountsAdmin,CashStartAdmin,DepositsView,EditMovement,WhereIsMoneyView} from '@/components/CashAccounts';
import DepositsNotInCash from '@/components/DepositsNotInCash';
import {CASH_BASE,CASH_CATEGORIES,CASH_METHODS,accountsFor,cashDifference,cashReceiptPath,editSummary,expectedCash,needsAccount,parseCashAmount,siteTotals,type CashDay,type CashMissingSupport,type CashMovement,type CashSiteSummary,type CashSuggestion,type CashSupport} from '@/lib/cash';
import {SUPPORT_ACCEPT,SUPPORT_BUCKET,supportFileError,supportPath,supportType} from '@/lib/payment-support';
import styles from '@/app/dashboard/caja/caja.module.css';
import SiigoAlDia from '@/components/SiigoAlDia';
import SiigoConciliacion from '@/components/SiigoConciliacion';
import AnulacionesPago from '@/components/AnulacionesPago';
import {useAprobadorSedes} from '@/lib/aprobador-contable';
import CashLimitsAdmin from '@/components/CashLimitsAdmin';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,sumaColumna,type Reporte,type ReporteSoporte} from '@/lib/reporte-descarga';
import CajaPendientes from '@/components/CajaPendientes';
import NovedadesContables from '@/components/NovedadesContables';

type Profile={id:string;rol:string;sede_id:string|null};
const ALL='todas';
const DENOMINACIONES=[100000,50000,20000,10000,5000,2000,1000];
/** «Descargar» of Cierres de caja: the selected day of one store, or the summary of all stores for the period. */
function reporteCaja(sede:string,siteName:string,fecha:string,desde:string,day:CashDay|null,sites:CashSiteSummary[]):Reporte|null{
 if(sede===ALL){
  const filas=sites.map(r=>[r.sede,Number(r.ingresos),Number(r.egresos),Number(r.ingresos)-Number(r.egresos),Number(r.ingresos_efectivo),Number(r.egresos_efectivo),Number(r.saldo_actual),r.dias_cerrados,r.dias_con_movimientos_sin_cierre,Number(r.diferencia)]);
  return {titulo:'Cierres de caja · Todas las sedes',periodo:`Del ${fecha2(desde)} al ${fecha2(fecha)}`,archivo:nombreArchivo('cierres-de-caja','todas',desde,fecha),
   tablas:[{columnas:[{t:'Sede'},{t:'Ingresos',tipo:'dinero'},{t:'Egresos',tipo:'dinero'},{t:'Neto',tipo:'dinero'},{t:'Efectivo entró',tipo:'dinero'},{t:'Efectivo salió',tipo:'dinero'},{t:'Efectivo en caja (último cierre)',tipo:'dinero'},{t:'Días cerrados',tipo:'numero'},{t:'Días sin cerrar',tipo:'numero'},{t:'Diferencias',tipo:'dinero'}],
    filas,totales:['Total',...[1,2,3,4,5,6,7,8,9].map(i=>sumaColumna(filas,i))]}]};
 }
 if(!day)return null;
 const dep=Number(day.totales.depositos_efectivo||0),ie=Number(day.totales.ingresos_efectivo||0),ee=Number(day.totales.egresos_efectivo||0);
 const esperado=day.cierre?Number(day.cierre.esperado):expectedCash(day.saldo_inicial,ie+dep,ee);
 const activos=day.movimientos.filter(m=>!m.anulado_at);
 const filas=day.movimientos.map(m=>[time(m.created_at),m.tipo==='ingreso'?'Ingreso':'Egreso',m.categoria,[m.numero_contrato,m.cliente,m.descripcion].filter(Boolean).join(' · '),m.medio,m.cuenta||'Sin cuenta',(m.tipo==='egreso'?-1:1)*Number(m.valor),m.usuario,m.anulado_at?`Anulado: ${m.motivo_anulacion||''}`:'']);
 const porCuenta=(day.totales.por_cuenta||[]).map(c=>[c.cuenta,Number(c.ingresos),Number(c.egresos),Number(c.ingresos)-Number(c.egresos)]);
 // «PDF con soportes»: the receipts of the day's active movements (payment supports and receipts of manual movements).
 const soportes:ReporteSoporte[]=activos.flatMap(m=>{const t=`${time(m.created_at)} · ${m.tipo==='ingreso'?'Ingreso':'Egreso'} · ${[m.numero_contrato,m.cliente].filter(Boolean).join(' · ')||m.categoria} · ${m.medio} · $${Math.round(Number(m.valor)).toLocaleString('es-CO')}`;
  const ps:ReporteSoporte[]=[...(m.soportes||[]).map(x=>({titulo:t,path:x.path,bucket:SUPPORT_BUCKET})),...(m.comprobante_path?[{titulo:t,path:m.comprobante_path,bucket:'comprobantes_caja'}]:[])];
  return ps.map((x,i)=>ps.length>1?{...x,titulo:`${x.titulo} · soporte ${i+1} de ${ps.length}`}:x);});
 return {titulo:'Cierre de caja del día',sede:siteName,periodo:fecha2(day.fecha),archivo:nombreArchivo('caja',siteName,day.fecha),soportes,
  nota:day.cierre?`Caja cerrada por ${day.cierre.cerrado_por_nombre} a las ${time(day.cierre.cerrado_at)}${day.cierre.observaciones?` · ${day.cierre.observaciones}`:''}`:'Caja abierta (sin cerrar).',
  resumen:[['Saldo inicial en efectivo',Number(day.saldo_inicial)],['Ingresos en efectivo',ie],['Depósitos en efectivo (aparte)',dep],['Egresos en efectivo',ee],['Efectivo esperado en caja',esperado],
   ...(day.cierre?[['Efectivo contado',Number(day.cierre.contado)] as [string,number],['Diferencia',Number(day.cierre.diferencia)] as [string,number]]:[]),
   ['Ingresos (todos los medios)',Number(day.totales.ingresos)],['Egresos (todos los medios)',Number(day.totales.egresos)]],
  tablas:[...(porCuenta.length?[{titulo:'¿Dónde quedó el dinero?',columnas:[{t:'Cuenta'},{t:'Entró',tipo:'dinero' as const},{t:'Salió',tipo:'dinero' as const},{t:'Neto',tipo:'dinero' as const}],filas:porCuenta,totales:['Total',sumaColumna(porCuenta,1),sumaColumna(porCuenta,2),sumaColumna(porCuenta,3)]}]:[]),
   {titulo:`Movimientos del día (${activos.length})`,columnas:[{t:'Hora',ancho:8},{t:'Tipo',ancho:9},{t:'Categoría',ancho:16},{t:'Detalle',ancho:34},{t:'Medio',ancho:12},{t:'Cuenta',ancho:16},{t:'Valor',tipo:'dinero',ancho:13},{t:'Registró',ancho:14},{t:'Estado',ancho:14}],
    filas,totales:['Neto','','','','','',activos.reduce((t,m)=>t+(m.tipo==='egreso'?-1:1)*Number(m.valor),0),'','']}]};
}
const fecha2=(d:string)=>d.split('-').reverse().join('/');
const time=(iso:string)=>new Date(iso).toLocaleTimeString('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit'});
const errorText=(e:unknown,fallback:string)=>e&&typeof e==='object'&&'message' in e&&typeof (e as {message:unknown}).message==='string'?(e as {message:string}).message:fallback;

const openSupport=async(path:string,onError:(m:string)=>void)=>{const {data,error}=await supabase.storage.from(SUPPORT_BUCKET).createSignedUrl(path,300);if(error||!data)onError('No se pudo abrir el soporte.');else window.open(data.signedUrl,'_blank','noopener,noreferrer');};

/** Payment support cell: links to each file, "Histórico" for payments from before supports were required, or a warning. */
function SupportCell({soportes,historico,onError}:{soportes?:CashSupport[]|null;historico?:boolean|null;onError:(m:string)=>void}){
 if(soportes?.length)return <>{soportes.map(s=><button key={s.id} className={styles.button} title={`${s.nombre}${s.subido_por?` · subido por ${s.subido_por}`:''}`} onClick={()=>void openSupport(s.path,onError)}><Paperclip size={12} style={{display:'inline'}}/> Ver soporte</button>)}</>;
 if(historico)return <span className={styles.help}>Histórico</span>;
 return <span className={`${styles.badge} ${styles.badgeWarn}`}>Sin soporte</span>;
}

/** Uploads a support for a payment that has none (only possible while the day is open). */
function AttachSupport({sedeId,pagoId,onDone,onError}:{sedeId:string;pagoId:string;onDone:(m:string)=>void;onError:(m:string)=>void}){
 const input=useRef<HTMLInputElement>(null),[busy,setBusy]=useState(false);
 const upload=async(file:File|undefined)=>{
  if(!file)return;
  const bad=supportFileError(file);if(bad){onError(bad);return;}
  setBusy(true);
  try{
   const path=supportPath(sedeId,file);
   const {error:ue}=await supabase.storage.from(SUPPORT_BUCKET).upload(path,file,{contentType:supportType(file),upsert:false});
   if(ue)throw Error('No se pudo subir el soporte.');
   const {error}=await supabase.rpc('agregar_soporte_pago',{p_pago:pagoId,p_soportes:[{path,nombre:file.name,tipo:supportType(file),tamano:file.size}],p_motivo:'Adjuntado desde el cierre de caja'});
   if(error)throw Error(error.message);
   onDone('Soporte adjuntado.');
  }catch(e){onError(errorText(e,'No se pudo adjuntar el soporte.'));}finally{setBusy(false);}
 };
 return <><button className={styles.button} disabled={busy} onClick={()=>input.current?.click()}>{busy?'Subiendo…':'+ Adjuntar'}</button>
  <input ref={input} type="file" accept={SUPPORT_ACCEPT} hidden onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></>;
}

type PendingPayment={sede_id:string;sede:string;fecha:string;numero_contrato:string|null;cliente:string|null;valor:number;medio:string|null;cerrado:boolean};

/** Contract payments not yet in the cash register: one warning with the list and a button to open each day. */
function PendingPayments({rows,onOpen,abierto=false}:{rows:PendingPayment[];onOpen:(p:PendingPayment)=>void;abierto?:boolean}){
 if(!rows.length)return null;
 const total=rows.reduce((a,p)=>a+(Number(p.valor)||0),0);
 return <details open={abierto||undefined} className={styles.card} style={{borderColor:'#f59e0b',background:'#fffbeb',marginBottom:18}}>
  <summary style={{cursor:'pointer',fontWeight:800}}>⚠️ {rows.length} abonos de contratos sin pasar a caja · {money(total)} · Pulsa para ver y confirmar cada uno en su día</summary>
  <p style={{fontSize:13,margin:'8px 0'}}><strong>Qué hacer:</strong> son pagos que el cliente hizo y quedaron en el contrato, pero aún no están en la caja de su día. Toca <strong>«Arreglar»</strong> en el primero y sigue los pasos que aparecen arriba; al terminar te lleva al siguiente.</p>
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th></th><th>Día</th><th>Contrato</th><th>Valor</th><th>Medio</th><th>Sede</th></tr></thead>
   <tbody>{rows.map((p,i)=><tr key={i}><td><button className={`${styles.button} ${styles.primary}`} onClick={()=>onOpen(p)}>Arreglar</button></td><td>{p.fecha}{p.cerrado&&<small>Día cerrado</small>}</td><td><strong>{p.numero_contrato}</strong><br/><small>{p.cliente}</small></td><td>{money(p.valor)}</td><td>{p.medio||'—'}</td><td>{p.sede}</td></tr>)}</tbody></table></div>
 </details>;
}

/** Step-by-step guide to pass the pending contract payments of the open day into the cash register; says what comes next after each step. */
function GuiaAbonos({day,pending,onNext,onClose}:{day:CashDay;pending:PendingPayment[];onNext:(p:PendingPayment)=>void;onClose:()=>void}){
 const delDia=pending.filter(p=>p.sede_id===day.sede_id&&p.fecha===day.fecha),otro=pending.find(p=>!(p.sede_id===day.sede_id&&p.fecha===day.fecha));
 const ir=(id:string)=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
 const total=delDia.reduce((a,p)=>a+(Number(p.valor)||0),0);
 let paso:number,texto:React.ReactNode,boton:React.ReactNode=null;
 if(delDia.length&&day.cierre){paso=1;texto=<>La caja del <strong>{day.fecha}</strong> está cerrada. Reábrela para poder agregar {delDia.length===1?'el abono':`los ${delDia.length} abonos`} ({money(total)}). Escribe un motivo corto, por ejemplo «agregar abono que faltaba».</>;boton=<button className={`${styles.button} ${styles.primary}`} onClick={()=>ir('paso-reabrir')}>Llevarme a «Reabrir caja»</button>;}
 else if(delDia.length&&!day.puede_operar){paso=1;texto=<>No tienes permiso para registrar en la caja de esta sede. Pídele a la líder de tienda o a contabilidad que agregue {delDia.length===1?'este abono':'estos abonos'}.</>;}
 else if(delDia.length){paso=2;texto=<>Baja a <strong>«Registrados hoy en el ERP»</strong>. En cada abono ({delDia.map(p=>p.numero_contrato).join(', ')}) elige la <strong>cuenta</strong> donde llegó el dinero y toca <strong>«Agregar a la caja»</strong>.</>;boton=<button className={`${styles.button} ${styles.primary}`} onClick={()=>ir('paso-sugerencias')}>Llevarme ahí</button>;}
 else if(!day.cierre&&day.puede_operar){paso=3;texto=<>✅ Los abonos de este día ya están en la caja. Ahora <strong>cierra la caja</strong>: cuenta el efectivo, escríbelo y toca «Cerrar caja».</>;boton=<button className={`${styles.button} ${styles.primary}`} onClick={()=>ir('paso-cerrar')}>Llevarme a «Cerrar caja»</button>;}
 else{paso=4;texto=otro?<>✅ ¡Listo este día! Sigue con el próximo: <strong>{otro.numero_contrato}</strong> del {otro.fecha} ({money(otro.valor)}).</>:<>✅ ¡Todo al día! Ya no quedan abonos sin pasar a caja.</>;boton=otro?<button className={`${styles.button} ${styles.primary}`} onClick={()=>onNext(otro)}>Ir al siguiente</button>:null;}
 return <section id="guia-abonos" className={styles.card} style={{borderColor:'#f59e0b',background:'#fffbeb',marginBottom:18,scrollMarginTop:80}}>
  <p style={{fontSize:11,fontWeight:800,textTransform:'uppercase',letterSpacing:1,color:'#92400e'}}>Guía · Paso {Math.min(paso,3)} de 3{pending.length?` · quedan ${pending.length} abono${pending.length===1?'':'s'} en total`:''}</p>
  <ol style={{fontSize:12,margin:'6px 0 10px 18px',color:'#78350f'}}><li style={{fontWeight:paso===1?800:400}}>Si el día está cerrado, reábrelo.</li><li style={{fontWeight:paso===2?800:400}}>Agrega cada abono a la caja eligiendo la cuenta.</li><li style={{fontWeight:paso===3?800:400}}>Vuelve a cerrar la caja del día.</li></ol>
  <p style={{fontSize:15,margin:'0 0 10px'}}>{texto}</p>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{boton}<button className={styles.button} onClick={onClose}>Ver la lista completa</button></div>
 </section>;
}

/** Cash closings: daily income and expenses per site, the closing count, and a view of every site. */
export default function CashRegister({profile}:{profile:Profile}){
 const today=bogotaDay(new Date().toISOString())!;
 const role=profile.rol.toLowerCase(),seesAll=role==='admin'||role==='contabilidad',isAdmin=role==='admin';
 // Contabilidad has the same financial powers as administration; leaders and franchisees get them for their own site through Roles.
 const finanzas=seesAll,perms=usePermissions(profile.id),puedeCorregir=finanzas||can(perms,'caja.editar'),puedeReabrir=finanzas||can(perms,'caja.reabrir'),puedeCuentas=finanzas||can(perms,'caja.cuentas');
 const qs=typeof window==='undefined'?null:new URLSearchParams(window.location.search);
 const ver=qs?.get('ver')||'';
 // Links from «Novedades contables»: ?sede=…&fecha=…&vista=siigo open that store, day and tab directly.
 const qSede=qs?.get('sede')||'',qFecha=/^\d{4}-\d{2}-\d{2}$/.test(qs?.get('fecha')||'')&&String(qs?.get('fecha'))<=today?String(qs?.get('fecha')):'';
 const [sites,setSites]=useState<CashSiteSummary[]>([]),[sede,setSede]=useState(qSede&&(seesAll||qSede===profile.sede_id)?qSede:seesAll&&ver?ALL:seesAll?ALL:(profile.sede_id||'')),[fecha,setFecha]=useState(qFecha||today),[desde,setDesde]=useState(()=>ver==='sedes'?new Date(Date.parse(today+'T12:00:00Z')-30*86400000).toISOString().slice(0,10):qFecha||today);
 const [day,setDay]=useState<CashDay|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<PendingPayment[]>([]),[guia,setGuia]=useState(false);
 const irAbono=(p:PendingPayment)=>{setLoading(true);setNotice('');setSede(p.sede_id);setFecha(p.fecha);if(p.fecha<desde)setDesde(p.fecha);setGuia(true);setTimeout(()=>document.getElementById('guia-abonos')?.scrollIntoView({behavior:'smooth',block:'start'}),400);};
 const request=useRef(0),[view,setView]=useState<'caja'|'plata'|'depositos'|'cuentas'|'siigo'>(qs?.get('vista')==='siigo'?'siigo':'caja');

 const load=useCallback(async()=>{
  const id=++request.current;
  try{
   const summary=await supabase.rpc('caja_resumen',{p_desde:sede===ALL?desde:fecha,p_hasta:fecha});
   if(summary.error)throw summary.error;
   const rows=(summary.data||[]) as CashSiteSummary[];
   if(id!==request.current)return;
   setSites(rows);
   void supabase.rpc('caja_abonos_pendientes').then(({data})=>{if(id===request.current)setPending((data||[]) as PendingPayment[]);});
   const target=sede===ALL?null:(sede||rows[0]?.sede_id||'');
   if(sede!==ALL&&!sede&&target){setSede(target);return;}
   if(target){
    const {data,error}=await supabase.rpc('caja_dia',{p_sede:target,p_fecha:fecha});
    if(error)throw error;
    if(id===request.current)setDay(data as CashDay);
   }else setDay(null);
   if(id===request.current)setError('');
  }catch(e){if(id===request.current){setError(errorText(e,'No se pudo cargar la caja.'));setDay(null);}}
  finally{if(id===request.current)setLoading(false);}
 },[sede,fecha,desde]);
 useEffect(()=>{void load();},[load]);
 const refresh=()=>{setLoading(true);void load();};
 const done=(message:string)=>{setNotice(message);refresh();};

 const siteName=sites.find(s=>s.sede_id===sede)?.sede||'';
 const tabs=<div className={styles.tabs} role="tablist">{([['caja','Caja del día'],['plata','¿Dónde está la plata?'],['depositos','Depósitos (aparte)'],['siigo','Cuadre con Siigo'],...(seesAll||puedeCuentas?[['cuentas','Cuentas y caja menor']]:[])] as [typeof view,string][]).map(([k,label])=>
  <button key={k} role="tab" aria-selected={view===k} className={`${styles.tab} ${view===k?styles.tabActive:''}`} onClick={()=>setView(k)}>{label}</button>)}</div>;
 if(view==='plata')return <>{tabs}<WhereIsMoneyView today={today} sites={sites}/></>;
 if(view==='depositos')return <>{tabs}<DepositsView today={today}/></>;
 if(view==='siigo')return <>{tabs}<SiigoConciliacion sites={sites} sede={sede===ALL?'':sede} today={today}/></>;
 if(view==='cuentas')return <>{tabs}{seesAll&&<CashStartAdmin isAdmin={finanzas} today={today}/>}{seesAll&&<CashLimitsAdmin sites={sites}/>}<AccountsAdmin sites={sites} isAdmin={finanzas} canManage={puedeCuentas}/></>;
 return <>
  {tabs}
  {/* Sede and date always visible, outside «Pendientes» (it used to hide them and count as a pending item). */}
  <div className={styles.toolbar} style={{marginBottom:18}}>
   <label>Sede<select value={sede} onChange={e=>{setLoading(true);setNotice('');setSede(e.target.value);}}>{seesAll&&<option value={ALL}>Todas las sedes</option>}{sites.map(s=><option key={s.sede_id} value={s.sede_id}>{s.sede}</option>)}</select></label>
   {sede===ALL&&<label>Desde<input type="date" max={fecha} value={desde} onChange={e=>{if(e.target.value){setLoading(true);setDesde(e.target.value);}}}/></label>}
   <label>{sede===ALL?'Hasta':'Fecha'}<input type="date" max={today} value={fecha} onChange={e=>{if(e.target.value){setLoading(true);setNotice('');setFecha(e.target.value);if(e.target.value<desde)setDesde(e.target.value);}}}/></label>
   <button className={`${styles.button} ml-auto`} onClick={refresh} disabled={loading}><RefreshCw size={14} style={{display:'inline',verticalAlign:'-2px'}}/> {loading?'Actualizando…':'Actualizar'}</button>
   <DescargarReporte conSoportes={sede!==ALL} disabled={loading} reporte={()=>reporteCaja(sede,siteName,fecha,desde,day&&day.sede_id===sede&&day.fecha===fecha?day:null,sites)}/>
  </div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {notice&&<p role="status" className={styles.notice}>{notice}</p>}
  {/* Hidden when empty; the store leader sees her store's requests while she has temporary accounting powers (private.lider_contable). */}
  <Pendientes abrir={!!ver||guia}>
  <AnulacionesPago/>
  {!(guia&&sede!==ALL&&day&&day.sede_id===sede&&day.fecha===fecha)&&<PendingPayments abierto={ver==='abonos'} rows={sede===ALL?pending:pending.filter(p=>p.sede_id===sede)} onOpen={irAbono}/>}
  <DepositsNotInCash sedeId={sede===ALL?null:sede||null} finanzas={finanzas} version={day?`${day.fecha}:${day.movimientos.length}:${day.cierre?1:0}`:''} onDone={done}
   onIr={(s,f)=>{setLoading(true);setNotice('');setSede(s);setFecha(f);if(f<desde)setDesde(f);}}/>
  <NovedadesContables sedeId={sede===ALL?null:sede||null}/>
  {sede!==ALL&&day&&<CajaPendientes sedeId={day.sede_id} version={`${day.fecha}:${day.movimientos.length}:${day.cierre?1:0}`} onIr={f=>{setLoading(true);setNotice('');setFecha(f);}}/>}
  </Pendientes>
  {sede!==ALL&&day&&<SiigoAlDia sedeId={day.sede_id} fecha={day.fecha}/>}
  {guia&&sede!==ALL&&day&&day.sede_id===sede&&day.fecha===fecha&&<GuiaAbonos day={day} pending={pending} onNext={irAbono} onClose={()=>setGuia(false)}/>}
  {sede===ALL?<AllSites rows={sites} loading={loading} onPick={id=>{setLoading(true);setSede(id);}}/>:day?<SiteDay key={`${day.sede_id}:${day.fecha}`} day={day} siteName={siteName} isAdmin={isAdmin} finanzas={finanzas} canFix={puedeCorregir} canReopen={puedeReabrir} onDone={done} onError={setError}/>:!error&&<p className={styles.empty}>{loading?'Cargando caja…':'No tienes una sede asignada para manejar caja.'}</p>}
 </>;
}

/** All the day's warnings in one box («⚠️ Pendientes (N)»), so the cash register itself is near the top. Each warning keeps its own button to fix it.
 *  Opens by itself when the page was opened from a link (?ver=… or #novedades-contables) or during the guided flow. Hidden when nothing is pending. */
function Pendientes({abrir,children}:{abrir:boolean;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null),[n,setN]=useState(0);
 const [abierto,setAbierto]=useState(()=>abrir||(typeof window!=='undefined'&&window.location.hash==='#novedades-contables'));
 useEffect(()=>{const el=ref.current;if(!el)return;const contar=()=>setN(el.childElementCount);const o=new MutationObserver(contar);o.observe(el,{childList:true});const t=setTimeout(contar,0);return()=>{o.disconnect();clearTimeout(t);};},[]);
 return <>{n===0&&<p role="status" className={styles.notice}>✅ Sin pendientes en la caja.</p>}<details open={abierto||abrir} onToggle={e=>setAbierto((e.target as HTMLDetailsElement).open)} className={styles.card} style={{borderColor:'#f59e0b',background:'#fffbeb',display:n?undefined:'none'}}>
  <summary style={{cursor:'pointer',fontWeight:900}}>⚠️ Pendientes ({n}) <span className={styles.help}>· toca para {abierto||abrir?'cerrar':'ver y arreglar'}</span></summary>
  <div ref={ref} style={{display:'grid',gap:12,marginTop:12}}>{children}</div>
 </details></>;
}

function AllSites({rows,loading,onPick}:{rows:CashSiteSummary[];loading:boolean;onPick:(id:string)=>void}){
 const t=siteTotals(rows);
 return <>
  <div className={styles.stats}>
   <div><span>Ingresos (todos los medios)</span><strong className={styles.in}>{money(t.ingresos)}</strong></div>
   <div><span>Egresos (todos los medios)</span><strong className={styles.out}>{money(t.egresos)}</strong></div>
   <div><span>Neto del periodo</span><strong>{money(t.ingresos-t.egresos)}</strong></div>
   <div><span>Diferencias en cierres</span><strong className={t.diferencia<0?styles.out:t.diferencia>0?styles.in:''}>{money(t.diferencia)}</strong></div>
   <div><span>Días sin cerrar</span><strong className={t.pendientes?styles.out:''}>{t.pendientes}</strong></div>
  </div>
  <section className={styles.card}><h2>Todas las sedes</h2><p>Pulsa una sede para ver sus movimientos y su cierre.</p>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Sede</th><th>Ingresos</th><th>Egresos</th><th>Neto</th><th>Efectivo entró / salió</th><th>Efectivo en caja (último cierre)</th><th>Días cerrados</th><th>Sin cerrar</th><th>Diferencias</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.sede_id} className={styles.clickable} onClick={()=>onPick(r.sede_id)}>
     <td><strong>{r.sede}</strong></td><td className={styles.in}>{money(r.ingresos)}</td><td className={styles.out}>{money(r.egresos)}</td><td>{money(r.ingresos-r.egresos)}</td>
     <td>{money(r.ingresos_efectivo)} / {money(r.egresos_efectivo)}</td><td>{money(r.saldo_actual)}</td><td>{r.dias_cerrados}</td>
     <td>{r.dias_con_movimientos_sin_cierre?<span className={`${styles.badge} ${styles.badgeWarn}`}>{r.dias_con_movimientos_sin_cierre}</span>:'0'}</td>
     <td className={Number(r.diferencia)<0?styles.out:''}>{money(r.diferencia)}</td></tr>)}</tbody></table></div>
   {!rows.length&&<p className={styles.empty}>{loading?'Cargando…':'No hay sedes disponibles para tu usuario.'}</p>}
  </section>
 </>;
}

/** Assigns in one go the account to every movement of the day paid by transfer, card or other that has none. */
function AssignAccountBulk({day,canEdit,canFix,onDone,onError}:{day:CashDay;canEdit:boolean;canFix:boolean;onDone:(m:string)=>void;onError:(m:string)=>void}){
 const sinCuenta=(day.movimientos||[]).filter(m=>!m.anulado_at&&!m.cuenta_id&&m.medio!=='Efectivo');
 const medios=Array.from(new Set(sinCuenta.map(m=>m.medio)));
 const [abierto,setAbierto]=useState(false),[medio,setMedio]=useState(medios[0]||''),[cuenta,setCuenta]=useState(''),[motivo,setMotivo]=useState(''),[saving,setSaving]=useState(false);
 if(!sinCuenta.length||!canFix)return null;
 if(!canEdit)return <p className={styles.help}>{sinCuenta.length} movimiento{sinCuenta.length===1?'':'s'} sin cuenta: reabre la caja de este día para asignarles la cuenta de una vez.</p>;
 const opciones=accountsFor(medio,day.cuentas,day.sede_id),cuantos=sinCuenta.filter(m=>m.medio===medio).length;
 const guardar=async()=>{
  if(!cuenta)return onError('Elige la cuenta.');
  if(motivo.trim().length<5)return onError('Escribe el motivo (mínimo 5 caracteres).');
  setSaving(true);
  const {data,error}=await supabase.rpc('caja_asignar_cuenta_dia',{p_sede:day.sede_id,p_fecha:day.fecha,p_medio:medio,p_cuenta:cuenta,p_motivo:motivo.trim()});
  setSaving(false);
  if(error)return onError(error.message);
  setAbierto(false);setCuenta('');setMotivo('');
  onDone(`Cuenta asignada a ${data} movimiento${data===1?'':'s'} de ${medio.toLowerCase()}. Cada cambio queda en el historial.`);
 };
 if(!abierto)return <div style={{marginTop:10}}><button className={`${styles.button} ${styles.primary}`} onClick={()=>{setMedio(medios[0]||'');setAbierto(true);}}>Asignar cuenta a todos los movimientos sin cuenta ({sinCuenta.length})</button></div>;
 return <div className={styles.form} style={{marginTop:10,border:'1px solid #e5e7eb',borderRadius:12,padding:12,display:'grid',gap:10}}>
  <div className={styles.row}>
   <label>Medio<select value={medio} onChange={e=>{setMedio(e.target.value);setCuenta('');}}>{medios.map(m=><option key={m}>{m}</option>)}</select></label>
   <label>Cuenta donde está el dinero{opciones.length?<AccountSelect medio={medio} cuentas={day.cuentas} sedeId={day.sede_id} value={cuenta} onChange={setCuenta}/>:<span className={styles.help}>Esta sede no tiene cuentas para {medio.toLowerCase()}. Regístrala en «Cuentas y caja menor».</span>}</label>
  </div>
  <label>Motivo (obligatorio)<input maxLength={500} value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ej.: los pagos con tarjeta salieron de la cuenta Bancolombia"/></label>
  <p className={styles.help}>Se asignará a {cuantos} movimiento{cuantos===1?'':'s'} de {medio.toLowerCase()} sin cuenta de este día.</p>
  <div style={{display:'flex',gap:8}}><button className={`${styles.button} ${styles.primary}`} disabled={saving||!opciones.length} onClick={()=>void guardar()}>{saving?'Asignando…':'Asignar cuenta'}</button><button className={styles.button} disabled={saving} onClick={()=>setAbierto(false)}>Cancelar</button></div>
 </div>;
}

function SiteDay({day,siteName,isAdmin,finanzas,canFix,canReopen,onDone,onError}:{day:CashDay;siteName:string;isAdmin:boolean;finanzas:boolean;canFix:boolean;canReopen:boolean;onDone:(m:string)=>void;onError:(m:string)=>void}){
 const aprueba=useAprobadorSedes();
 const open=!day.cierre,canWork=open&&day.puede_operar;
 // Cash deposits received minus cash returned are in the drawer, though they are not income of the day.
 const dep=Number(day.totales.depositos_efectivo||0),ie=Number(day.totales.ingresos_efectivo||0),ee=Number(day.totales.egresos_efectivo||0),esperado=expectedCash(day.saldo_inicial,ie+dep,ee);
 const active=day.movimientos.filter(m=>!m.anulado_at);
 const missing=day.pagos_sin_soporte||[];
 const [editing,setEditing]=useState<CashMovement|null>(null),canEdit=open&&canFix;
 // Siigo: each cash outflow can be registered as «Compra o gasto» or «Documento soporte» (components/SiigoCompra).
 const [siigoOn,setSiigoOn]=useState(false),[compras,setCompras]=useState<Record<string,{id:string;estado:string;numero:string|null;error:string|null;retenido?:boolean;datos?:Record<string,unknown>}>>({}),[compra,setCompra]=useState<CashMovement|null>(null),[recarga,setRecarga]=useState(0);
 const egresos=day.movimientos.filter(m=>m.tipo==='egreso'&&!m.anulado_at).map(m=>m.id).join(',');
 useEffect(()=>{let live=true;void supabase.rpc('siigo_sede_activa',{p_sede:day.sede_id}).then(({data})=>{if(live)setSiigoOn(!!(data as {activa?:boolean}|null)?.activa);});
  if(egresos)void supabase.rpc('siigo_compras_estado',{p_ids:egresos.split(',')}).then(({data})=>{if(live)setCompras((data||{}) as typeof compras);});
  return()=>{live=false;};},[day.sede_id,egresos,recarga]);
 const siigoAccion=async(fn:'siigo_compra_retener'|'siigo_compra_quitar',args:Record<string,unknown>,msg:string)=>{const {error:e}=await supabase.rpc(fn,args);if(e)onError(e.message);else{setRecarga(x=>x+1);onDone(msg);}};
 const porCuenta=day.totales.por_cuenta||[];
 const openReceipt=async(path:string)=>{const {data,error}=await supabase.storage.from('comprobantes_caja').createSignedUrl(path,300);if(error||!data)onError('No se pudo abrir el comprobante.');else window.open(data.signedUrl,'_blank','noopener,noreferrer');};
 // Undo an annulment (owner's order 29/12/2026): same permission as editing a movement, open day, reason required.
 const unannul=async(m:CashMovement)=>{const motivo=window.prompt(`¿Por qué se revierte la anulación de "${m.categoria} ${money(m.valor)}"? (mínimo 5 caracteres)`);if(motivo===null)return;const {error}=await supabase.rpc('revertir_anulacion_caja',{p_id:m.id,p_motivo:motivo});if(error)onError(error.message);else onDone('Anulación revertida: el movimiento vuelve a contar en la caja.');};
 const annul=async(m:CashMovement)=>{const motivo=window.prompt(`Motivo para anular "${m.categoria} ${money(m.valor)}" (mínimo 5 caracteres)`);if(motivo===null)return;const {error}=await supabase.rpc('anular_movimiento_caja',{p_id:m.id,p_motivo:motivo});if(error)onError(error.message);else onDone('Movimiento anulado. Queda visible tachado con su motivo.');};
 return <>
  {day.inicio&&day.fecha<day.inicio&&<div className={`${styles.banner} ${styles.closed}`}>La caja de {siteName} empieza el {day.inicio}: este día es anterior y no cuenta.</div>}
  {/* Day status first: open or closed, the expected cash in big, and the two main actions at hand. */}
  <div className={`${styles.banner} ${open?styles.open:styles.closed}`} style={{display:'grid',gap:6}}>
   <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:8}}>{open?<Unlock size={16}/>:<Lock size={16}/>}<strong>{open?'Caja abierta':'Caja cerrada'}</strong><span>· {siteName} · {day.fecha}{open&&!day.puede_operar&&' · Solo consulta'}</span></div>
   <div><span style={{fontSize:12,fontWeight:700}}>Efectivo esperado en caja</span><strong style={{display:'block',fontSize:28,fontWeight:900}}>{money(open?esperado:day.cierre!.esperado)}</strong></div>
   {!open&&<div style={{display:'grid',gap:2,fontSize:13}}><span>Contado: <b>{money(day.cierre!.contado)}</b> · Diferencia: <span className={styles.diff}>{money(day.cierre!.diferencia)}</span></span>
    <span>Cerró {day.cierre!.cerrado_por_nombre} a las {time(day.cierre!.cerrado_at)}</span>{day.cierre!.observaciones&&<span>{day.cierre!.observaciones}</span>}</div>}
   {canWork&&<div className={styles.actions}><button type="button" className={styles.button} onClick={()=>document.getElementById('paso-movimiento')?.scrollIntoView({behavior:'smooth',block:'start'})}>+ Movimiento</button>
    <button type="button" className={`${styles.button} ${styles.primary}`} onClick={()=>document.getElementById('paso-cerrar')?.scrollIntoView({behavior:'smooth',block:'start'})}>Cerrar caja</button></div>}
  </div>
  {!open&&Number(day.cierre!.diferencia)!==0&&<CuadreAyuda sede={day.sede_id} fecha={day.fecha} diferencia={Number(day.cierre!.diferencia)}/>}
  {/* Por revisar: a previous day was corrected after this closing, so this day now starts with a different cash balance. */}
  {!open&&Number(day.cierre!.saldo_inicial)!==Number(day.saldo_inicial)&&<p role="alert" className={styles.error}>Cierre por revisar: este día se cerró arrancando con {money(day.cierre!.saldo_inicial)} en efectivo, pero después se corrigió un día anterior y ahora arranca con {money(day.saldo_inicial)} (diferencia {money(Number(day.saldo_inicial)-Number(day.cierre!.saldo_inicial))}). Si el efectivo contado de este día sigue igual, reábrelo y vuelve a cerrarlo para que la diferencia quede registrada como novedad.</p>}
  <div className={styles.stats}>
   <div><span>Saldo inicial en efectivo</span><strong>{money(day.saldo_inicial)}</strong></div>
   <div><span>Ingresos en efectivo</span><strong className={styles.in}>{money(ie)}</strong></div>
   <div><span>Egresos en efectivo</span><strong className={styles.out}>{money(ee)}</strong></div>
   {Number(day.totales.base||0)>0&&<div><span>Base agregada hoy</span><strong>{money(Number(day.totales.base))}</strong><span>Cuenta en el efectivo esperado, no como venta</span></div>}
   {day.soportes&&day.soportes.pagos>0&&<div><span>Soportes de pagos</span><strong className={missing.length?styles.out:styles.in}>{day.soportes.con_soporte} de {day.soportes.pagos}</strong>{missing.length>0&&<span>{missing.length} pendiente{missing.length===1?'':'s'}</span>}</div>}
  </div>
  <details className={styles.card} style={{padding:'12px 16px'}}><summary style={{cursor:'pointer',fontWeight:800,fontSize:14}}>Todos los medios (efectivo, bancos y otros) · ingresos <span className={styles.in}>{money(day.totales.ingresos)}</span> · egresos <span className={styles.out}>{money(day.totales.egresos)}</span></summary>
   <p className={styles.help} style={{marginTop:8}}>Por medio: {Object.entries(day.totales.por_medio||{}).map(([m,v])=>`${m} +${money(Number(v.ingresos||0))} / −${money(Number(v.egresos||0))}`).join(' · ')||'—'}</p></details>
  {porCuenta.length>0&&<section className={styles.card}><h2>¿Dónde quedó el dinero de este día?</h2>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Cuenta</th><th>Entró</th><th>Salió</th><th>Neto</th></tr></thead>
    <tbody>{porCuenta.map(c=><tr key={c.cuenta_id||'sin'}><td><strong>{c.tipo==='efectivo'?'💵':c.tipo?'🏦':'❔'} {c.cuenta}</strong>{!c.cuenta_id&&<small>{canFix?'Usa “Editar” para indicar a qué cuenta llegó.':'Pide a un administrador que indique la cuenta.'}</small>}</td>
     <td className={styles.in}>{money(c.ingresos)}</td><td className={styles.out}>{money(c.egresos)}</td><td><strong>{money(Number(c.ingresos)-Number(c.egresos))}</strong></td></tr>)}</tbody></table></div>
   <AssignAccountBulk day={day} canEdit={canEdit} canFix={canFix} onDone={onDone} onError={onError}/>
  </section>}
  {missing.length>0&&<MissingSupports day={day} missing={missing} canAttach={open&&(day.puede_operar||isAdmin)} onDone={onDone} onError={onError}/>}
  <section className={styles.card}><h2>Movimientos del día</h2><p>{active.length} movimiento{active.length===1?'':'s'} · Por medio: {Object.entries(day.totales.por_medio||{}).map(([m,v])=>`${m} +${money(Number(v.ingresos||0))} / −${money(Number(v.egresos||0))}`).join(' · ')||'sin movimientos'}</p>
   <div className={styles.tableScroll}><table className={`${styles.table} ${styles.cardsMobile}`}><thead><tr><th>Hora</th><th>Tipo</th><th>Categoría / detalle</th><th>Medio</th><th>Cuenta</th><th>Valor</th><th>Registró</th><th>Comprobante / soporte</th>{(canWork||canEdit)&&<th></th>}</tr></thead>
    <tbody>{day.movimientos.map(m=><tr key={m.id} className={m.anulado_at?styles.annulled:''}>
     <td data-label="Hora">{time(m.created_at)}</td>
     <td data-label="Tipo"><span className={`${styles.badge} ${m.tipo==='ingreso'?styles.badgeIn:styles.badgeOut}`}>{m.tipo==='ingreso'?'Ingreso':'Egreso'}</span></td>
     <td data-label="Detalle"><strong>{m.categoria}</strong>{m.numero_contrato&&<small>{m.numero_contrato} · {m.cliente}</small>}{m.descripcion&&<small>{m.descripcion}</small>}{m.anulado_at&&<small>Anulado por {m.anulado_por}: {m.motivo_anulacion}</small>}{(m.ediciones||[]).map((e,i)=><small key={i} title={editSummary(e,money).join('\n')}>✎ Editado por {e.usuario} el {new Date(e.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'short',timeStyle:'short'})}: {editSummary(e,money).join(' · ')} — {e.motivo}</small>)}{compras[m.id]&&(()=>{const c=compras[m.id];return <small style={{display:'block'}}>
      <span className={`${styles.badge} ${c.estado==='error'?styles.badgeWarn:''}`}>{c.estado==='enviado'?`Siigo: enviado ${c.numero||''} ✓`:c.estado==='error'?'Siigo: error':c.retenido?'Siigo: retenido por contabilidad':'Siigo: en cola'}</span>
      {c.estado!=='enviado'&&c.error&&<span style={{display:'block'}}>{c.error}</span>}
      {c.estado!=='enviado'&&<span style={{display:'flex',gap:6,marginTop:4}}><button className={styles.button} onClick={()=>setCompra(m)}>Corregir</button>
       {finanzas&&<button className={styles.button} onClick={()=>void siigoAccion('siigo_compra_retener',{p_doc:c.id,p_retener:!c.retenido},c.retenido?'Liberado: se envía a Siigo.':'Retenido: no se envía hasta que lo liberes.')}>{c.retenido?'Liberar':'Retener'}</button>}
       <button className={`${styles.button} ${styles.danger}`} onClick={()=>{if(confirm('¿Quitar este gasto de la cola de Siigo?'))void siigoAccion('siigo_compra_quitar',{p_doc:c.id},'Quitado de la cola de Siigo.');}}>Quitar</button></span>}
     </small>;})()}</td>
     <td data-label="Medio">{m.medio}</td><td data-label="Cuenta">{m.cuenta||<span className={`${styles.badge} ${styles.badgeWarn}`}>Sin cuenta</span>}</td><td data-label="Valor" className={m.tipo==='ingreso'?styles.in:styles.out}>{m.tipo==='ingreso'?'+':'−'}{money(m.valor)}</td><td data-label="Registró">{m.usuario}</td>
     <td data-label="Soporte">{m.origen==='pago'?<SupportCell soportes={m.soportes} historico={m.soporte_historico} onError={onError}/>:m.comprobante_path?<button className={styles.button} onClick={()=>void openReceipt(m.comprobante_path!)}><Paperclip size={12} style={{display:'inline'}}/> Ver</button>:'—'}</td>
     {(canWork||canEdit)&&<td data-label="">{m.anulado_at&&canEdit&&<button className={styles.button} onClick={()=>void unannul(m)}>Revertir anulación</button>}{!m.anulado_at&&<div style={{display:'flex',flexWrap:'wrap',gap:6}}>{canEdit&&<button className={styles.button} onClick={()=>setEditing(m)}>Editar</button>}{siigoOn&&m.tipo==='egreso'&&(compras[m.id]?null:<button className={styles.button} onClick={()=>setCompra(m)}>Siigo</button>)}{canWork&&<button className={`${styles.button} ${styles.danger}`} onClick={()=>void annul(m)}>Anular</button>}</div>}</td>}
    </tr>)}</tbody></table></div>
   {!day.movimientos.length&&<p className={styles.empty}>No hay movimientos registrados este día.</p>}
   {compra&&<SiigoCompra existente={(compras[compra.id]?.datos||null) as never} movimiento={{id:compra.id,sede_id:day.sede_id,valor:Number(compra.valor),descripcion:compra.descripcion,categoria:compra.categoria}} onClose={()=>setCompra(null)} onDone={m=>{setRecarga(x=>x+1);onDone(m);}}/>}
  </section>
  {canWork&&day.sugerencias.length>0&&<Suggestions day={day} onDone={onDone} onError={onError}/>}
  {canWork&&<div className={styles.grid2}><NewMovement day={day} onDone={onDone}/><CloseForm day={day} esperado={esperado} pendingSupports={missing.length} onDone={onDone}/></div>}
  {!open&&canReopen&&<Reopen day={day} onDone={onDone}/>}
  {!open&&canReopen&&<p className={styles.help}>Para editar un movimiento de un día cerrado, primero reabre la caja de ese día.</p>}
  {editing&&<EditMovement soloCuenta={!finanzas&&!aprueba.includes(day.sede_id)} day={day} movement={editing} onClose={()=>setEditing(null)} onDone={m=>{setEditing(null);onDone(m);}}/>}
 </>;
}

function MissingSupports({day,missing,canAttach,onDone,onError}:{day:CashDay;missing:CashMissingSupport[];canAttach:boolean;onDone:(m:string)=>void;onError:(m:string)=>void}){
 return <section className={styles.card}>
  <div className={`${styles.banner} ${styles.open}`} style={{marginBottom:12}}><strong>{missing.length} ingreso{missing.length===1?'':'s'} sin soporte.</strong> Adjunta el soporte para poder confirmar el cierre.</div>
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Recibo</th><th>Contrato</th><th>Medio</th><th>Valor</th><th>Soporte</th></tr></thead>
   <tbody>{missing.map(p=><tr key={p.pago_id}><td>{p.recibo||'—'}</td><td>{p.numero_contrato}<small>{p.cliente}</small></td><td>{p.medio}</td><td className={styles.in}>{money(p.valor)}</td>
    <td>{canAttach?<AttachSupport sedeId={day.sede_id} pagoId={p.pago_id} onDone={onDone} onError={onError}/>:<span className={`${styles.badge} ${styles.badgeWarn}`}>Sin soporte</span>}</td></tr>)}</tbody></table></div>
 </section>;
}

function Suggestions({day,onDone,onError}:{day:CashDay;onDone:(m:string)=>void;onError:(m:string)=>void}){
 const [methods,setMethods]=useState<Record<string,string>>({}),[accounts,setAccounts]=useState<Record<string,string>>({}),[busy,setBusy]=useState('');
 const add=async(s:CashSuggestion)=>{
  const medio=s.medio||methods[s.origen_id];if(!medio){onError('Elige el medio de pago de ese movimiento.');return;}
  const cuenta=medio==='Efectivo'?null:(accounts[s.origen_id]||null);
  if(!cuenta&&needsAccount(medio,accountsFor(medio,day.cuentas,day.sede_id))){onError(`Elige a qué cuenta llegó el dinero de ${s.numero_contrato}.`);return;}
  setBusy(s.origen_id);
  const {error}=await supabase.rpc('registrar_movimiento_caja',{p_datos:{sede_id:day.sede_id,fecha:day.fecha,tipo:s.tipo,categoria:s.categoria,medio,valor:s.valor,origen:s.origen,origen_id:s.origen_id,contrato_id:s.contrato_id,cuenta_id:cuenta,descripcion:`${s.numero_contrato} · ${s.cliente}`}});
  setBusy('');if(error)onError(error.message);else onDone('Movimiento del ERP agregado a la caja.');
 };
 return <section id="paso-sugerencias" className={styles.card} style={{scrollMarginTop:80}}><h2>Registrados hoy en el ERP</h2><p>Pagos de contratos de esta sede que aún no están en la caja. Agrégalos sin volver a digitarlos; cada uno entra una sola vez. Los depósitos en garantía no entran a la caja: se llevan aparte en la pestaña Depósitos.</p>
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Hora</th><th>Movimiento</th><th>Contrato</th><th>Valor</th><th>Medio</th><th>Cuenta</th><th>Soporte</th><th></th></tr></thead>
   <tbody>{day.sugerencias.map(s=><tr key={s.origen+s.origen_id}><td>{s.origen==='pago'?'—':time(s.hora)}</td><td><span className={`${styles.badge} ${s.tipo==='ingreso'?styles.badgeIn:styles.badgeOut}`}>{s.categoria}</span></td><td>{s.numero_contrato}<small>{s.cliente}</small></td>
    <td className={s.tipo==='ingreso'?styles.in:styles.out}>{money(s.valor)}</td>
    <td>{s.medio||<select value={methods[s.origen_id]||''} onChange={e=>setMethods({...methods,[s.origen_id]:e.target.value})}><option value="">¿Medio?</option>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select>}</td>
    <td>{(s.medio||methods[s.origen_id])?<AccountSelect medio={s.medio||methods[s.origen_id]} cuentas={day.cuentas} sedeId={day.sede_id} value={accounts[s.origen_id]||''} onChange={id=>setAccounts({...accounts,[s.origen_id]:id})}/>:'—'}</td>
    <td>{s.origen==='pago'?<SupportCell soportes={s.soportes} historico={s.soporte_historico} onError={onError}/>:'—'}</td>
    <td><button className={styles.button} disabled={busy===s.origen_id} onClick={()=>void add(s)}>{busy===s.origen_id?'Agregando…':'Agregar a la caja'}</button></td></tr>)}</tbody></table></div>
 </section>;
}

function NewMovement({day,onDone}:{day:CashDay;onDone:(m:string)=>void}){
 const [tipo,setTipo]=useState<'ingreso'|'egreso'>('ingreso'),[categoria,setCategoria]=useState<string>(CASH_CATEGORIES.ingreso[0]),[medio,setMedio]=useState('Efectivo'),[valor,setValor]=useState(''),[descripcion,setDescripcion]=useState('');
 const [file,setFile]=useState<File|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState(''),[cuenta,setCuenta]=useState(''),[destino,setDestino]=useState('');
 const operation=useRef(crypto.randomUUID()),fileInput=useRef<HTMLInputElement>(null);
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError('');
  const amount=parseCashAmount(valor);if(!amount){setError('Escribe un valor válido.');return;}
  if(categoria===CASH_BASE&&medio!=='Efectivo'){setError('La base de caja es en efectivo.');return;}
  if(tipo==='egreso'&&!file){setError('Adjunta el comprobante del egreso.');return;}
  if(categoria==='Consignación a banco'&&!destino){setError('Elige la cuenta del banco donde se consignó.');return;}
  if(tipo==='egreso'&&descripcion.trim().length<3){setError('Describe el egreso.');return;}
  if(medio!=='Efectivo'&&!cuenta&&needsAccount(medio,accountsFor(medio,day.cuentas,day.sede_id))){setError('Elige la cuenta o banco donde llegó (o de donde salió) el dinero.');return;}
  setSaving(true);
  try{
   let path:string|null=null;
   if(file){
    if(file.size>10*1024*1024)throw Error('El comprobante supera 10 MB.');
    path=cashReceiptPath(day.sede_id,day.fecha,operation.current,file.type);
    const {error:ue}=await supabase.storage.from('comprobantes_caja').upload(path,file,{upsert:false});
    if(ue&&!/exists|duplicate/i.test(ue.message))throw Error('No se pudo subir el comprobante.');
   }
   const {data:movId,error:re}=await supabase.rpc('registrar_movimiento_caja',{p_datos:{sede_id:day.sede_id,fecha:day.fecha,tipo,categoria,medio,valor:amount,descripcion:descripcion.trim(),comprobante_path:path,cuenta_id:medio==='Efectivo'?null:(cuenta||null),cuenta_destino_id:categoria==='Consignación a banco'?destino:null}});
   if(re)throw Error(re.message);
   operation.current=crypto.randomUUID();setValor('');setDescripcion('');setFile(null);if(fileInput.current)fileInput.current.value='';
   const pf=tipo==='egreso'?await ofrecerPagoFijo({mov:movId as string}):'';
   onDone(`${tipo==='ingreso'?'Ingreso':'Egreso'} registrado.${pf?' '+pf:''}`);
  }catch(err){setError(errorText(err,'No se pudo registrar.'));}finally{setSaving(false);}
 };
 return <section id="paso-movimiento" className={styles.card} style={{scrollMarginTop:80}}><h2>Nuevo movimiento</h2><p>Ingresos y egresos de la sede. Los egresos requieren comprobante.</p>
  <button type="button" className={styles.button} style={{marginBottom:12}} onClick={()=>{setTipo('ingreso');setCategoria(CASH_BASE);setMedio('Efectivo');setCuenta('');}}>+ Agregar base de caja</button>
  {categoria===CASH_BASE&&<p className={styles.help}>Base de caja: efectivo que se pone en la caja para trabajar el día, aunque no se sepa de dónde salió. No necesita soporte y no cuenta como venta.</p>}
  <form className={styles.form} onSubmit={submit}><fieldset disabled={saving} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
   <div className={styles.row}><label>Tipo<select value={tipo} onChange={e=>{const t=e.target.value as 'ingreso'|'egreso';setTipo(t);setCategoria(CASH_CATEGORIES[t][0]);}}><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option></select></label>
    <label>Categoría<ConfigSelect lista={`caja_categorias_${tipo}`} placeholder={null} fijos={tipo==='ingreso'?[CASH_BASE]:[]} value={categoria} onChange={v=>{setCategoria(v);if(v===CASH_BASE){setMedio('Efectivo');setCuenta('');}}}/></label></div>
   <div className={styles.row}><label>Medio<select value={medio} disabled={categoria===CASH_BASE} onChange={e=>{setMedio(e.target.value);setCuenta('');}}>{CASH_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
    <label>{tipo==='ingreso'?'Cuenta donde llegó':'Cuenta de donde salió'}<AccountSelect medio={medio} cuentas={day.cuentas} sedeId={day.sede_id} value={cuenta} onChange={setCuenta}/></label></div>
   {categoria==='Consignación a banco'&&<label>Banco donde se consignó<AccountSelect medio="Transferencia" cuentas={day.cuentas} sedeId={day.sede_id} value={destino} onChange={setDestino}/></label>}
   <div className={styles.row}><label>Valor (COP)<MoneyInput inputMode="decimal" placeholder="150.000" value={valor} onChange={e=>setValor(e.target.value)}/></label></div>
   <label>Descripción{tipo==='egreso'?' (obligatoria)':''}<input maxLength={500} value={descripcion} onChange={e=>setDescripcion(e.target.value)} placeholder={tipo==='egreso'?'Ej.: taxi para entrega de vestido':'Opcional'}/></label>
   <label>Comprobante{tipo==='egreso'?' (obligatorio)':' (opcional)'}<input ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/><span className={styles.help}>PDF o imagen · Máximo 10 MB · Acceso privado</span></label>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <button className={`${styles.button} ${styles.primary}`} type="submit">{saving?'Registrando…':'Registrar movimiento'}</button>
  </fieldset></form>
 </section>;
}

/** «¿Por qué no cuadra?» (owner's order, 23/12/2026): the ERP reads the day and says where the difference may come from and what to do (caja_diagnostico). */
function CuadreAyuda({sede,fecha,diferencia}:{sede:string;fecha:string;diferencia:number}){
 const [rows,setRows]=useState<{texto:string;paso:string}[]|null>(null),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 const ver=async()=>{setBusy(true);setErr('');const {data,error}=await supabase.rpc('caja_diagnostico',{p_sede:sede,p_fecha:fecha,p_diferencia:diferencia});setBusy(false);
  if(error)setErr(error.message);else setRows((data||[]) as {texto:string;paso:string}[]);};
 return <div className={styles.help}><button type="button" className={styles.button} onClick={()=>void ver()} disabled={busy}>{busy?'Revisando…':'¿Por qué no cuadra?'}</button>
  {err&&<p className={styles.error}>{err}</p>}
  {rows&&<ol style={{margin:'8px 0 0',paddingLeft:18,display:'grid',gap:6}}>{rows.map((r,i)=><li key={i}><strong>{r.texto}</strong><br/>{r.paso}</li>)}</ol>}</div>;
}

function CloseForm({day,esperado,pendingSupports,onDone}:{day:CashDay;esperado:number;pendingSupports:number;onDone:(m:string)=>void}){
 // Cash is counted bill by bill (mandatory): the counted total is their sum, so the report can be checked from far away.
 const [billetes,setBilletes]=useState<Record<string,string>>({}),[obs,setObs]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[foto,setFoto]=useState<File|null>(null),[tope,setTope]=useState<number|null>(null);
 // Cash cap of the store: what the drawer started with above it must be deposited in the bank before closing (private.caja_exceso_sin_consignar).
 useEffect(()=>{let live=true;void supabase.rpc('caja_topes').then(({data})=>{const t=(data as Record<string,{tope_efectivo:number|null}>|null)?.[day.sede_id]?.tope_efectivo;if(live)setTope(t==null?null:Number(t));});return()=>{live=false;};},[day.sede_id]);
 const consignado=day.movimientos.filter(m=>!m.anulado_at&&m.tipo==='egreso'&&m.categoria==='Consignación a banco').reduce((t,m)=>t+Number(m.valor),0);
 // Same rule as the server: from the closings of 2026-11-21 on (older days closed late do not block).
 const exceso=tope==null||day.fecha<='2026-11-21'?0:Math.max(0,Number(day.saldo_inicial)-tope-consignado);
 const faltan=[...DENOMINACIONES.map(String),'monedas'].filter(k=>(billetes[k]??'').trim()==='');
 const counted=faltan.length?null:DENOMINACIONES.reduce((t,d)=>t+d*(Number(billetes[String(d)])||0),0)+(Number(billetes.monedas)||0),diff=counted===null?null:cashDifference(counted,esperado);
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError('');
  if(pendingSupports>0){setError(`Hay ${pendingSupports} ingreso(s) del día sin soporte. Adjunta el soporte para poder confirmar el cierre.`);return;}
  if(counted===null){setError('Escribe cuántos billetes hay de cada valor y el valor de las monedas (pon 0 donde no haya).');return;}
  if(diff!==0&&obs.trim().length<5){setError('Hay diferencia: explica el motivo en observaciones.');return;}
  if(diff!==0&&!foto){setError('Hay diferencia: adjunta la foto de los billetes contados.');return;}
  if(exceso>0){setError(`El cajón empezó con ${money(exceso)} más del tope: registra la «Consignación a banco» con su comprobante y luego cierra.`);return;}
  if(!window.confirm(`¿Cerrar la caja del ${day.fecha} con ${money(counted)} contados? Después no se podrán registrar ni anular movimientos de ese día.`))return;
  setSaving(true);
  const conteo:Record<string,number>={};for(const k of [...DENOMINACIONES.map(String),'monedas'])conteo[k]=Number(billetes[k])||0;
  let fotoPath:string|null=null;
  if(foto){try{if(foto.size>10*1024*1024)throw Error('La foto supera 10 MB.');fotoPath=cashReceiptPath(day.sede_id,day.fecha,`conteo-${crypto.randomUUID()}`,foto.type);
   const {error:ue}=await supabase.storage.from('comprobantes_caja').upload(fotoPath,foto,{upsert:false});if(ue)throw Error('No se pudo subir la foto.');}catch(err){setSaving(false);setError(errorText(err,'No se pudo subir la foto.'));return;}}
  const {error:re}=await supabase.rpc('cerrar_caja_billetes',{p_sede:day.sede_id,p_fecha:day.fecha,p_billetes:conteo,p_observaciones:obs.trim(),p_foto:fotoPath});
  setSaving(false);if(re)setError(re.message);else onDone('Caja cerrada. El efectivo contado es el saldo inicial del siguiente día.');
 };
 return <section id="paso-cerrar" className={styles.card} style={{scrollMarginTop:80}}><h2>Cerrar caja</h2><p>Cuenta el efectivo físico y compáralo con lo esperado.</p>
  <form className={styles.form} onSubmit={submit}><fieldset disabled={saving} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
   <p className={styles.help}>Esperado = saldo inicial {money(day.saldo_inicial)} + ingresos en efectivo (incluida la base) − egresos en efectivo = <strong>{money(esperado)}</strong>. Incluye los depósitos en garantía recibidos o devueltos en efectivo (no son venta).</p>
   <div><strong>Conteo por billetes (obligatorio)</strong><p className={styles.help}>Cuenta los billetes del cajón y escribe cuántos hay de cada valor. Pon 0 donde no haya.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))',gap:8}}>
     {DENOMINACIONES.map(d=><label key={d}>Billetes de {money(d)}<input inputMode="numeric" placeholder="0" value={billetes[String(d)]??''} onChange={e=>setBilletes(b=>({...b,[String(d)]:e.target.value.replace(/\D/g,'')}))}/></label>)}
     <label>Monedas (valor total)<input inputMode="numeric" placeholder="0" value={billetes.monedas??''} onChange={e=>setBilletes(b=>({...b,monedas:e.target.value.replace(/\D/g,'')}))}/></label>
    </div>
    <p className={styles.help}>Efectivo contado: <strong>{counted===null?'— completa todas las casillas':money(counted)}</strong></p></div>
   {diff!==null&&<p className={styles.help}>Diferencia: <span className={`${styles.diff} ${diff<0?styles.out:diff>0?styles.in:''}`}>{money(diff)}</span>{diff===0?' · Cuadra':diff<0?' · Falta dinero':' · Sobra dinero'}</p>}
   {diff!==null&&diff!==0&&<CuadreAyuda key={diff} sede={day.sede_id} fecha={day.fecha} diferencia={diff}/>}
   <label>Observaciones{diff!==null&&diff!==0?' (obligatorias)':''}<textarea maxLength={1000} value={obs} onChange={e=>setObs(e.target.value)}/></label>
   <label>Foto de los billetes contados{diff!==null&&diff!==0?' (obligatoria: hay diferencia)':' (opcional)'}<input type="file" accept="image/*,application/pdf" capture="environment" onChange={e=>setFoto(e.target.files?.[0]||null)}/></label>
   {exceso>0&&<p className={styles.error}>El cajón empezó con {money(Number(day.saldo_inicial))}, más del tope de {money(tope||0)}. Antes de cerrar, consigna al banco al menos {money(exceso)} y regístralo como egreso «Consignación a banco» con su comprobante.</p>}
   {pendingSupports>0&&<p className={styles.error}>{pendingSupports} ingreso{pendingSupports===1?'':'s'} sin soporte. Adjunta el soporte para poder confirmar el cierre.</p>}
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <button className={`${styles.button} ${styles.primary}`} type="submit" disabled={pendingSupports>0}>{saving?'Cerrando…':'Cerrar caja del día'}</button>
  </fieldset></form>
 </section>;
}

function Reopen({day,onDone}:{day:CashDay;onDone:(m:string)=>void}){
 const [error,setError]=useState('');
 const reopen=async()=>{const motivo=window.prompt('Motivo para reabrir esta caja (mínimo 5 caracteres)');if(motivo===null)return;const {error:re}=await supabase.rpc('reabrir_caja',{p_sede:day.sede_id,p_fecha:day.fecha,p_motivo:motivo});if(re)setError(re.message);else onDone('Caja reabierta. El cierre anterior queda guardado con el motivo.');};
 return <section id="paso-reabrir" className={styles.card} style={{scrollMarginTop:80}}><h2>Reabrir caja</h2><p>Solo administradores. El cierre anterior queda en el historial con el motivo.</p>
  {error&&<p role="alert" className={styles.error}>{error}</p>}<button className={`${styles.button} ${styles.danger}`} onClick={()=>void reopen()}>Reabrir caja de este día</button></section>;
}

'use client';
import {useEffect,useMemo,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {money} from '@/lib/deposits';
import DescargarReporte from '@/components/DescargarReporte';
import {nombreArchivo,type Reporte} from '@/lib/reporte-descarga';
import styles from '@/app/dashboard/caja/caja.module.css';

type Caso={grupo:'contrato'|'deposito'|'sin_contrato';clave:string;contrato_id:string|null;contrato:string|null;factura:string|null;cliente:string|null;documento:string|null;
 erp:number|null;siigo:number|null;dif:number|null;motivo:string;accion:string};
const GRUPOS:Record<Caso['grupo'],string>={contrato:'Saldo del contrato',deposito:'Depósito (anticipo)',sin_contrato:'Documento de Siigo sin contrato'};
const v=(n:number|null)=>n==null?'—':money(Number(n));

/** Cuadre con Siigo › «Saldos con Siigo» (owner's order, 22/12/2026): each case where the ERP balance and Siigo's differ, by contract,
 * deposit or Siigo document without a contract, with the reason and what to do. Reads the daily copy of Siigo (siigo_cruce_saldos);
 * «Marcar revisado» hides the case until its amounts change (novedad_marcar_revisada). Only administración and contabilidad. */
export default function SiigoSaldos({sede,sedeNombre}:{sede:string;sedeNombre:string}){
 const [casos,setCasos]=useState<Caso[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(false),[grupo,setGrupo]=useState<''|Caso['grupo']>(''),[q,setQ]=useState(''),[tick,setTick]=useState(0);
 useEffect(()=>{if(!sede)return;let live=true;
  void (async()=>{setLoading(true);const {data,error:e}=await supabase.rpc('siigo_cruce_saldos',{p_sede:sede});
   if(!live)return;setLoading(false);if(e){setError(e.message);setCasos([]);}else{setError('');setCasos((data||[]) as Caso[]);}})();
  return ()=>{live=false;};},[sede,tick]);
 const ver=useMemo(()=>{const t=q.trim().toLowerCase();return casos.filter(c=>(!grupo||c.grupo===grupo)&&(!t||[c.contrato,c.factura,c.cliente,c.documento,c.motivo].some(x=>String(x||'').toLowerCase().includes(t))));},[casos,grupo,q]);
 const resumen=useMemo(()=>(Object.keys(GRUPOS) as Caso['grupo'][]).map(g=>{const xs=casos.filter(c=>c.grupo===g);return {g,n:xs.length,dif:xs.reduce((a,c)=>a+Math.abs(Number(c.dif)||0),0)};}),[casos]);
 const revisar=async(c:Caso)=>{const nota=window.prompt('¿Qué se revisó o corrigió? (mínimo 5 letras)');if(!nota)return;
  const {error:e}=await supabase.rpc('novedad_marcar_revisada',{p_clave:c.clave,p_nota:nota});if(e)window.alert(e.message);else setTick(x=>x+1);};
 // «Registrar abono de Siigo»: a payment Siigo has and the ERP does not is registered with its date, value and number, without sending it again.
 const registrar=async(c:Caso)=>{if(!c.contrato_id)return;const {data,error:e}=await supabase.rpc('siigo_pagos_sin_abono',{p_contrato:c.contrato_id});if(e){window.alert(e.message);return;}
  const xs=(data||[]) as {numero:string;fecha:string;valor:number;forma:string;medio:string;posible_duplicado:boolean}[];
  if(!xs.length){window.alert('Siigo no tiene pagos de más en este contrato. Revisa el motivo del caso.');return;}
  for(const x of xs){if(!window.confirm(`¿Registrar en ${c.contrato} el pago ${x.numero} del ${x.fecha.split('-').reverse().join('/')} por ${money(Number(x.valor))} (${x.forma}, ${x.medio})?\nNo se vuelve a enviar a Siigo.${x.posible_duplicado?'\n\nOjo: el contrato ya tiene otro abono por ese valor. Confírmalo con el comprobante antes de seguir.':''}`))continue;
   const {error:re}=await supabase.rpc('siigo_registrar_abono_existente',{p_contrato:c.contrato_id,p_numero:x.numero});if(re){window.alert(re.message);return;}}
  setTick(x=>x+1);};
 const reporte:Reporte={titulo:'Cruce de saldos ERP – Siigo',sede:sedeNombre,nota:'Copia de Siigo del día. Diferencia = saldo ERP − saldo Siigo.',
  resumen:resumen.map(r=>[GRUPOS[r.g],`${r.n} casos · ${money(r.dif)}`]),archivo:nombreArchivo('cruce-siigo',sedeNombre),
  tablas:[{columnas:[{t:'Tipo'},{t:'Contrato'},{t:'Factura'},{t:'Clienta'},{t:'Documento'},{t:'Saldo ERP',tipo:'dinero'},{t:'Saldo Siigo',tipo:'dinero'},{t:'Diferencia',tipo:'dinero'},{t:'Motivo',ancho:3},{t:'Acción recomendada',ancho:3}],
   filas:ver.map(c=>[GRUPOS[c.grupo],c.contrato||'',c.factura||'',c.cliente||'',c.documento||'',c.erp==null?null:Number(c.erp),c.siigo==null?null:Number(c.siigo),c.dif==null?null:Number(c.dif),c.motivo,c.accion])}]};
 return <>
  <p className={styles.help}>Compara el saldo de cada contrato y de cada depósito en el ERP con la copia de Siigo de hoy, y lista los documentos de Siigo que no tienen contrato. Cada caso trae el motivo y qué hacer. Lo registrado hoy puede salir como diferencia hasta mañana.</p>
  <div className={styles.toolbar} style={{marginBottom:12}}>
   <label>Tipo<select value={grupo} onChange={e=>setGrupo(e.target.value as typeof grupo)}><option value="">Todos</option>{(Object.keys(GRUPOS) as Caso['grupo'][]).map(g=><option key={g} value={g}>{GRUPOS[g]}</option>)}</select></label>
   <label>Buscar<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Contrato, factura, clienta o motivo"/></label>
   <DescargarReporte className="ml-auto" disabled={!ver.length} reporte={()=>reporte}/>
  </div>
  {error&&<p className={styles.error}>{error}</p>}
  {loading?<p className={styles.empty}>Cargando…</p>:<>
   <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Tipo</th><th>Casos</th><th>Diferencia sumada</th></tr></thead>
    <tbody>{resumen.map(r=><tr key={r.g}><td>{GRUPOS[r.g]}</td><td>{r.n?<span className={`${styles.badge} ${styles.badgeWarn}`}>{r.n}</span>:'✓'}</td><td>{money(r.dif)}</td></tr>)}</tbody></table></div>
   {ver.length===0?<p className={styles.empty}>{casos.length?'Ningún caso con este filtro.':'El ERP y Siigo cuadran en esta sede.'}</p>:
   <div className={styles.tableScroll} style={{marginTop:12}}><table className={styles.table}><thead><tr><th>Contrato / factura</th><th>Clienta</th><th>Saldo ERP</th><th>Saldo Siigo</th><th>Diferencia</th><th>Motivo y qué hacer</th><th></th></tr></thead>
    <tbody>{ver.map(c=><tr key={c.clave}>
     <td>{c.contrato_id?<a href={`/dashboard?contratoId=${c.contrato_id}`} style={{fontWeight:800}}>{c.contrato}</a>:<b>{c.contrato||'—'}</b>}<br/><small>{c.factura||''}</small><br/><small>{GRUPOS[c.grupo]}</small></td>
     <td>{c.cliente||'—'}<br/><small>{c.documento||''}</small></td>
     <td>{v(c.erp)}</td><td>{v(c.siigo)}</td><td className={styles.diff}>{v(c.dif)}</td>
     <td><b>{c.motivo}</b><br/><small>{c.accion}</small></td>
     <td>{c.grupo==='contrato'&&c.contrato_id&&Number(c.dif)>0&&<button type="button" className={styles.tab} onClick={()=>void registrar(c)}>Registrar abono de Siigo</button>}<button type="button" className={styles.tab} onClick={()=>void revisar(c)}>Marcar revisado</button></td>
    </tr>)}</tbody></table></div>}
  </>}
 </>;
}

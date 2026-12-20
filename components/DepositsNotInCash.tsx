'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {money} from '@/lib/deposits';
import styles from '@/app/dashboard/caja/caja.module.css';

/** Cierres de caja: deposits and refunds registered in Depósitos that did not enter their day's cash (the day was closed).
 *  «Pasar a la caja» adds it to its day (open the day first if it is closed); administration and accounting can mark
 *  «No va en la caja» with a reason. Siigo is not touched. */
type Fila={id:string;sede_id:string;sede:string;fecha:string;tipo:'ingreso'|'devolucion';valor:number;medio:string|null;numero_contrato:string|null;cliente:string|null;cerrado:boolean};

export default function DepositsNotInCash({sedeId,finanzas,version,onIr,onDone}:{sedeId:string|null;finanzas:boolean;version:string;onIr:(sede:string,fecha:string)=>void;onDone:(m:string)=>void}){
 const [rows,setRows]=useState<Fila[]>([]),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const load=useCallback(()=>supabase.rpc('caja_depositos_pendientes').then(({data})=>setRows((data||[]) as Fila[])),[]);
 useEffect(()=>{void load();},[load,version]);
 const lista=sedeId?rows.filter(r=>r.sede_id===sedeId):rows;
 if(!lista.length)return null;
 const pasar=async(r:Fila)=>{setBusy(r.id);setError('');const {error:e}=await supabase.rpc('caja_pasar_deposito',{p_mov:r.id});setBusy('');
  if(e){setError(e.message);return;}onDone(`${r.tipo==='ingreso'?'Depósito':'Devolución'} de ${r.numero_contrato} agregado a la caja del ${r.fecha}.`);void load();};
 const noVa=async(r:Fila)=>{const motivo=window.prompt('¿Por qué no va en la caja? (por ejemplo: «ya está incluida en el conteo de ese día»)');if(motivo===null)return;
  setBusy(r.id);setError('');const {error:e}=await supabase.rpc('caja_deposito_no_va',{p_mov:r.id,p_motivo:motivo});setBusy('');if(e){setError(e.message);return;}void load();};
 return <details className={styles.card} style={{borderColor:'#f59e0b',background:'#fffbeb',marginBottom:18}}>
  <summary style={{cursor:'pointer',fontWeight:800}}>⚠️ {lista.length} depósitos o devoluciones sin pasar a caja · Pulsa para ver</summary>
  <p style={{fontSize:13,margin:'8px 0'}}><strong>Qué hacer:</strong> se registraron en Depósitos, pero no entraron a la caja de su día. Si el día está cerrado, toca <strong>«Ir al día»</strong>, reábrelo y vuelve aquí a tocar <strong>«Pasar a la caja»</strong>; después cierra el día otra vez.{finanzas&&<> Si ya estaba incluido en el conteo de ese día, toca <strong>«No va en la caja»</strong> y escribe por qué.</>}</p>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Día</th><th>Contrato</th><th>Movimiento</th><th>Valor</th><th>Medio</th><th>Sede</th><th/></tr></thead>
   <tbody>{lista.map(r=><tr key={r.id}><td>{r.fecha}{r.cerrado&&<><br/><small>Día cerrado</small></>}</td><td><strong>{r.numero_contrato}</strong><br/><small>{r.cliente}</small></td>
    <td>{r.tipo==='ingreso'?'Depósito recibido':'Devolución de depósito'}</td><td>{money(r.valor)}</td><td>{r.medio||'—'}</td><td>{r.sede}</td>
    <td style={{whiteSpace:'nowrap'}}>{r.cerrado?<button className={styles.button} onClick={()=>onIr(r.sede_id,r.fecha)}>Ir al día</button>
     :<button className={`${styles.button} ${styles.primary}`} disabled={busy===r.id} onClick={()=>void pasar(r)}>{busy===r.id?'Pasando…':'Pasar a la caja'}</button>}
     {finanzas&&<> <button className={styles.button} disabled={busy===r.id} onClick={()=>void noVa(r)}>No va en la caja</button></>}</td></tr>)}</tbody></table></div>
 </details>;
}

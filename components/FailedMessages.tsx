'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import styles from '@/app/dashboard/caja/caja.module.css';

/** Primeras visitas › «Mensajes que no salieron»: automatic messages WhatsApp did not deliver (campaigns are in Marketing › Campañas).
 *  «Aún sirven» can be sent again; «Ya no aplican» (the visit passed, it changed or the time ran out) are only discarded. Each store sees its own. */
type Fila={id:string;cliente:string;sede:string|null;telefono:string;tipo:string;cita_at:string;fallo_at:string;error:string|null;error_codigo:number|null;no_aplica:string|null};
const TIPOS:Record<string,string>={confirmacion:'Confirmación de cita',recordatorio24:'Recordatorio 24 h',recordatorio2:'Recordatorio del día',post_cita:'Después de la cita',recuperar:'Recuperar cita perdida',encuesta_visita:'Encuesta de la visita',resena:'Reseña de Google'};
const causa=(f:Fila)=>f.error_codigo===131042?'Meta no pudo cobrar el mensaje':f.error_codigo===131049?'Meta limitó el mensaje a esta clienta':f.error_codigo===131026?'El número no tiene WhatsApp':f.error_codigo&&f.error_codigo>=132000&&f.error_codigo<133000?'Plantilla sin aprobar en Meta':(f.error||'No se entregó').replace(/^WhatsApp no pudo entregar el mensaje: /,'');
const fecha=(d:string)=>new Date(d).toLocaleString('es-CO',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'America/Bogota'});

export default function FailedMessages(){
 const [rows,setRows]=useState<Fila[]|null>(null),[ver,setVer]=useState(false),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(()=>supabase.rpc('mensajes_fallidos').then(({data})=>setRows((data||[]) as Fila[])),[]);
 useEffect(()=>{void load();},[load]);
 if(!rows?.length)return null;
 const sirven=rows.filter(r=>!r.no_aplica),viejos=rows.filter(r=>r.no_aplica);
 const pago=sirven.some(r=>r.error_codigo===131042);
 const run=async(ids:string[],accion:'reenviar'|'descartar')=>{
  if(!ids.length||!window.confirm(accion==='reenviar'?`¿Reenviar ${ids.length} mensaje${ids.length>1?'s':''}? Salen en los próximos minutos.`:`¿Descartar ${ids.length} mensaje${ids.length>1?'s':''}? No se enviarán.`))return;
  setBusy(true);setMsg('');const {data,error}=await supabase.rpc('mensajes_fallidos_accion',{p_ids:ids,p_accion:accion});setBusy(false);
  setMsg(error?'No se pudo hacer el cambio.':accion==='reenviar'?`${data||0} mensajes vuelven a salir.`:`${data||0} mensajes descartados.`);void load();};
 return <section className={styles.card} style={{marginTop:16}}>
  <div className={styles.toolbar}><b>⚠️ Mensajes que no salieron</b><span>{sirven.length} aún sirven · {viejos.length} ya no aplican</span>
   <button type="button" onClick={()=>setVer(!ver)}>{ver?'Ocultar':'Ver'}</button></div>
  {ver&&<div style={{display:'grid',gap:12,marginTop:10}}>
   {pago&&<p role="alert" className={styles.error}>Algunos fallaron porque Meta no pudo cobrar. Verifica que el pago de WhatsApp esté al día antes de reenviar.</p>}
   {msg&&<p role="status">{msg}</p>}
   <div><div className={styles.toolbar}><b>Aún sirven</b>{sirven.length>0&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>void run(sirven.map(r=>r.id),'reenviar')}>Reenviar todos los que aún sirven</button>}</div>
    {!sirven.length?<p className={styles.empty}>No hay mensajes por reenviar.</p>:<Tabla filas={sirven} busy={busy} boton="Reenviar" onClick={id=>void run([id],'reenviar')}/>}</div>
   {viejos.length>0&&<div style={{opacity:.75}}><div className={styles.toolbar}><b>Ya no aplican</b><small>No se reenvían para no escribirle a la clienta fuera de tiempo.</small>
    <button type="button" disabled={busy} onClick={()=>void run(viejos.map(r=>r.id),'descartar')}>Descartar todos</button></div>
    <Tabla filas={viejos} busy={busy} boton="Descartar" onClick={id=>void run([id],'descartar')}/></div>}
  </div>}
 </section>;
}

function Tabla({filas,busy,boton,onClick}:{filas:Fila[];busy:boolean;boton:string;onClick:(id:string)=>void}){
 return <div style={{overflowX:'auto',maxHeight:360}}><table className={styles.table}><thead><tr><th>Clienta</th><th>Sede</th><th>Mensaje</th><th>Cita</th><th>Por qué falló</th><th/></tr></thead>
  <tbody>{filas.map(f=><tr key={f.id}><td>{f.cliente}<br/><a href={`/dashboard/whatsapp?tel=${f.telefono}`}><small>Ver chat</small></a></td><td>{f.sede||'—'}</td><td>{TIPOS[f.tipo]||f.tipo}</td><td>{fecha(f.cita_at)}</td>
   <td>{causa(f)}{f.error_codigo===131049&&!f.no_aplica&&<><br/><small>Mejor espera un día antes de reenviar.</small></>}{f.no_aplica&&<><br/><small>{f.no_aplica}</small></>}</td>
   <td><button type="button" disabled={busy} onClick={()=>onClick(f.id)}>{boton}</button></td></tr>)}</tbody></table></div>;
}

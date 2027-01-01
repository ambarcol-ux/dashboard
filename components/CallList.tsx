'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import styles from '@/app/agendar-primera-cita/visits.module.css';

/** Plan Ámbar 2027, bloque A (01/01/2027): «Llamar ahora» (cita nueva de anuncio, dentro de la primera hora) and «Llamar hoy»
 *  (citas de hoy y mañana sin confirmar). The result reuses registrar_llamada_confirmacion: «Contestó y viene» confirms the visit,
 *  «No viene» cancels it and frees the slot. The same list reaches the sede leader's Mi bandeja. */
type Item={id:string;grupo:'ahora'|'hoy';cliente_nombre:string;telefono:string;fecha:string;hora:string;sede:string|null;motivo:string;creada_at:string;intentos:number};
type Medicion={nombre:string;llamadas:number;viene:number;no_contesto:number;otra_hora:number;no_viene:number};
const RESULTADOS=['Contestó y viene','No contestó','Pide otra hora','No viene'] as const;
const hoyBog=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Bogota'});
const cuando=(f:string,h:string)=>`${f===hoyBog()?'Hoy':new Date(f+'T12:00:00Z').toLocaleDateString('es-CO',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'})} ${h.slice(0,5)}`;
const tel=(t:string)=>{const d=t.replace(/\D/g,'');return d.length===10?`+57${d}`:`+${d}`;};

export default function CallList(){
 const [items,setItems]=useState<Item[]>([]),[med,setMed]=useState<Medicion[]>([]),[busy,setBusy]=useState(''),[msg,setMsg]=useState(''),[now,setNow]=useState(0);
 const load=useCallback(async()=>{const {data,error}=await supabase.rpc('citas_por_llamar');if(error){setMsg(error.message);return;}const d=data as {items:Item[];medicion:Medicion[]};setItems(d.items||[]);setMed(d.medicion||[]);},[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0),i=setInterval(()=>{void load();setNow(Date.now());},60000),n=setTimeout(()=>setNow(Date.now()),0);return()=>{clearTimeout(t);clearTimeout(n);clearInterval(i);};},[load]);
 const registrar=async(it:Item,r:string)=>{
  if(r==='No viene'&&!window.confirm(`¿Cancelar la cita de ${it.cliente_nombre}? Se libera el cupo.`))return;
  setBusy(it.id);setMsg('');const {error}=await supabase.rpc('registrar_llamada_confirmacion',{p_id:it.id,p_resultado:r});setBusy('');
  if(error){setMsg(error.message);return;}
  setMsg(`${it.cliente_nombre}: ${r}.${r==='Pide otra hora'?' Cambia la hora en «Gestionar / historial» de su cita.':r==='Contestó y viene'?' Cita confirmada.':r==='No viene'?' Cita cancelada.':' Vuelve a intentarlo más tarde.'}`);
  void load();
 };
 const ahora=items.filter(i=>i.grupo==='ahora'),hoy=items.filter(i=>i.grupo==='hoy');
 const fila=(it:Item)=>{const min=now?Math.max(0,Math.round((now-Date.parse(it.creada_at))/60000)):0;
  return <article key={it.id} className={styles.notice} style={{display:'grid',gap:6}}>
   <div><strong>{it.cliente_nombre}</strong> · {it.sede||'—'} · cita {cuando(it.fecha,it.hora)}</div>
   <small>{it.motivo}{it.grupo==='ahora'?` · agendó hace ${min<60?`${min} min`:`${Math.floor(min/60)} h`}${min>60?' ⚠️ pasó la primera hora':''}`:''}{it.intentos>0?` · ${it.intentos} llamada(s) sin contestar`:''}</small>
   <div className={styles.actions}>
    <a href={`tel:${tel(it.telefono)}`}>📞 Llamar</a>
    <a href={`/dashboard/whatsapp?tel=${it.telefono.replace(/\D/g,'')}`}>💬 WhatsApp</a>
    {RESULTADOS.map(r=><button key={r} type="button" disabled={!!busy} onClick={()=>void registrar(it,r)}>{busy===it.id?'…':r}</button>)}
   </div>
  </article>;};
 if(!items.length&&!med.length)return null;
 return <section id="llamar" className={styles.panel} aria-label="Citas por llamar">
  <div className={styles.heading}><div><h2>📞 Por llamar</h2><p>Primero las nuevas de anuncio (llámalas en la primera hora). Después, las citas de hoy y mañana que no han confirmado. Marca el resultado con un toque.</p></div></div>
  {msg&&<p role="status">{msg}</p>}
  {ahora.length>0&&<><h3>🔴 Llamar ahora · {ahora.length}</h3>{ahora.map(fila)}</>}
  {hoy.length>0&&<><h3>Llamar hoy · {hoy.length}</h3>{hoy.map(fila)}</>}
  {!items.length&&<p>No hay clientas por llamar en este momento. ✅</p>}
  {med.length>0&&<details><summary>Quién llamó (últimos 7 días)</summary><table><thead><tr><th>Persona</th><th>Llamadas</th><th>Viene</th><th>No contestó</th><th>Otra hora</th><th>No viene</th></tr></thead>
   <tbody>{med.map(m=><tr key={m.nombre}><td>{m.nombre}</td><td>{m.llamadas}</td><td>{m.viene}</td><td>{m.no_contesto}</td><td>{m.otra_hora}</td><td>{m.no_viene}</td></tr>)}</tbody></table></details>}
 </section>;
}

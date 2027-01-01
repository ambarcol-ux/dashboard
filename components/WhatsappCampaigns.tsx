'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {PROMO_FIELDS,bogotaToday,promoBenefit,promoState,type Promotion} from '@/lib/promotions';
import {cop} from '@/lib/rental-price';
import {isColombianHoliday} from '@/lib/first-visit-calendar';
import styles from '@/app/dashboard/caja/caja.module.css';

/** Marketing › Campañas: WhatsApp campaigns to first visits that did not come or did not rent. They go out through the
 *  message queue (template ambar_seguimiento_promo_botones, buttons «Quiero mi cita · No recibir más») in daily batches. */
type Embudo={total:number;pendientes:number;enviadas:number;entregadas:number;leidas:number;fallidas:number;omitidas:number;respondieron:number;bajas:number;citas:number;asistieron:number;contratos:number;con_codigo:number;ventas:number};
type Campana={id:string;nombre:string;estado:'activa'|'pausada'|'cancelada';motivo_pausa:string|null;promocion:string|null;codigo:string|null;hasta:string|null;inicio:string;por_dia:number;hora_inicio:string;hora_fin:string;total:number;fin:string|null;embudo:Embudo;sedes:{sede:string;embudo:Embudo}[]};
type Clienta={nombre:string;sede:string|null;telefono:string;estado:string;entrega:string|null;respondio:boolean;programado_at:string;cita:boolean;contrato:boolean;error:string|null};
type Seg={sede:string;tipo:string;resultado:string;desde:string;hasta:string};
const EMPTY_SEG:Seg={sede:'',tipo:'',resultado:'ambas',desde:'',hasta:''};
/** Approximate Meta price of a marketing message in Colombia (pesos); only for the estimate. */
const COSTO_MENSAJE=50;
const box={border:'1px solid #eee',borderRadius:14,padding:12,display:'grid',gap:8} as const;
const fecha=(d:string|null)=>d?new Date(d.length===10?d+'T12:00:00Z':d).toLocaleDateString('es-CO',{day:'numeric',month:'short',timeZone:d.length===10?'UTC':'America/Bogota'}):'—';
const estadoTexto=(c:Campana)=>c.estado==='cancelada'?'⚪ Cancelada':c.estado==='pausada'?'🟠 Pausada':c.embudo.pendientes===0?'✅ Terminada':`🟢 Activa · faltan ${c.embudo.pendientes}`;
const entregaTexto:Record<string,string>={sent:'Enviado',delivered:'Entregado',read:'Leído',failed:'No entregado'};
const promoFrase=(p:Promotion)=>`${promoBenefit(p)}${p.beneficio_detalle?` ${p.beneficio_detalle}`:''} hasta el ${new Date(p.hasta+'T12:00:00Z').toLocaleDateString('es-CO',{day:'numeric',month:'long',timeZone:'UTC'})}`;
const addDays=(d:string,n:number)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
// Ley 2300: no promotions on Sundays or holidays, so the campaign ends «n» sending days after the start.
const addSendingDays=(d:string,n:number)=>{let x=d;const ok=(y:string)=>new Date(y+'T12:00:00Z').getUTCDay()!==0&&!isColombianHoliday(y);while(!ok(x))x=addDays(x,1);for(let i=0;i<n;i++){x=addDays(x,1);while(!ok(x))x=addDays(x,1);}return x;};

export function WhatsappCampaigns(){
 const [rows,setRows]=useState<Campana[]>([]),[ver,setVer]=useState<string|null>(null),[nueva,setNueva]=useState(false),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(()=>supabase.rpc('campana_resultados').then(({data,error})=>{if(error)setMsg('No se pudieron cargar las campañas.');else setRows((data||[]) as Campana[]);}),[]);
 useEffect(()=>{void load();},[load]);
 const accion=async(c:Campana,a:'pausar'|'reanudar'|'cancelar'|'reintentar')=>{
  const q={pausar:`¿Pausar «${c.nombre}»? No sale ningún mensaje más hasta que toques Reanudar.`,reanudar:`¿Reanudar «${c.nombre}»? Los mensajes que faltan se reparten de nuevo desde hoy, ${c.por_dia} por día.`,
   cancelar:`¿Cancelar «${c.nombre}»? Los ${c.embudo.pendientes} mensajes que faltan no se enviarán. No se puede deshacer.`,reintentar:`¿Reintentar los ${c.embudo.fallidas} mensajes que no se entregaron?`}[a];
  if(!window.confirm(q))return;setBusy(true);setMsg('');
  const {data,error}=await supabase.rpc('campana_accion',{p_id:c.id,p_accion:a});setBusy(false);
  if(error){setMsg(error.message||'No se pudo hacer el cambio.');return;}
  setMsg(a==='reintentar'?`${(data as {mensajes?:number})?.mensajes||0} mensajes vuelven a la cola.`:a==='cancelar'?'Campaña cancelada.':a==='pausar'?'Campaña pausada.':'Campaña reanudada.');void load();};
 const sel=rows.find(r=>r.id===ver);
 if(nueva)return <NuevaCampana onClose={(ok)=>{setNueva(false);if(ok){setMsg('Campaña programada.');void load();}}}/>;
 if(sel)return <Detalle c={sel} busy={busy} onBack={()=>setVer(null)} onAccion={a=>void accion(sel,a)} msg={msg}/>;
 return <div style={{display:'grid',gap:12}}>
  <div className={styles.toolbar}><button type="button" className={styles.primary} onClick={()=>{setMsg('');setNueva(true);}}>+ Nueva campaña</button></div>
  {rows.filter(r=>r.estado==='pausada'&&r.motivo_pausa?.startsWith('Pausada sola')).map(r=><p key={r.id} role="alert" className={styles.error}>⚠️ «{r.nombre}»: {r.motivo_pausa}</p>)}
  {msg&&<p role="status">{msg}</p>}
  {!rows.length?<p className={styles.empty}>Aún no hay campañas.</p>:
  <div style={{overflowX:'auto'}}><table className={styles.table}><thead><tr><th>Campaña</th><th>Estado</th><th>Enviadas</th><th>Leídas</th><th>Quiero cita</th><th>Citas</th><th>Contratos</th><th>Ventas</th><th/></tr></thead>
   <tbody>{rows.map(c=><tr key={c.id}><td><b>{c.nombre}</b><br/><small>{c.codigo||c.promocion||''} · {c.total} clientas</small></td><td>{estadoTexto(c)}</td>
    <td>{c.embudo.enviadas}</td><td>{c.embudo.leidas}</td><td>{c.embudo.respondieron}</td><td>{c.embudo.citas}</td><td>{c.embudo.contratos}</td><td>{cop(Number(c.embudo.ventas))}</td>
    <td style={{whiteSpace:'nowrap'}}>{c.estado==='activa'&&c.embudo.pendientes>0&&<button type="button" disabled={busy} onClick={()=>void accion(c,'pausar')}>Pausar</button>}
     {c.estado==='pausada'&&<button type="button" disabled={busy} onClick={()=>void accion(c,'reanudar')}>Reanudar</button>} <button type="button" onClick={()=>{setMsg('');setVer(c.id);}}>Ver</button></td></tr>)}</tbody></table></div>}
 </div>;
}

function Detalle({c,busy,onBack,onAccion,msg}:{c:Campana;busy:boolean;onBack:()=>void;onAccion:(a:'pausar'|'reanudar'|'cancelar'|'reintentar')=>void;msg:string}){
 const [clientas,setClientas]=useState<Clienta[]|null>(null),[filtro,setFiltro]=useState('');
 useEffect(()=>{void supabase.rpc('campana_clientas',{p_id:c.id}).then(({data})=>setClientas((data||[]) as Clienta[]));},[c.id,c.embudo.pendientes,c.embudo.fallidas]);
 const e=c.embudo,pasos:[string,number,string?][]=[['Enviadas',e.enviadas],['Entregadas',e.entregadas],['Leídas',e.leidas],['Tocaron «Quiero mi cita»',e.respondieron],['Agendaron cita',e.citas],['Asistieron',e.asistieron],['Firmaron contrato',e.contratos],[`Con el código ${c.codigo||''}`,e.con_codigo]];
 const lista=(clientas||[]).filter(x=>!filtro||(filtro==='fallidas'?['revisar','error'].includes(x.estado):filtro==='respondio'?x.respondio:filtro==='cita'?x.cita:filtro==='contrato'?x.contrato:x.estado===filtro));
 const estadoClienta=(x:Clienta)=>x.estado==='enviado'?(x.entrega?entregaTexto[x.entrega]||'Enviado':'Enviado'):x.estado==='pendiente'?`Sale el ${fecha(x.programado_at)}`:x.estado==='omitido'?'No se envió':['revisar','error'].includes(x.estado)?'No se entregó':x.estado;
 return <div style={{display:'grid',gap:12}}>
  <div className={styles.toolbar}><button type="button" onClick={onBack}>← Campañas</button><b>{c.nombre}</b><span>{estadoTexto(c)}</span></div>
  {c.motivo_pausa&&c.estado==='pausada'&&<p role="alert" className={styles.error}>{c.motivo_pausa}</p>}
  {msg&&<p role="status">{msg}</p>}
  <div className={styles.toolbar}>
   {c.estado==='activa'&&e.pendientes>0&&<button type="button" disabled={busy} onClick={()=>onAccion('pausar')}>Pausar</button>}
   {c.estado==='pausada'&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>onAccion('reanudar')}>Reanudar</button>}
   {c.estado!=='cancelada'&&e.fallidas>0&&<button type="button" disabled={busy} onClick={()=>onAccion('reintentar')}>Reintentar fallidas ({e.fallidas})</button>}
   {c.estado!=='cancelada'&&e.pendientes>0&&<button type="button" disabled={busy} onClick={()=>onAccion('cancelar')}>Cancelar campaña</button>}
  </div>
  <p><small>Promoción: {c.promocion||'—'} (hasta {fecha(c.hasta)}) · {c.por_dia} por día de {c.hora_inicio} a {c.hora_fin} · inició el {fecha(c.inicio)}{e.pendientes>0&&c.fin?` · termina el ${fecha(c.fin)}`:''}</small></p>
  <div style={box}><b>Embudo</b>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:8}}>
    {pasos.map(([l,n])=><div key={l} style={{border:'1px solid #f1e4d0',borderRadius:12,padding:10}}><small>{l}</small><br/><b style={{fontSize:20}}>{n}</b></div>)}
    <div style={{border:'1px solid #f1e4d0',borderRadius:12,padding:10}}><small>Ventas</small><br/><b style={{fontSize:20}}>{cop(Number(e.ventas))}</b></div>
   </div>
   <small>De {e.total} clientas: faltan {e.pendientes} · no se entregaron {e.fallidas} · no se enviaron {e.omitidas} (ya alquilaron, pidieron no recibir más o la promoción terminó) · {e.bajas} pidieron no recibir más. Citas, asistencias y contratos cuentan lo que pasó después del mensaje con el mismo número.</small>
  </div>
  {c.sedes.length>0&&<div style={{overflowX:'auto'}}><table className={styles.table}><thead><tr><th>Sede</th><th>Clientas</th><th>Enviadas</th><th>Leídas</th><th>Quiero cita</th><th>Citas</th><th>Asistieron</th><th>Contratos</th><th>Ventas</th></tr></thead>
   <tbody>{c.sedes.map(s=><tr key={s.sede}><td>{s.sede}</td><td>{s.embudo.total}</td><td>{s.embudo.enviadas}</td><td>{s.embudo.leidas}</td><td>{s.embudo.respondieron}</td><td>{s.embudo.citas}</td><td>{s.embudo.asistieron}</td><td>{s.embudo.contratos}</td><td>{cop(Number(s.embudo.ventas))}</td></tr>)}</tbody></table></div>}
  <div style={box}><div className={styles.toolbar}><b>Clientas</b>
   <select value={filtro} onChange={ev=>setFiltro(ev.target.value)} aria-label="Filtrar clientas"><option value="">Todas</option><option value="pendiente">Faltan</option><option value="enviado">Enviadas</option><option value="fallidas">No se entregaron</option><option value="respondio">Tocaron un botón</option><option value="cita">Agendaron</option><option value="contrato">Firmaron</option></select></div>
   {!clientas?<p>Cargando…</p>:<div style={{overflowX:'auto',maxHeight:480}}><table className={styles.table}><thead><tr><th>Clienta</th><th>Sede</th><th>Mensaje</th><th>Respondió</th><th>Cita</th><th>Contrato</th><th/></tr></thead>
    <tbody>{lista.map((x,i)=><tr key={i}><td>{x.nombre}</td><td>{x.sede||'—'}</td><td title={x.error||''}>{estadoClienta(x)}</td><td>{x.respondio?'Sí':''}</td><td>{x.cita?'Sí':''}</td><td>{x.contrato?'Sí':''}</td>
     <td><a href={`/dashboard/whatsapp?tel=${x.telefono}`}>Ver chat</a></td></tr>)}</tbody></table></div>}
  </div>
 </div>;
}

function NuevaCampana({onClose}:{onClose:(ok:boolean)=>void}){
 const hoy=bogotaToday();
 const [sedes,setSedes]=useState<{id:string;nombre:string}[]>([]),[promos,setPromos]=useState<Promotion[]>([]);
 const [seg,setSeg]=useState<Seg>(EMPTY_SEG),[count,setCount]=useState<{incluidas:number;excluidas:number;motivos:Record<string,number>}|null>(null);
 const [f,setF]=useState({nombre:'',promocion:'',inicio:hoy,por_dia:'60',hora_inicio:'10:00',hora_fin:'12:00',imagen_texto:''}),[img,setImg]=useState<File|null>(null);
 const [msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{void supabase.from('sedes').select('id,nombre').eq('activo',true).order('nombre').then(({data})=>setSedes(data||[]));
  void supabase.from('promociones').select(PROMO_FIELDS).eq('activo',true).order('hasta',{ascending:false}).then(({data})=>setPromos(((data||[]) as Promotion[]).filter(p=>['Vigente','Programada'].includes(promoState(p)))));},[]);
 const setS=(k:keyof Seg)=>(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>{setSeg({...seg,[k]:e.target.value});setCount(null);};
 const calc=async()=>{setBusy(true);setMsg('');const {data,error}=await supabase.rpc('campana_contar',{p_segmento:seg});setBusy(false);if(error){setMsg('No se pudo calcular.');return;}setCount(data as typeof count);};
 const promo=promos.find(p=>p.id===f.promocion),sede=sedes.find(s=>s.id===seg.sede)?.nombre||'Bogotá';
 const porDia=Math.max(1,Math.min(250,Number(f.por_dia)||60)),dias=count?Math.max(1,Math.ceil(count.incluidas/porDia)):0;
 const finEstimado=count?addSendingDays(f.inicio,dias-1):'';
 const horaLegal=f.hora_inicio>='07:00'&&f.hora_fin<='19:00';
 const listo=!!count?.incluidas&&!!promo&&f.nombre.trim().length>=3&&f.hora_fin>f.hora_inicio&&horaLegal&&f.inicio>=hoy&&!!promo&&f.inicio<=promo.hasta;
 const lanzar=async()=>{if(!count||!promo)return;
  if(!window.confirm(`¿Programar «${f.nombre.trim()}» para ${count.incluidas} clientas? Saldrán ${porDia} por día de ${f.hora_inicio} a ${f.hora_fin}, desde el ${fecha(f.inicio)}.`))return;
  setBusy(true);setMsg('');
  let url:string|null=null;
  if(img){const path=`campanas/${crypto.randomUUID()}.${(img.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'')}`;
   const up=await supabase.storage.from('contenido_marketing').upload(path,img,{contentType:img.type,upsert:false});
   if(up.error){setBusy(false);setMsg('No se pudo subir la imagen.');return;}url=supabase.storage.from('contenido_marketing').getPublicUrl(path).data.publicUrl;}
  const {error}=await supabase.rpc('campana_crear',{p_nombre:f.nombre.trim(),p_promocion:promo.id,p_segmento:seg,p_inicio:f.inicio,p_por_dia:porDia,p_hora_inicio:f.hora_inicio,p_hora_fin:f.hora_fin,p_imagen_url:url,p_imagen_texto:f.imagen_texto.trim()||null});
  setBusy(false);if(error){setMsg(error.message||'No se pudo crear la campaña.');return;}onClose(true);};
 return <fieldset disabled={busy} style={{display:'grid',gap:12,border:0,padding:0}}>
  <div className={styles.toolbar}><button type="button" onClick={()=>onClose(false)}>← Campañas</button><b>Nueva campaña de WhatsApp</b></div>
  <div style={box}><b>1. ¿A quién?</b>
   <div className={styles.toolbar}>
    <label>Sede<select value={seg.sede} onChange={setS('sede')}><option value="">Todas</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
    <label>Tipo de vestido<select value={seg.tipo} onChange={setS('tipo')}><option value="">Todos</option>{['XV','Gala','Grado','Novia','Otro'].map(t=><option key={t}>{t}</option>)}</select></label>
    <label>Resultado de la primera visita<select value={seg.resultado} onChange={setS('resultado')}><option value="ambas">No asistió o no alquiló</option><option value="no_asistio">No asistió</option><option value="no_alquilo">Asistió y no alquiló</option></select></label>
    <label>Visita desde<input type="date" value={seg.desde} max={hoy} onChange={setS('desde')}/></label>
    <label>Visita hasta<input type="date" value={seg.hasta} max={hoy} onChange={setS('hasta')}/></label>
    <button type="button" onClick={()=>void calc()}>Calcular</button>
   </div>
   {count&&<p><b>{count.incluidas} clientas</b> recibirán el mensaje.{count.excluidas>0&&<> Se excluyen solas {count.excluidas}: {Object.entries(count.motivos).map(([k,v])=>`${k} (${v})`).join(' · ')}.</>}</p>}
  </div>
  <div style={box}><b>2. ¿Qué se ofrece?</b>
   <label>Promoción<select value={f.promocion} onChange={e=>setF({...f,promocion:e.target.value})}><option value="">Elige una promoción de Promociones</option>{promos.map(p=><option key={p.id} value={p.id}>{p.nombre}{p.codigo?` · ${p.codigo}`:''} (hasta {fecha(p.hasta)})</option>)}</select></label>
   {!promos.length&&<small>No hay promociones vigentes. Créala primero en Marketing › Promociones.</small>}
   <small>Mensaje: plantilla aprobada en Meta «¿Ya encontraste tu vestido?», con los botones «Quiero mi cita» y «No recibir más». Si la promoción termina, la campaña deja de enviar sola.</small>
   {promo&&<div style={{background:'#e7f8e3',borderRadius:12,padding:12,maxWidth:420,whiteSpace:'pre-wrap'}}>Hola María 💛 Soy de Ámbar Couture {sede}. ¿Ya encontraste tu vestido? Tenemos {promoFrase(promo)}. Toca un botón y te ayudamos.
    <div style={{display:'flex',gap:6,marginTop:8}}><span style={{border:'1px solid #9ad38f',borderRadius:8,padding:'4px 8px'}}>Quiero mi cita</span><span style={{border:'1px solid #9ad38f',borderRadius:8,padding:'4px 8px'}}>No recibir más</span></div></div>}
   <label>Imagen que recibe al tocar «Quiero mi cita» (opcional)<input type="file" accept="image/jpeg,image/png" onChange={e=>setImg(e.target.files?.[0]||null)}/></label>
   {img&&<label>Texto de la imagen<input value={f.imagen_texto} maxLength={300} onChange={e=>setF({...f,imagen_texto:e.target.value})} placeholder="Tu descuento en el alquiler de tu vestido 💛"/></label>}
  </div>
  <div style={box}><b>3. ¿Cuándo?</b>
   <div className={styles.toolbar}>
    <label>Inicio<input type="date" value={f.inicio} min={hoy} max={promo?.hasta} onChange={e=>setF({...f,inicio:e.target.value})}/></label>
    <label>Cuántas por día<input type="number" min={1} max={250} value={f.por_dia} onChange={e=>setF({...f,por_dia:e.target.value})}/></label>
    <label>Desde<input type="time" min="07:00" max="19:00" value={f.hora_inicio} onChange={e=>setF({...f,hora_inicio:e.target.value})}/></label>
    <label>Hasta<input type="time" min="07:00" max="19:00" value={f.hora_fin} onChange={e=>setF({...f,hora_fin:e.target.value})}/></label>
   </div>
   <small>Sugerido: 60 por día, el máximo seguro para el número. Por la <b>Ley 2300</b> salen solo de lunes a viernes de 7 a. m. a 7 p. m. y los sábados de 8 a. m. a 3 p. m.; los domingos y festivos se saltan solos.</small>
   {!horaLegal&&<p className={styles.error}>El horario debe estar entre las 7 a. m. y las 7 p. m.</p>}
   {count&&count.incluidas>0&&<p>Termina el <b>{fecha(finEstimado)}</b> · costo aproximado en Meta: <b>{cop(count.incluidas*COSTO_MENSAJE)}</b>.{promo&&finEstimado>promo.hasta&&<span className={styles.error}> La promoción termina antes ({fecha(promo.hasta)}): sube las de por día o algunas no saldrán.</span>}</p>}
  </div>
  <div style={box}><b>4. Revisar y lanzar</b>
   <label>Nombre de la campaña<input value={f.nombre} maxLength={120} onChange={e=>setF({...f,nombre:e.target.value})} placeholder="Gala enero · 20 %"/></label>
   {count&&promo&&<p>{count.incluidas} clientas · {promo.nombre} · {porDia} por día de {f.hora_inicio} a {f.hora_fin} · desde el {fecha(f.inicio)}.</p>}
   {msg&&<p role="alert" className={styles.error}>{msg}</p>}
   <div className={styles.toolbar}><button type="button" className={styles.primary} disabled={!listo} onClick={()=>void lanzar()}>Programar campaña</button>
    {!listo&&<small>Calcula el segmento, elige la promoción y escribe el nombre.</small>}</div>
  </div>
 </fieldset>;
}

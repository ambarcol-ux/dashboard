'use client';
import Link from 'next/link';
import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {supabase} from '@/lib/supabase';
import {PuntajeAmbar} from '@/components/ManualAmbar';

type Sede={id:string;nombre:string;efectivo:number;bancos:number;depositos:number;plan_ahorro:number;socios:number;por_cobrar:number;por_cobrar_vencido:number;asegurado:number;contratos_futuros:number;
 vendido:number;vendido_ant:number;contratos_mes:number;citas_mes:number;entro:number;salio:number;salio_ant:number;fijos_mes:number;fijos_pendientes:number;vestidos:number};
type EmbSede={id:string;nombre:string;chats:number;chats_anuncio:number;citas:number;asistieron:number;contratos_de_citas:number;contratos:number;vendido:number;sin_dato:number;por_canal:Record<string,number>;anuncios:{gasto:number;chats:number;citas:number;contratos:number}|null};
type Embudo={anuncios_desde:string|null;anuncios_hasta:string|null;sedes:EmbSede[]};
type Data={hoy:string;mes?:string;cerrado?:boolean;dia_mes:number;dias_mes:number;proveedores_por_pagar:number|null;sedes:Sede[]};
const KEYS:(keyof Sede)[]=['efectivo','bancos','depositos','plan_ahorro','socios','por_cobrar','por_cobrar_vencido','asegurado','contratos_futuros','vendido','vendido_ant','contratos_mes','citas_mes','entro','salio','salio_ant','fijos_mes','fijos_pendientes','vestidos'];
const cop=(v:number)=>`${v<0?'-':''}$${Math.abs(Math.round(v)).toLocaleString('es-CO')}`;
const pct=(a:number,b:number)=>b>0?Math.round(a/b*100):0;

function Card({titulo,valor,nota,tono='gray'}:{titulo:string;valor:string;nota?:string;tono?:'gray'|'green'|'red'|'amber'}){
 return <div className={`rounded-2xl border p-4 ${tono==='green'?'bg-emerald-50 border-emerald-100':tono==='red'?'bg-rose-50 border-rose-100':tono==='amber'?'bg-amber-50 border-amber-100':'bg-white border-gray-100'}`}>
  <p className="text-[11px] font-black uppercase tracking-wider text-gray-500">{titulo}</p><p className="text-2xl font-black text-gray-900 mt-1">{valor}</p>{nota&&<p className="text-xs text-gray-500 mt-1">{nota}</p>}</div>;
}

/** Ámbar Exitoso · Tablero CEO (Reportes y Estadísticas): where the money is, what the company has and owes, the month and where it goes. */
type Tono='green'|'amber'|'red'|'gray';
const KPI=({t:ti,v,meta:mt,nota,tono}:{t:string;v:string;meta?:string;nota?:string;tono:Tono})=><div className={`rounded-2xl border p-3 ${tono==='green'?'bg-emerald-50 border-emerald-200':tono==='red'?'bg-rose-50 border-rose-200':tono==='amber'?'bg-amber-50 border-amber-200':'bg-white border-gray-100'}`}>
  <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-black uppercase tracking-wider text-gray-500">{ti}</p><span className="text-xs">{tono==='green'?'🟢':tono==='red'?'🔴':tono==='amber'?'🟡':''}</span></div>
  <p className="text-xl font-black text-gray-900 leading-tight mt-1">{v}</p>{mt&&<p className="text-[11px] font-bold text-gray-600">{mt}</p>}{nota&&<p className="text-[11px] text-gray-500">{nota}</p>}</div>;
const Bloque=({id,titulo,children}:{id:string;titulo:string;children:ReactNode})=><details id={id} className="group bg-white rounded-2xl border border-gray-100 scroll-mt-20"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">{titulo}<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4 space-y-4">{children}</div></details>;

/** onFiltro: tells the page the month and store chosen here, so every report below uses the same filter. */
export default function TableroCEO({onFiltro}:{onFiltro?:(sede:string|null,desde:string,hasta:string)=>void}={}){
 const [data,setData]=useState<Data|null>(null),[sede,setSede]=useState(''),[error,setError]=useState('');
 // Month shown: '' = this month (live); a past month shows it closed (sales, cash in/out and funnel of that month).
 const [mes,setMes]=useState('');
 const mesesOpc=useMemo(()=>{const h=new Date(Date.now()-5*3600000);return Array.from({length:12},(_,i)=>{const d=new Date(Date.UTC(h.getUTCFullYear(),h.getUTCMonth()-i-1,1));return {v:d.toISOString().slice(0,10),l:d.toLocaleDateString('es-CO',{month:'long',year:'numeric',timeZone:'UTC'})};});},[]);
 const [inv,setInv]=useState<Record<string,{costo:number;sin_costo:number}>>({}),[emb,setEmb]=useState<Embudo|null>(null);
 const [metas,setMetas]=useState<Record<string,number>>({});
 useEffect(()=>{
  const hoyReal=new Date(Date.now()-5*3600000).toISOString().slice(0,10),ini=mes||`${hoyReal.slice(0,8)}01`;
  const fin=mes?new Date(Date.UTC(+mes.slice(0,4),+mes.slice(5,7),0)).toISOString().slice(0,10):hoyReal;
  onFiltro?.(sede||null,ini,fin<hoyReal?fin:hoyReal);
  let vivo=true;
  void supabase.from('metas').select('identificador_id,monto_meta').eq('tipo','sede').eq('anio',+ini.slice(0,4)).eq('mes',+ini.slice(5,7)).then(({data:m})=>{
   if(vivo)setMetas(Object.fromEntries(((m||[]) as {identificador_id:string;monto_meta:number}[]).map(x=>[String(x.identificador_id),Number(x.monto_meta||0)])));
  });
  return()=>{vivo=false;};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[mes,sede]);
 const load=useCallback(async()=>{
  const hoyReal=new Date(Date.now()-5*3600000).toISOString().slice(0,10),ini=mes||`${hoyReal.slice(0,8)}01`;
  const fin=mes?new Date(Date.UTC(+mes.slice(0,4),+mes.slice(5,7),0)).toISOString().slice(0,10):hoyReal,hoy=fin<hoyReal?fin:hoyReal;
  const [{data:d,error:e},{data:i},{data:f}]=await Promise.all([mes?supabase.rpc('tablero_ceo',{p_sede:null,p_mes:mes}):supabase.rpc('tablero_ceo',{p_sede:null}),supabase.rpc('tablero_inventario'),supabase.rpc('embudo_sede',{p_desde:ini,p_hasta:hoy})]);
  if(e)setError(e.message);else{setError('');setData(d as Data);setInv((i||{}) as typeof inv);setEmb(f as Embudo);}
 },[mes]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);const i=setInterval(()=>void load(),5*60000);return()=>{clearTimeout(t);clearInterval(i);};},[load]);
 const s=useMemo(()=>{
  if(!data)return null;
  const rows=data.sedes.filter(x=>!sede||x.id===sede);
  const t=Object.fromEntries(KEYS.map(k=>[k,rows.reduce((a,x)=>a+Number(x[k]||0),0)])) as Record<keyof Sede,number>;
  return {t,rows};
 },[data,sede]);
 if(error)return <p role="alert" className="text-sm font-bold text-rose-700 bg-rose-50 rounded-2xl p-4">{error}</p>;
 if(!data||!s)return <p className="text-sm text-gray-400">Cargando tablero…</p>;
 const {t,rows}=s,avance=data.dia_mes/data.dias_mes,prov=sede?0:Number(data.proveedores_por_pagar||0);
 const invCosto=rows.reduce((a,x)=>a+Number(inv[x.id]?.costo||0),0);
 const plata=t.efectivo+t.bancos,ajena=t.depositos+t.plan_ahorro+t.socios,libre=plata-ajena;
 const tienes=plata+t.por_cobrar,debes=ajena+prov+t.fijos_pendientes;
 const proyeccion=avance>0?t.vendido/avance:0,ganancia=t.vendido-t.salio,equilibrio=Math.max(t.salio_ant,t.salio+t.fijos_pendientes);
 const meses=t.salio_ant>0?libre/t.salio_ant:null;
 const semaforo=(x:Sede)=>{const p=x.vendido/(avance||1),g=x.vendido-x.salio;return x.vendido_ant>0&&p>=x.vendido_ant*0.95&&g>0?'🟢':g<0||(x.vendido_ant>0&&p<x.vendido_ant*0.7)?'🔴':'🟡';};
 const meta=rows.reduce((a,x)=>a+(metas[x.id]||0),0),embS=(emb?.sedes||[]).filter(x=>!sede||x.id===sede);
 const ads=embS.reduce((a,x)=>({g:a.g+Number(x.anuncios?.gasto||0),c:a.c+Number(x.anuncios?.citas||0)}),{g:0,c:0});
 const conv=pct(t.contratos_mes,t.citas_mes),ticket=t.contratos_mes?t.vendido/t.contratos_mes:0;
 const tonoMeta=(p:number,m:number):Tono=>m<=0?'gray':p>=m?'green':p>=m*0.85?'amber':'red';
 // Exceptions first: only what needs a decision, worst first (max 5).
 const alertas:{txt:string;href:string;peso:number}[]=[];
 rows.forEach(x=>{const m=metas[x.id]||0,p=x.vendido/(avance||1);if(m>0&&p<m*0.85)alertas.push({peso:1-p/m,href:'#ceo-embudo',txt:`${x.nombre} va al ${pct(p,m)} % de su meta: proyecta ${cop(p)} de ${cop(m)}. Revisa su embudo y sus anuncios.`});
  const c=pct(x.contratos_mes,x.citas_mes);if(x.citas_mes>=5&&c<25)alertas.push({peso:0.5,href:'/dashboard/calendario/analisis#mes-a-mes',txt:`${x.nombre} cierra solo el ${c} % de sus citas (${x.contratos_mes} de ${x.citas_mes}; meta 40 %). Revisa cómo atienden la primera visita.`});});
 if(t.por_cobrar_vencido>0)alertas.push({peso:0.6,href:'/dashboard/cuentas-por-cobrar',txt:`Te deben ${cop(t.por_cobrar_vencido)} de eventos que ya pasaron. Cóbralo en Cuentas por cobrar.`});
 if(meses!==null&&meses<1)alertas.push({peso:0.9,href:'#ceo-dinero',txt:`La plata libre (${cop(libre)}) alcanza para ${meses.toFixed(1)} meses de gastos. Frena gastos o acelera cobros.`});
 if(ganancia<0)alertas.push({peso:0.8,href:'#ceo-dinero',txt:`Este mes sale más de lo que se vende: ${cop(ganancia)}.`});
 embS.forEach(x=>{if(x.citas>=5&&pct(x.sin_dato,x.citas)>20)alertas.push({peso:0.2,href:'#ceo-embudo',txt:`${x.nombre}: ${pct(x.sin_dato,x.citas)} % de las citas sin origen. Sin ese dato no sabes qué anuncio funciona.`});});
 const top=alertas.sort((a,b)=>b.peso-a.peso).slice(0,5);
 return <div className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h1 className="text-2xl font-black text-gray-900">Tablero CEO</h1><p className="text-xs text-gray-500">{data.cerrado?`Mes cerrado · ${mesesOpc.find(o=>o.v===mes)?.l||''}`:`En tiempo real · día ${data.dia_mes} de ${data.dias_mes} del mes`} · este filtro mueve todo el tablero</p></div>
   <div className="flex flex-wrap gap-2"><select aria-label="Mes" className="border rounded-xl px-3 py-2 text-sm font-bold bg-white" value={mes} onChange={e=>setMes(e.target.value)}><option value="">Este mes</option>{mesesOpc.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}</select>
   <select aria-label="Sede" className="border rounded-xl px-3 py-2 text-sm font-bold bg-white" value={sede} onChange={e=>setSede(e.target.value)}><option value="">Todas las sedes</option>{data.sedes.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></div>
  </div>

  <section className={`rounded-2xl border p-4 ${top.length?'bg-rose-50 border-rose-200':'bg-emerald-50 border-emerald-200'}`}>
   <h2 className="font-black text-gray-900 mb-2">{top.length?`Necesita tu decisión (${top.length})`:'✅ Todo en orden: nada se salió del plan'}</h2>
   {top.length>0&&<ol className="space-y-2">{top.map((a,i)=><li key={i} className="flex items-start justify-between gap-3 text-sm"><span><b>{i+1}.</b> {a.txt}</span><Link href={a.href} className="shrink-0 rounded-lg bg-white border border-rose-200 px-2.5 py-1 text-[11px] font-black text-rose-700">Ver</Link></li>)}</ol>}
  </section>

  <section><h2 className="font-black text-gray-800 mb-2">Scorecard del mes</h2><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
   <KPI t="Ventas vs meta" v={cop(t.vendido)} meta={meta>0?`Proyecta ${cop(proyeccion)} · ${pct(proyeccion,meta)} % de ${cop(meta)}`:`Proyecta ${cop(proyeccion)} · sin meta cargada`} nota={`Mes pasado: ${cop(t.vendido_ant)}`} tono={tonoMeta(proyeccion,meta)}/>
   <KPI t="Contratos" v={String(t.contratos_mes)} meta={`de ${t.citas_mes} citas`} tono="gray"/>
   <KPI t="Cierre de citas" v={`${conv} %`} meta="Meta 40 %" tono={!t.citas_mes?'gray':conv>=40?'green':conv>=30?'amber':'red'}/>
   <KPI t="Ticket promedio" v={cop(ticket)} meta="Por contrato" tono="gray"/>
   <KPI t="Plata libre" v={cop(libre)} meta={meses!==null?`Alcanza ${meses.toFixed(1)} meses de gastos`:undefined} tono={meses===null?'gray':meses>=2?'green':meses>=1?'amber':'red'}/>
   <KPI t="Te deben vencido" v={cop(t.por_cobrar_vencido)} meta="Eventos que ya pasaron" tono={t.por_cobrar_vencido>0?'red':'green'}/>
   <KPI t="Punto de equilibrio" v={`${pct(t.vendido,equilibrio)} %`} meta={`Ganancia aprox. ${cop(ganancia)}`} tono={t.vendido>=equilibrio?'green':'amber'}/>
   <KPI t="Costo por cita (anuncios)" v={ads.c?cop(ads.g/ads.c):ads.g?'Sin citas':'—'} meta={ads.g?`${cop(ads.g)} en 7 días · ${ads.c} citas`:'Sin gasto registrado'} tono={!ads.g?'gray':!ads.c?'red':'gray'}/>
  </div></section>

  {!sede&&<section><h2 className="font-black text-gray-800 mb-2">Sedes</h2><div className="overflow-x-auto bg-white rounded-2xl border"><table className="w-full text-sm">
   <thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="p-2.5"></th><th className="p-2.5">Sede</th><th className="p-2.5">Vendido</th><th className="p-2.5">Proyección</th><th className="p-2.5">Meta</th><th className="p-2.5">Ganancia</th><th className="p-2.5">Vencido</th><th className="p-2.5">Citas → contratos</th></tr></thead>
   <tbody>{rows.map(x=>{const p=x.vendido/(avance||1),m=metas[x.id]||0,tn=m>0?tonoMeta(p,m):null;return <tr key={x.id} className="border-t">
    <td className="p-2.5">{tn?(tn==='green'?'🟢':tn==='amber'?'🟡':'🔴'):semaforo(x)}</td><td className="p-2.5 font-black">{x.nombre}</td><td className="p-2.5">{cop(x.vendido)}</td><td className="p-2.5">{cop(p)}</td>
    <td className="p-2.5">{m>0?<span className="font-bold">{pct(p,m)} % <span className="font-normal text-gray-500">de {cop(m)}</span></span>:<Link href="/admin/metas" className="text-rose-600 font-bold">Cargar meta</Link>}</td>
    <td className={`p-2.5 font-bold ${x.vendido-x.salio>=0?'text-emerald-700':'text-rose-700'}`}>{cop(x.vendido-x.salio)}</td><td className="p-2.5">{cop(x.por_cobrar_vencido)}</td><td className="p-2.5">{x.citas_mes} → {x.contratos_mes} ({pct(x.contratos_mes,x.citas_mes)} %)</td></tr>;})}</tbody>
  </table></div><p className="text-[11px] text-gray-500 mt-1">🟢 proyecta su meta o más · 🟡 entre 85 % y 99 % · 🔴 menos del 85 %. Sin meta, compara con el mes pasado.</p></section>}

  <h2 className="font-black text-gray-800 pt-2">Detalle (toca para abrir)</h2>
  <Bloque id="ceo-dinero" titulo="💰 Dinero: dónde está, lo que tienes y lo que debes">
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
    <Card titulo="Efectivo en cajas" valor={cop(t.efectivo)} nota="Contado en el último cierre"/>
    <Card titulo="Bancos" valor={cop(t.bancos)} nota="Según los movimientos del ERP"/>
    <Card titulo="No es tuya todavía" valor={cop(ajena)} nota={`Depósitos ${cop(t.depositos)} · Plan Ahorro ${cop(t.plan_ahorro)} · Socios ${cop(t.socios)}`} tono="amber"/>
    <Card titulo="Plata libre" valor={cop(libre)} tono={libre>=0?'green':'red'}/>
    <Card titulo="Tienes" valor={cop(tienes)} nota={`Plata ${cop(plata)} + te deben ${cop(t.por_cobrar)}`}/>
    <Card titulo="Debes" valor={cop(debes)} nota={`Devolver/usar ${cop(ajena)}${prov?` · proveedores ${cop(prov)}`:''} · pagos fijos del mes ${cop(t.fijos_pendientes)}`}/>
    <Card titulo="Lo que vale la empresa" valor={cop(tienes-debes+invCosto)} nota={`Tienes menos debes + inventario ${cop(invCosto)}`} tono={tienes-debes>=0?'green':'red'}/>
    <Card titulo="Plata asegurada" valor={cop(t.asegurado)} nota={`Saldos de ${t.contratos_futuros} contratos con evento futuro`}/>
    <Card titulo="Entró / salió de caja" valor={`${cop(t.entro)} / ${cop(t.salio)}`} nota="Sin depósitos, traslados ni préstamos"/>
    <Card titulo="Vestidos activos" valor={String(t.vestidos)}/>
   </div>
  </Bloque>
  {!sede&&<Bloque id="ceo-puntaje" titulo="⭐ Puntaje Ámbar por sede (últimos 30 días)"><PuntajeAmbar/></Bloque>}
  {emb&&<Bloque id="ceo-embudo" titulo={`📣 Embudo por sede (${mes?'mes elegido':'este mes'})`}><div className="grid md:grid-cols-2 gap-3">
   {embS.map(x=>{const a=x.anuncios,canales=Object.entries(x.por_canal).sort((p,q)=>q[1]-p[1]);
    const paso=(l:string,v:number,base?:number)=><div className="flex justify-between text-sm border-b py-1"><span>{l}</span><b>{v}{base!==undefined?` · ${pct(v,base)} %`:''}</b></div>;
    return <div key={x.id} className="rounded-2xl border p-4 space-y-2"><p className="font-black">{x.nombre}</p>
     {paso('Chats de WhatsApp',x.chats)}{paso('…de anuncios',x.chats_anuncio,x.chats)}{paso('Citas',x.citas,x.chats)}{paso('Asistieron',x.asistieron,x.citas)}{paso('Contrataron (de esas citas)',x.contratos_de_citas,x.asistieron)}
     <div className="flex justify-between text-sm border-b py-1"><span>Contratos del mes · ticket promedio</span><b>{x.contratos} · {cop(x.contratos?x.vendido/x.contratos:0)}</b></div>
     {a&&a.gasto>0&&<div className="flex justify-between text-sm border-b py-1"><span>Anuncios (últimos 7 días)</span><b>{cop(a.gasto)} · chat {cop(a.chats?a.gasto/a.chats:0)} · cita {a.citas?cop(a.gasto/a.citas):'sin citas'}</b></div>}
     <p className="text-xs text-gray-600"><b>De dónde llegan:</b> {canales.map(([k,n])=>`${k} ${n}`).join(' · ')||'—'}</p>
     {x.sin_dato>0&&<p className={`text-xs font-bold ${pct(x.sin_dato,x.citas)>20?'text-rose-700':'text-amber-700'}`}>{x.sin_dato} citas ({pct(x.sin_dato,x.citas)} %) sin origen: regístralo en Primeras visitas › Origen de la cita.</p>}
    </div>;})}
  </div><p className="text-[11px] text-gray-500">Embudo del 1 del mes a hoy. El gasto de anuncios sale del informe diario de anuncios ({emb.anuncios_desde||'—'} a {emb.anuncios_hasta||'—'}).</p></Bloque>}
  <p className="text-[11px] text-gray-500">Cifras del ERP en tiempo real. Bancos y ganancia son aproximados mientras todas las sedes registren cada movimiento en Cierres de caja; el valor del inventario suma el costo de los vestidos que lo tienen registrado. Siigo confirma lo contable.</p>
 </div>;
}

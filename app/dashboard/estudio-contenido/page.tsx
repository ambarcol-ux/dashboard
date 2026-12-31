'use client';
import MoneyInput from '@/components/MoneyInput';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {Clapperboard} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import {supabase} from '@/lib/supabase';
import {disenar,FUENTES,PLANTILLAS,type Kit} from '@/components/BrandDesign';
import {prepararReel,mp4Soportado,fotosAReel,mp4VideoSoportado} from '@/components/ReelEditor';

type Medio={url:string;tipo:'imagen'|'video';fuente:string;ref:string;nota?:string;original?:string;diseno?:string;fotos?:Medio[]};
type Pieza={id:string;formato:string;redes:string[];sede_id:string|null;orden:string|null;texto:string|null;idea:string|null;medios:Medio[];programada_at:string|null;estado:string;
 resultado:Record<string,{estado?:string;enlace?:string;error?:string;id?:string}>;error:string|null;created_at:string;codigo:string|null;metricas:Record<string,Record<string,number|string>>;metricas_at:string|null;anuncio:{campana_id:string;publico:string;lugar?:string;activo?:boolean;presupuesto:number;dias:number;creado_at:string}|null};
type Resultado={pieza_id:string;chats:number;citas:number;asistieron:number;contratos:number;valor:number};
type Lib={id:string;url:string;tipo:'imagen'|'video';titulo:string|null;etiquetas:string[];sede_id:string|null;tiene_clienta:boolean;autorizada:boolean};
type Sede={id:string;nombre:string};
type Regla={id?:string;nombre:string;activa:boolean;disparador:'calendario'|'vestido_nuevo';dias:number[];hora:string;cantidad:number;formato:string;redes:string[];sede_id:string|null;orden:string};
const DIAS=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const FORMATO:Record<string,string>={historia:'Historia',publicacion:'Publicación',carrusel:'Carrusel',reel:'Reel'};
const RED:Record<string,string>={instagram:'Instagram',facebook:'Facebook',tiktok:'TikTok',whatsapp:'Estado de WhatsApp'};
const ESTADO:Record<string,[string,string]>={por_aprobar:['Por aprobar','bg-amber-100 text-amber-800'],aprobada:['Programada','bg-sky-100 text-sky-800'],publicando:['Publicando…','bg-sky-100 text-sky-800'],
 publicada:['Publicada','bg-emerald-100 text-emerald-800'],error:['Con error','bg-red-100 text-red-700'],descartada:['Descartada','bg-gray-100 text-gray-500']};
const VISTAS:[string,string,string[]][]=[['aprobar','Por aprobar',['por_aprobar']],['programadas','Programadas',['aprobada','publicando']],['publicadas','Publicadas',['publicada']],['error','Con error',['error']],['descartadas','Descartadas',['descartada']]];
const EJEMPLOS=['Carrusel de 5 vestidos de XV en tonos rosa, con la promoción vigente','Historia de un vestido de gala rojo para Bogotá','Publicación de vestido de novia, estilo elegante, sin precio','Reel con el video más reciente de la biblioteca'];
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
/** ISO → value for <input type="datetime-local"> in Bogotá time. */
const local=(iso:string|null)=>iso?new Date(new Date(iso).getTime()-5*3600000).toISOString().slice(0,16):'';
const verFecha=(iso:string|null)=>iso?new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'lo antes posible';

async function api(body:Record<string,unknown>){
 const {data}=await supabase.auth.getSession();
 const r=await fetch('/api/marketing/estudio',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session?.access_token||''}`},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo completar.');return d;
}
/** Photos go up as JPEG (Instagram only accepts JPEG), at most 1440 px on the long side. */
async function toJpeg(f:File):Promise<Blob>{
 const img=await createImageBitmap(f),k=Math.min(1,1440/Math.max(img.width,img.height));
 const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
 c.getContext('2d')!.drawImage(img,0,0,c.width,c.height);
 return await new Promise<Blob>((ok,ko)=>c.toBlob(b=>b?ok(b):ko(Error('No se pudo convertir la foto.')),'image/jpeg',0.9));
}

/** Marketing › Estudio de contenido: pieces made by the AI with the real inventory and the library, approved by administration and published on Instagram and Facebook. */
export default function EstudioContenidoPage(){
 return <SupplierShell activePage="estudio_contenido" crumb="Marketing / Estudio de contenido" title="Estudio de contenido" icon={<Clapperboard/>}
  description="Sube tu foto o video, escribe el texto y publica en Instagram, Facebook y TikTok con un toque, como en Instagram. Después, «Promocionar» lo pauta en Meta con botón al WhatsApp. La IA y las reglas automáticas siguen en sus pestañas, si las quieres.">
  {()=><Estudio/>}
 </SupplierShell>;
}

function Estudio(){
 const [kit,setKit]=useState<Kit|null>(null);
 const [tab,setTab]=useState<'publicar'|'piezas'|'nueva'|'reglas'|'biblioteca'|'marca'>('publicar'),[reglas,setReglas]=useState<Regla[]>([]),[vista,setVista]=useState('aprobar');
 const [resultados,setResultados]=useState<Record<string,Resultado>>({}),[piezas,setPiezas]=useState<Pieza[]|null>(null),[lib,setLib]=useState<Lib[]>([]),[sedes,setSedes]=useState<Sede[]>([]),[admin,setAdmin]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState('');
 const load=useCallback(async()=>{
  const [{data:p,error:e},{data:l},{data:s},{data:a},{data:rg}]=await Promise.all([
   supabase.from('contenido_piezas').select('id,formato,redes,sede_id,orden,texto,idea,medios,programada_at,estado,resultado,error,created_at,codigo,metricas,metricas_at,anuncio').order('created_at',{ascending:false}).limit(150),
   supabase.from('contenido_biblioteca').select('id,url,tipo,titulo,etiquetas,sede_id,tiene_clienta,autorizada').eq('archivado',false).order('created_at',{ascending:false}).limit(300),
   supabase.from('sedes').select('id,nombre').order('nombre'),
   supabase.rpc('es_admin'),
   supabase.from('contenido_reglas').select('id,nombre,activa,disparador,dias,hora,cantidad,formato,redes,sede_id,orden').order('created_at'),
  ]);
  setReglas(((rg||[]) as Regla[]).map(r=>({...r,hora:String(r.hora).slice(0,5)})));
  void supabase.from('contenido_marca').select('logo_url,color_principal,color_secundario,color_texto,fuente_titulo,fuente_texto,usuario_instagram,frase').eq('id','principal').maybeSingle().then(({data:k})=>setKit((k as Kit)||null));
  void supabase.rpc('contenido_resultados',{p_dias:60}).then(({data:rs})=>setResultados(Object.fromEntries(((rs||[]) as Resultado[]).map(r=>[r.pieza_id,r]))));
  if(e)setError(e.message);else setPiezas((p||[]) as Pieza[]);
  setLib((l||[]) as Lib[]);setSedes((s||[]) as Sede[]);setAdmin(a===true);
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const run=async(key:string,body:Record<string,unknown>,ok?:()=>void)=>{setBusy(key);setError('');try{await api(body);ok?.();await load();}catch(e){setError(e instanceof Error?e.message:'Error');}setBusy('');};
 const sede=(id:string|null)=>sedes.find(s=>s.id===id)?.nombre||'Todas las sedes';
 const cuenta=(estados:string[])=>(piezas||[]).filter(p=>estados.includes(p.estado)).length;
 return <div className="space-y-4">
  <div className="flex gap-2 flex-wrap">
   {([['publicar','＋ Publicar'],['piezas','Piezas'],['nueva','Crear con IA'],['reglas',`Reglas · ${reglas.filter(r=>r.activa).length}`],['biblioteca',`Biblioteca · ${lib.length}`],['marca','Kit de marca']] as const).map(([k,l])=><button key={k} type="button" onClick={()=>setTab(k)} className={`px-4 py-2 rounded-xl text-sm font-black ${tab===k?'bg-rose-600 text-white':'bg-white border'}`}>{l}</button>)}
  </div>
  {error&&<p className="text-red-600 font-bold text-sm">{error}</p>}
  {tab==='publicar'&&<Publicar sedes={sedes} piezas={piezas} resultados={resultados} admin={admin} busy={busy} run={run} setError={setError}/>}
  {tab==='nueva'&&<Nueva sedes={sedes} busy={busy} onCrear={body=>run('crear',{accion:'crear',...body},()=>{setTab('piezas');setVista('aprobar');})}/>}
  {tab==='reglas'&&<Reglas reglas={reglas} sedes={sedes} admin={admin} busy={busy} run={run}/>}
  {tab==='marca'&&kit&&<Marca kit={kit} admin={admin} muestra={lib.find(l=>l.tipo==='imagen')?.url||null} busy={busy} run={run} setError={setError}/>}
  {tab==='biblioteca'&&<Biblioteca lib={lib} sedes={sedes} sede={sede} onChange={load} setError={setError} run={run} busy={busy}/>}
  {tab==='piezas'&&<>
   <div className="flex gap-2 flex-wrap">{VISTAS.map(([k,l,e])=><button key={k} type="button" onClick={()=>setVista(k)} className={`px-3 py-1.5 rounded-xl text-xs font-black ${vista===k?'bg-gray-900 text-white':'bg-white border'}`}>{l} · {cuenta(e)}</button>)}</div>
   {admin&&vista==='publicadas'&&<ImportarIG sedes={sedes} busy={busy} run={run}/>}
   {!piezas?<p className="text-gray-400 font-bold">Cargando…</p>:
   (()=>{const lista=piezas.filter(p=>VISTAS.find(v=>v[0]===vista)![2].includes(p.estado));
    return !lista.length?<p className="text-sm text-gray-500">No hay piezas aquí. Usa «Crear con IA» para pedir una.</p>:
    <div className="grid gap-4 lg:grid-cols-2">{lista.map(p=><Tarjeta key={`${p.id}:${p.estado}:${p.texto}:${p.programada_at}`} p={p} res={resultados[p.id]} kit={kit} admin={admin} sede={sede(p.sede_id)} sedes={sedes} busy={busy} run={run} setError={setError}/>)}</div>;})()}
  </>}
 </div>;
}

const TIPOS:[string,string,string][]=[['post','Post','Foto o carrusel (hasta 10)'],['reel','Reel','Un video'],['historia','Historia','Una foto o un video']];
/** «＋ Publicar» (owner's order 30/12/2026): like posting on Instagram. Choose the format, upload, write (or ask the AI), choose the networks
 *  and publish now or at a time. Each publication below has «Promocionar» (ad with button to WhatsApp) and its results. */
function Publicar({sedes,piezas,resultados,admin,busy,run,setError}:{sedes:Sede[];piezas:Pieza[]|null;resultados:Record<string,Resultado>;admin:boolean;busy:string;run:(k:string,b:Record<string,unknown>,ok?:()=>void)=>Promise<void>;setError:(e:string)=>void}){
 const vacio={tipo:'post',texto:'',redes:['instagram','facebook'] as string[],sede_id:'',cuando:'ahora',fecha:'',nota:''};
 const [f,setF]=useState(vacio),[files,setFiles]=useState<File[]>([]),[subiendo,setSubiendo]=useState(''),[ia,setIa]=useState(false);
 const urls=useMemo(()=>files.map(x=>URL.createObjectURL(x)),[files]);
 useEffect(()=>()=>urls.forEach(u=>URL.revokeObjectURL(u)),[urls]);
 const max=f.tipo==='post'?10:1,acepta=f.tipo==='reel'?'video/mp4,video/quicktime':f.tipo==='historia'?'image/*,video/mp4,video/quicktime':'image/*';
 const error=!files.length?'Sube tu foto o video.':f.tipo==='reel'&&!files[0].type.startsWith('video/')?'El reel lleva un video.':!f.redes.length?'Marca al menos una red.':f.cuando==='programar'&&!f.fecha?'Elige el día y la hora.':'';
 const toggle=(r:string)=>setF({...f,redes:f.redes.includes(r)?f.redes.filter(x=>x!==r):[...f.redes,r]});
 const publicar=async()=>{
  setSubiendo('Subiendo…');
  try{
   const rutas:string[]=[];
   for(const file of files){
    const video=file.type.startsWith('video/'),blob=video?file:await toJpeg(file),tipo=video?(file.type==='video/quicktime'?'video/quicktime':'video/mp4'):'image/jpeg';
    const {ruta,token}=await api({accion:'subir',tipo});
    const {error:e}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,blob,{contentType:tipo});if(e)throw e;
    rutas.push(ruta);
   }
   setSubiendo('');
   await run('publicar_directo',{accion:'publicar_directo',tipo:f.tipo,rutas,texto:f.texto,redes:f.redes,sede_id:f.sede_id||null,programada_at:f.cuando==='programar'?f.fecha:null},()=>{setF(vacio);setFiles([]);});
  }catch(e){setError(e instanceof Error?e.message:'No se pudo subir.');setSubiendo('');}
 };
 const ayuda=async()=>{setIa(true);try{const d=await api({accion:'texto_ia',tipo:f.tipo,nota:f.nota,sede_id:f.sede_id||null});setF(x=>({...x,texto:(d as {texto?:string}).texto||x.texto}));}catch(e){setError(e instanceof Error?e.message:'La IA no respondió.');}setIa(false);};
 const mias=(piezas||[]).filter(p=>['publicada','publicando','aprobada','error'].includes(p.estado)).slice(0,12);
 const enviando=!!subiendo||busy==='publicar_directo';
 return <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_1fr]">
  <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4 h-fit">
   <p className="font-black text-gray-900 text-lg">Crear publicación</p>
   <div className="grid grid-cols-3 gap-2">{TIPOS.map(([k,l,d])=><button key={k} type="button" onClick={()=>{setF({...f,tipo:k});setFiles([]);}} className={`rounded-xl border p-2 text-left ${f.tipo===k?'border-rose-500 bg-rose-50':'border-gray-200'}`}><span className="block text-sm font-black">{l}</span><span className="block text-[10px] text-gray-500">{d}</span></button>)}</div>
   <label className="block rounded-2xl border-2 border-dashed border-gray-200 p-4 text-center cursor-pointer hover:border-rose-300">
    <input type="file" className="hidden" accept={acepta} multiple={max>1} onChange={e=>setFiles(Array.from(e.target.files||[]).slice(0,max))}/>
    {files.length?<div className={`mx-auto overflow-hidden rounded-xl bg-black ${f.tipo==='post'?'aspect-[4/5]':'aspect-[9/16] max-h-96'} flex snap-x overflow-x-auto`}>
     {files.map((x,i)=>x.type.startsWith('video/')?<video key={i} src={urls[i]} className="h-full w-full shrink-0 snap-center object-cover" controls muted/>:/* eslint-disable-next-line @next/next/no-img-element */<img key={i} src={urls[i]} alt="" className="h-full w-full shrink-0 snap-center object-cover"/>)}
    </div>:<span className="text-sm font-bold text-gray-500">📷 Toca para subir {f.tipo==='post'?'tus fotos':f.tipo==='reel'?'tu video':'tu foto o video'}</span>}
    {files.length>1&&<span className="mt-1 block text-[11px] text-gray-500">{files.length} fotos · desliza para verlas</span>}
   </label>
   <label className="block text-sm font-black text-gray-700">Texto
    <textarea className={`${input} mt-1 min-h-28`} value={f.texto} maxLength={2100} placeholder="Escribe lo que acompaña tu publicación…" onChange={e=>setF({...f,texto:e.target.value})}/></label>
   <div className="flex gap-2"><input className={input} value={f.nota} maxLength={300} placeholder="¿Qué muestra? (ej.: vestido rosa de XV, sede Bogotá)" onChange={e=>setF({...f,nota:e.target.value})}/>
    <button type="button" disabled={ia} onClick={()=>void ayuda()} className="shrink-0 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-black disabled:opacity-50">{ia?'Escribiendo…':'✨ Ayúdame'}</button></div>
   {f.tipo!=='historia'&&<p className="text-[11px] text-gray-500">Al final se agrega «Escríbenos al WhatsApp con el código P…» para medir cuántos chats, citas y contratos trae.</p>}
   <div className="flex gap-4 flex-wrap text-sm font-bold text-gray-700">{(['instagram','facebook','tiktok'] as const).map(k=><label key={k} className="flex items-center gap-2"><input type="checkbox" checked={f.redes.includes(k)} onChange={()=>toggle(k)}/>{RED[k]}</label>)}</div>
   <label className="block text-sm font-black text-gray-700">Sede<select className={`${input} mt-1`} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Todas las sedes</option>{sedes.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
   <div className="flex gap-2">{([['ahora','Publicar ahora'],['programar','Programar']] as const).map(([k,l])=><button key={k} type="button" onClick={()=>setF({...f,cuando:k})} className={`flex-1 rounded-xl border px-3 py-2 text-sm font-black ${f.cuando===k?'border-gray-900 bg-gray-900 text-white':'border-gray-200'}`}>{l}</button>)}</div>
   {f.cuando==='programar'&&<label className="block text-xs font-bold text-gray-600">Día y hora (Colombia)<input type="datetime-local" className={`${input} mt-1`} value={f.fecha} onChange={e=>setF({...f,fecha:e.target.value})}/></label>}
   <button type="button" disabled={!!error||enviando} onClick={()=>void publicar()} className="w-full py-3 rounded-xl bg-rose-600 text-white font-black disabled:opacity-40">{subiendo||(busy==='publicar_directo'?'Publicando…':f.cuando==='programar'?'Programar publicación':'Publicar')}</button>
   {error&&files.length>0&&<p className="text-xs font-bold text-amber-700">{error}</p>}
   <p className="text-[11px] text-gray-400">Instagram no permite por la app música de su biblioteca, stickers, encuestas ni enlaces en historias: si el reel lleva música, súbelo con la música incluida. En TikTok sale privado hasta que TikTok apruebe la cuenta.</p>
  </section>
  <section className="space-y-3">
   <p className="font-black text-gray-900">Tus publicaciones</p>
   {!piezas?<p className="text-gray-400 font-bold">Cargando…</p>:!mias.length?<p className="text-sm text-gray-500">Aún no hay publicaciones. Crea la primera a la izquierda.</p>:
   <div className="grid gap-3 sm:grid-cols-2">{mias.map(p=><article key={`${p.id}:${p.estado}`} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
    <div className="relative bg-gray-100 aspect-[4/5]">{p.medios[0]?.tipo==='video'?<video src={p.medios[0].url} className="h-full w-full object-cover" muted controls preload="metadata"/>:p.medios[0]?/* eslint-disable-next-line @next/next/no-img-element */<img src={p.medios[0].url} alt="" className="h-full w-full object-cover"/>:null}
     <span className={`absolute top-2 left-2 text-[11px] font-black px-2 py-1 rounded-full ${ESTADO[p.estado]?.[1]}`}>{ESTADO[p.estado]?.[0]||p.estado}</span>
     <span className="absolute top-2 right-2 bg-black/60 text-white text-[10px] font-black px-2 py-1 rounded-full">{FORMATO[p.formato]}</span></div>
    <div className="p-3 space-y-2">
     <p className="text-xs text-gray-500">{p.estado==='aprobada'?`Sale ${verFecha(p.programada_at)}`:verFecha(p.programada_at)} · {p.redes.map(r=>RED[r]).join(', ')}</p>
     {p.texto&&<p className="text-xs text-gray-700 line-clamp-3 whitespace-pre-wrap">{p.texto}</p>}
     {Object.entries(p.resultado||{}).length>0&&<p className="text-xs text-gray-600">{Object.entries(p.resultado).map(([red,r])=><span key={red} className="mr-3">{RED[red]}: {r.estado==='publicada'?<>✓ {r.enlace&&<a href={r.enlace} target="_blank" rel="noopener noreferrer" className="underline">ver</a>}</>:r.estado==='error'?<span className="text-red-700">error</span>:r.estado||'en proceso'}</span>)}</p>}
     {p.error&&<p className="text-xs font-bold text-red-700 bg-red-50 rounded-lg px-2 py-1">{p.error}</p>}
     {admin&&p.estado==='error'&&<button type="button" disabled={!!busy} onClick={()=>void run(`reintentar:${p.id}`,{accion:'reintentar',id:p.id})} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black disabled:opacity-40">Reintentar</button>}
     {p.estado==='publicada'&&<Medicion p={p} res={resultados[p.id]}/>}
     {p.estado==='publicada'&&p.formato!=='historia'&&(p.resultado?.instagram?.id||p.resultado?.facebook?.id||p.anuncio)&&<PromoRapida p={p} sedes={sedes} admin={admin} busy={busy} run={run}/>}
    </div>
   </article>)}</div>}
  </section>
 </div>;
}

/** «Promocionar» like Instagram: objective (messages on WhatsApp), audience (my store, several or all Colombia), daily budget and days. */
function PromoRapida({p,sedes,admin,busy,run}:{p:Pieza;sedes:Sede[];admin:boolean;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>}){
 const tope=admin?100000:12500;
 const [abierto,setAbierto]=useState(false),[donde,setDonde]=useState<'mi_sede'|'varias'|'colombia'>(p.sede_id?'mi_sede':'varias'),[varias,setVarias]=useState<string[]>([]),[presupuesto,setPresupuesto]=useState('12500'),[dias,setDias]=useState('7');
 if(p.anuncio)return <p className="text-xs font-bold text-indigo-700 bg-indigo-50 rounded-lg px-2 py-1">📣 {p.anuncio.activo?'Promocionada':'Anuncio en pausa'}{p.anuncio.lugar?` · ${p.anuncio.lugar}`:''} · ${p.anuncio.presupuesto.toLocaleString('es-CO')}/día · {p.anuncio.dias} días</p>;
 if(!abierto)return <button type="button" disabled={!!busy} onClick={()=>setAbierto(true)} className="w-full py-2 rounded-xl bg-indigo-600 text-white text-sm font-black">📣 Promocionar</button>;
 const sedesSel=donde==='mi_sede'?[p.sede_id!]:donde==='varias'?varias:[],valor=Number(presupuesto),n=Number(dias);
 const listo=valor>=5000&&valor<=tope&&n>=1&&n<=30&&(donde==='colombia'||sedesSel.length>0);
 const lugar=donde==='colombia'?'toda Colombia':sedes.filter(x=>sedesSel.includes(x.id)).map(x=>x.nombre).join(', ');
 const k=`promocionar:${p.id}`;
 return <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-3 text-xs">
  <p className="font-black text-indigo-900">Promocionar · objetivo: recibir mensajes en WhatsApp</p>
  <div className="space-y-1 font-bold text-gray-700">
   {p.sede_id&&<label className="flex items-center gap-2"><input type="radio" checked={donde==='mi_sede'} onChange={()=>setDonde('mi_sede')}/>Mi sede ({sedes.find(x=>x.id===p.sede_id)?.nombre}, 40 km)</label>}
   <label className="flex items-center gap-2"><input type="radio" checked={donde==='varias'} onChange={()=>setDonde('varias')}/>Varias sedes</label>
   {donde==='varias'&&<div className="ml-6 flex flex-wrap gap-x-3">{sedes.map(x=><label key={x.id} className="flex items-center gap-1 font-normal"><input type="checkbox" checked={varias.includes(x.id)} onChange={e=>setVarias(v=>e.target.checked?[...v,x.id]:v.filter(y=>y!==x.id))}/>{x.nombre}</label>)}</div>}
   <label className="flex items-center gap-2"><input type="radio" checked={donde==='colombia'} onChange={()=>setDonde('colombia')}/>Toda Colombia</label>
  </div>
  <div className="grid grid-cols-2 gap-2">
   <label className="block font-bold text-gray-600">Presupuesto diario<MoneyInput inputMode="numeric" className={`${input} mt-1`} value={presupuesto} onChange={e=>setPresupuesto(e.target.value.replace(/\D/g,''))}/></label>
   <label className="block font-bold text-gray-600">Días<select className={`${input} mt-1`} value={dias} onChange={e=>setDias(e.target.value)}>{['3','5','7','14','30'].map(d=><option key={d} value={d}>{d} días</option>)}</select></label>
  </div>
  <p className="text-gray-600">Mujeres de 18 a 55 años en {lugar||'…'}, con botón a WhatsApp. Gasto total máximo: <b>${(valor*n||0).toLocaleString('es-CO')}</b>{valor>tope?<span className="text-red-700 font-bold"> · el máximo es ${tope.toLocaleString('es-CO')} al día</span>:''}. Meta lo revisa y arranca en minutos u horas.</p>
  <div className="flex gap-2"><button type="button" disabled={!!busy||!listo} onClick={()=>{if(window.confirm(`¿Promocionar en ${lugar} con $${valor.toLocaleString('es-CO')} diarios por ${n} días (máximo $${(valor*n).toLocaleString('es-CO')})?`))void run(k,{accion:'promocionar',id:p.id,activar:true,publico:'abierto',audiencias:[],...(donde==='colombia'?{colombia:true}:{sedes:sedesSel}),radio:40,edad_min:18,edad_max:55,presupuesto:valor,dias:n});}} className="flex-1 py-2 rounded-lg bg-indigo-600 text-white font-black disabled:opacity-40">{busy===k?'Creando…':'Promocionar'}</button>
   <button type="button" onClick={()=>setAbierto(false)} className="px-3 py-2 rounded-lg border font-black text-gray-600">Cancelar</button></div>
 </div>;
}

function Nueva({sedes,busy,onCrear}:{sedes:Sede[];busy:string;onCrear:(b:Record<string,unknown>)=>void}){
 const [f,setF]=useState({orden:'',formato:'carrusel',redes:['instagram','facebook'] as string[],sede_id:'',programada_at:''});
 const toggle=(r:string)=>setF({...f,redes:f.redes.includes(r)?f.redes.filter(x=>x!==r):[...f.redes,r]});
 return <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4 max-w-3xl">
  <label className="block text-sm font-black text-gray-700">¿Qué quieres publicar?
   <textarea className={`${input} mt-1 min-h-28`} value={f.orden} maxLength={1000} placeholder="Ej: carrusel de 5 vestidos de XV rojos talla M de Bogotá, con la promoción del 20 %" onChange={e=>setF({...f,orden:e.target.value})}/></label>
  <div className="flex gap-2 flex-wrap">{EJEMPLOS.map(x=><button key={x} type="button" onClick={()=>setF({...f,orden:x})} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">{x}</button>)}</div>
  <div className="grid sm:grid-cols-3 gap-3">
   <label className="text-sm font-black text-gray-700">Formato<select className={`${input} mt-1`} value={f.formato} onChange={e=>setF({...f,formato:e.target.value})}>{Object.entries(FORMATO).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
   <label className="text-sm font-black text-gray-700">Sede<select className={`${input} mt-1`} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Todas</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   <label className="text-sm font-black text-gray-700">Publicar el (hora Colombia)<input type="datetime-local" className={`${input} mt-1`} value={f.programada_at} onChange={e=>setF({...f,programada_at:e.target.value})}/></label>
  </div>
  <div className="flex gap-4 flex-wrap text-sm font-bold text-gray-700">{Object.entries(RED).map(([k,l])=><label key={k} className="flex items-center gap-2"><input type="checkbox" checked={f.redes.includes(k)} onChange={()=>toggle(k)}/>{l}</label>)}</div>
  <p className="text-xs text-gray-500">La IA elige fotos reales del inventario (solo vestidos visibles en el catálogo) y de la biblioteca, y escribe el texto con los documentos de la marca y las promociones vigentes. La pieza queda «Por aprobar»: nada se publica sin aprobación de administración. Sin fecha, se publica apenas se apruebe.</p>
  <button type="button" disabled={!!busy||f.orden.trim().length<5||!f.redes.length} onClick={()=>onCrear(f)} className="px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy==='crear'?'La IA está creando…':'Crear con IA'}</button>
 </section>;
}

function Tarjeta({p,res,kit,admin,sede,sedes,busy,run,setError}:{p:Pieza;res?:Resultado;kit:Kit|null;sedes:Sede[];setError:(e:string)=>void;admin:boolean;sede:string;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>}){
 const [texto,setTexto]=useState(p.texto||''),[fecha,setFecha]=useState(local(p.programada_at));
 const editable=['por_aprobar','aprobada','error'].includes(p.estado),cambio=texto!==(p.texto||'')||fecha!==local(p.programada_at);
 const b=(k:string)=>busy===`${k}:${p.id}`;
 return <article className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
  <div className="flex justify-between gap-2 flex-wrap">
   <p className="font-black text-gray-900">{FORMATO[p.formato]} · {p.redes.map(r=>RED[r]).join(', ')}</p>
   <span className={`text-[11px] font-black px-2 py-1 rounded-full ${ESTADO[p.estado]?.[1]}`}>{ESTADO[p.estado]?.[0]||p.estado}</span>
  </div>
  <p className="text-xs text-gray-500">{sede} · publicar {verFecha(p.programada_at)}{p.codigo?` · código ${p.codigo}`:''}</p>
  {(p.estado==='publicada'||p.estado==='publicando')&&<Medicion p={p} res={res}/>}
  {admin&&p.estado==='publicada'&&p.formato!=='historia'&&(p.resultado?.instagram?.id||p.resultado?.facebook?.id||p.anuncio)&&<Promocion p={p} sedes={sedes} busy={busy} run={run}/>}
  {p.idea&&<p className="text-xs text-gray-600 italic">{p.idea}</p>}
  <div className="flex gap-2 overflow-x-auto pb-1">{p.medios.map(m=><div key={m.url} className="relative shrink-0">
   {m.tipo==='video'?<video src={m.url} className="h-40 rounded-xl" controls preload="metadata"/>:/* eslint-disable-next-line @next/next/no-img-element */<img src={m.url} alt={m.nota||''} className="h-40 rounded-xl object-cover"/>}
   {m.nota&&<span className="absolute bottom-1 left-1 bg-black/60 text-white text-[10px] font-bold px-1.5 rounded">{m.nota}</span>}
   {editable&&p.medios.length>1&&<button type="button" title="Quitar" onClick={()=>void run(`quitar:${p.id}`,{accion:'editar',id:p.id,quitar_medios:[m.url]})} className="absolute top-1 right-1 bg-white/90 rounded-full w-6 h-6 text-xs font-black">✕</button>}
   {p.redes.includes('whatsapp')&&<a href={m.url} download target="_blank" rel="noopener noreferrer" className="absolute top-1 left-1 bg-white/90 rounded-lg px-1.5 text-[10px] font-black">Descargar</a>}
  </div>)}{!p.medios.length&&<p className="text-xs text-red-600 font-bold">Sin fotos ni videos.</p>}</div>
  {editable?<textarea className={`${input} min-h-28`} value={texto} maxLength={2200} onChange={e=>setTexto(e.target.value)}/>:<p className="text-sm text-gray-700 whitespace-pre-wrap">{p.texto}</p>}
  {editable&&kit&&p.formato==='reel'&&(p.medios.filter(m=>m.tipo==='imagen').length>=2||!!p.medios[0]?.fotos)&&<ReelFotos p={p} kit={kit} busy={busy} run={run} setError={setError}/>}
  {editable&&kit&&p.medios.some(m=>m.tipo==='video'&&!m.fotos)&&<Reel p={p} kit={kit} busy={busy} run={run} setError={setError}/>}
  {editable&&kit&&p.medios.some(m=>m.tipo==='imagen')&&<Disenos p={p} kit={kit} busy={busy} run={run} setError={setError}/>}
  {editable&&<label className="block text-xs font-bold text-gray-600">Publicar el (hora Colombia)<input type="datetime-local" className={`${input} mt-1`} value={fecha} onChange={e=>setFecha(e.target.value)}/></label>}
  {p.error&&<p className="text-xs font-bold text-red-700 bg-red-50 rounded-lg px-2 py-1">{p.error}</p>}
  {Object.entries(p.resultado||{}).length>0&&<p className="text-xs text-gray-600">{Object.entries(p.resultado).map(([red,r])=><span key={red} className="mr-3">{RED[red]}: {r.estado==='manual'?'subir a mano':r.estado==='publicada'?<>✓ {r.enlace&&<a href={r.enlace} target="_blank" rel="noopener noreferrer" className="underline">ver</a>}</>:r.estado||'en proceso'}</span>)}</p>}
  {p.redes.includes('whatsapp')&&p.texto&&<button type="button" onClick={()=>void navigator.clipboard.writeText(p.texto||'')} className="text-xs font-black text-emerald-700 underline">Copiar texto para el estado de WhatsApp</button>}
  {editable&&<div className="flex gap-2 flex-wrap pt-1">
   {cambio&&<button type="button" disabled={!!busy} onClick={()=>void run(`guardar:${p.id}`,{accion:'editar',id:p.id,texto,programada_at:fecha})} className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-black disabled:opacity-40">{b('guardar')?'Guardando…':'Guardar cambios'}</button>}
   {admin&&!cambio&&p.estado==='por_aprobar'&&<button type="button" disabled={!!busy||!p.medios.length} onClick={()=>void run(`aprobar:${p.id}`,{accion:'aprobar',id:p.id})} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black disabled:opacity-40">{b('aprobar')?'Aprobando…':p.programada_at?'Aprobar y programar':'Aprobar y publicar'}</button>}
   {admin&&!cambio&&(p.estado==='por_aprobar'||p.estado==='aprobada')&&<button type="button" disabled={!!busy||!p.medios.length} onClick={()=>{if(window.confirm('¿Publicar ahora en las redes elegidas?'))void run(`publicar_ya:${p.id}`,{accion:'publicar_ya',id:p.id});}} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black disabled:opacity-40">{b('publicar_ya')?'Publicando…':'Publicar ya'}</button>}
   {admin&&!cambio&&p.estado==='error'&&<button type="button" disabled={!!busy} onClick={()=>void run(`reintentar:${p.id}`,{accion:'reintentar',id:p.id})} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black disabled:opacity-40">{b('reintentar')?'Reintentando…':'Reintentar'}</button>}
   <button type="button" disabled={!!busy} onClick={()=>{if(window.confirm('¿Descartar esta pieza?'))void run(`descartar:${p.id}`,{accion:'descartar',id:p.id});}} className="px-3 py-1.5 rounded-lg border text-xs font-black text-gray-600">Descartar</button>
   {!admin&&p.estado==='por_aprobar'&&<span className="text-xs text-gray-500 self-center">Espera aprobación de administración.</span>}
  </div>}
 </article>;
}

function Biblioteca({lib,sedes,sede,onChange,setError,run,busy}:{lib:Lib[];sedes:Sede[];sede:(id:string|null)=>string;onChange:()=>Promise<void>;setError:(s:string)=>void;run:(k:string,b:Record<string,unknown>)=>Promise<void>;busy:string}){
 const [f,setF]=useState({titulo:'',etiquetas:'',sede_id:'',tiene_clienta:false,autorizada:false}),[files,setFiles]=useState<File[]>([]),[subiendo,setSubiendo]=useState('');
 const subir=async()=>{
  setError('');
  try{for(const [i,file] of files.entries()){
   setSubiendo(`Subiendo ${i+1} de ${files.length}…`);
   const video=file.type.startsWith('video/');
   if(video&&file.size>100*1024*1024)throw Error(`«${file.name}» pesa más de 100 MB.`);
   const blob=video?file:await toJpeg(file),tipo=video?(file.type==='video/quicktime'?'video/quicktime':'video/mp4'):'image/jpeg';
   const {ruta,token}=await api({accion:'subir',tipo});
   const {error}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,blob,{contentType:tipo});
   if(error)throw error;
   await api({accion:'registrar',ruta,titulo:f.titulo||file.name.replace(/\.[^.]+$/,''),etiquetas:f.etiquetas.split(','),sede_id:f.sede_id||null,tiene_clienta:f.tiene_clienta,autorizada:f.autorizada});
  }setFiles([]);setF({...f,titulo:''});await onChange();}catch(e){setError(e instanceof Error?e.message:'No se pudo subir.');}
  setSubiendo('');
 };
 return <div className="space-y-4">
  <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3 max-w-3xl">
   <p className="font-black text-gray-900">Subir fotos y videos</p>
   <p className="text-xs text-gray-500">Eventos, tienda, detrás de cámaras o material de aliados. Las fotos se convierten a JPG; videos MP4 o MOV de hasta 100 MB. Las etiquetas ayudan a la IA a elegir.</p>
   <input type="file" multiple accept="image/*,video/mp4,video/quicktime" onChange={e=>setFiles([...(e.target.files||[])])} className="text-sm"/>
   <div className="grid sm:grid-cols-3 gap-3">
    <input className={input} placeholder="Título (opcional)" value={f.titulo} onChange={e=>setF({...f,titulo:e.target.value})}/>
    <input className={input} placeholder="Etiquetas: xv, rosa, evento…" value={f.etiquetas} onChange={e=>setF({...f,etiquetas:e.target.value})}/>
    <select className={input} value={f.sede_id} onChange={e=>setF({...f,sede_id:e.target.value})}><option value="">Todas las sedes</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
   </div>
   <label className="flex gap-2 items-center text-sm font-bold text-gray-700"><input type="checkbox" checked={f.tiene_clienta} onChange={e=>setF({...f,tiene_clienta:e.target.checked,autorizada:e.target.checked&&f.autorizada})}/>Aparece una clienta</label>
   {f.tiene_clienta&&<label className="flex gap-2 items-center text-sm font-bold text-gray-700"><input type="checkbox" checked={f.autorizada} onChange={e=>setF({...f,autorizada:e.target.checked})}/>Tiene autorización de uso de imagen (si es menor, de su representante)</label>}
   <button type="button" disabled={!files.length||!!subiendo} onClick={()=>void subir()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{subiendo||`Subir ${files.length||''}`}</button>
  </section>
  {!lib.length?<p className="text-sm text-gray-500">La biblioteca está vacía. Mientras tanto la IA usa las fotos del inventario.</p>:
  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">{lib.map(x=><div key={x.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
   {x.tipo==='video'?<video src={x.url} className="w-full h-36 object-cover" preload="metadata" controls/>:/* eslint-disable-next-line @next/next/no-img-element */<img src={x.url} alt={x.titulo||''} className="w-full h-36 object-cover"/>}
   <div className="p-2 space-y-0.5"><p className="text-xs font-black truncate">{x.titulo||'Sin título'}</p>
    <p className="text-[10px] text-gray-500 truncate">{sede(x.sede_id)}{x.etiquetas.length?` · ${x.etiquetas.join(', ')}`:''}</p>
    {x.tiene_clienta&&<p className={`text-[10px] font-black ${x.autorizada?'text-emerald-700':'text-red-600'}`}>{x.autorizada?'Clienta autorizada':'Clienta sin autorización: la IA no la usa'}</p>}
    <button type="button" disabled={!!busy} onClick={()=>{if(window.confirm('¿Quitar de la biblioteca?'))void run(`archivar:${x.id}`,{accion:'archivar',id:x.id});}} className="text-[10px] font-black text-gray-400 underline">Quitar</button></div>
  </div>)}</div>}
 </div>;
}

const NUEVA_REGLA:Regla={nombre:'',activa:true,disparador:'calendario',dias:[1,3,5],hora:'10:00',cantidad:1,formato:'historia',redes:['instagram','facebook'],sede_id:null,orden:''};
const EJEMPLOS_REGLA:[string,Partial<Regla>][]=[
 ['3 historias de XV lunes, miércoles y viernes',{nombre:'Historias de XV',dias:[1,3,5],cantidad:3,formato:'historia',orden:'Historia de un vestido de XV años distinto cada vez, con la promoción vigente si aplica.'}],
 ['Carrusel de gala los sábados',{nombre:'Carrusel de gala',dias:[6],cantidad:1,formato:'carrusel',orden:'Carrusel de 5 vestidos de gala variados en colores, invitando a agendar cita.'}],
 ['Vestido nuevo: publicación el mismo día',{nombre:'Vestido nuevo',disparador:'vestido_nuevo',cantidad:1,formato:'publicacion',orden:'Publicación presentando el vestido nuevo del inventario, sin precio, invitando a agendar cita para probárselo.'}],
];

/** Rules: the ERP creates these pieces each morning by itself (calendar) or when a dress enters the inventory; they wait for approval. */
function Reglas({reglas,sedes,admin,busy,run}:{reglas:Regla[];sedes:Sede[];admin:boolean;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>}){
 const [edit,setEdit]=useState<Regla|null>(null);
 const sede=(id:string|null)=>sedes.find(s=>s.id===id)?.nombre||'Todas las sedes';
 const toggle=<T,>(arr:T[],v:T)=>arr.includes(v)?arr.filter(x=>x!==v):[...arr,v];
 return <div className="space-y-4">
  <p className="text-sm text-gray-600 max-w-3xl">Cada mañana (5 a 9 a. m.) el ERP crea las piezas de las reglas activas y las programa a la hora de la regla. Todas quedan «Por aprobar»: nada se publica sin tu aprobación. No repite vestidos usados en las últimas 2 semanas.</p>
  {admin&&!edit&&<div className="flex gap-2 flex-wrap"><button type="button" onClick={()=>setEdit(NUEVA_REGLA)} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black">Nueva regla</button>
   {EJEMPLOS_REGLA.map(([l,r])=><button key={l} type="button" onClick={()=>setEdit({...NUEVA_REGLA,...r})} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">{l}</button>)}</div>}
  {edit&&<section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3 max-w-3xl">
   <div className="grid sm:grid-cols-2 gap-3">
    <label className="text-sm font-black text-gray-700">Nombre<input className={`${input} mt-1`} value={edit.nombre} onChange={e=>setEdit({...edit,nombre:e.target.value})}/></label>
    <label className="text-sm font-black text-gray-700">Cuándo<select className={`${input} mt-1`} value={edit.disparador} onChange={e=>setEdit({...edit,disparador:e.target.value as Regla['disparador']})}><option value="calendario">Días fijos de la semana</option><option value="vestido_nuevo">Cada vestido nuevo del inventario</option></select></label>
   </div>
   {edit.disparador==='calendario'&&<div className="flex gap-2 flex-wrap">{DIAS.map((d,i)=><button key={d} type="button" onClick={()=>setEdit({...edit,dias:toggle(edit.dias,i)})} className={`px-3 py-1.5 rounded-lg text-xs font-black ${edit.dias.includes(i)?'bg-gray-900 text-white':'bg-white border'}`}>{d}</button>)}</div>}
   <div className="grid sm:grid-cols-4 gap-3">
    <label className="text-sm font-black text-gray-700">Hora<input type="time" className={`${input} mt-1`} value={edit.hora} onChange={e=>setEdit({...edit,hora:e.target.value})}/></label>
    {edit.disparador==='calendario'&&<label className="text-sm font-black text-gray-700">Piezas por día<input type="number" min={1} max={5} className={`${input} mt-1`} value={edit.cantidad} onChange={e=>setEdit({...edit,cantidad:Number(e.target.value)})}/></label>}
    <label className="text-sm font-black text-gray-700">Formato<select className={`${input} mt-1`} value={edit.formato} onChange={e=>setEdit({...edit,formato:e.target.value})}>{Object.entries(FORMATO).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    <label className="text-sm font-black text-gray-700">Sede<select className={`${input} mt-1`} value={edit.sede_id||''} onChange={e=>setEdit({...edit,sede_id:e.target.value||null})}><option value="">Todas</option>{sedes.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
   </div>
   <div className="flex gap-4 flex-wrap text-sm font-bold text-gray-700">{Object.entries(RED).map(([k,l])=><label key={k} className="flex items-center gap-2"><input type="checkbox" checked={edit.redes.includes(k)} onChange={()=>setEdit({...edit,redes:toggle(edit.redes,k)})}/>{l}</label>)}</div>
   <label className="block text-sm font-black text-gray-700">Orden para la IA<textarea className={`${input} mt-1 min-h-24`} value={edit.orden} maxLength={1000} onChange={e=>setEdit({...edit,orden:e.target.value})}/></label>
   <div className="flex gap-2"><button type="button" disabled={!!busy} onClick={()=>void run('regla',{accion:'regla_guardar',regla:edit}).then(()=>setEdit(null))} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy==='regla'?'Guardando…':'Guardar regla'}</button>
    <button type="button" onClick={()=>setEdit(null)} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-600">Cancelar</button></div>
  </section>}
  {!reglas.length?<p className="text-sm text-gray-500">Aún no hay reglas.</p>:<div className="grid gap-3 md:grid-cols-2">{reglas.map(r=><article key={r.id} className={`bg-white rounded-2xl border p-4 space-y-1 ${r.activa?'border-gray-100':'border-dashed border-gray-200 opacity-60'}`}>
   <div className="flex justify-between gap-2"><p className="font-black text-gray-900">{r.nombre}</p><span className="text-[11px] font-black text-gray-400">{r.activa?'Activa':'Pausada'}</span></div>
   <p className="text-xs text-gray-600">{r.disparador==='vestido_nuevo'?'Cada vestido nuevo':`${r.dias.map(d=>DIAS[d]).join(', ')} · ${r.cantidad} por día`} · {r.hora} · {FORMATO[r.formato]} · {r.redes.map(x=>RED[x]).join(', ')} · {sede(r.sede_id)}</p>
   <p className="text-xs text-gray-500 italic">{r.orden}</p>
   {admin&&<div className="flex gap-2 pt-1"><button type="button" onClick={()=>setEdit(r)} className="px-3 py-1.5 rounded-lg border text-xs font-black">Editar</button>
    <button type="button" disabled={!!busy} onClick={()=>void run(`activa:${r.id}`,{accion:'regla_activa',id:r.id,activa:!r.activa})} className="px-3 py-1.5 rounded-lg border text-xs font-black">{r.activa?'Pausar':'Activar'}</button></div>}
  </article>)}</div>}
 </div>;
}

/** Results of a published piece: reach and interactions (Instagram/Facebook, updated each morning) and chats, visits and contracts
 *  from customers who mentioned its code on WhatsApp. */
function Medicion({p,res}:{p:Pieza;res?:Resultado}){
 const n=(v:unknown)=>Number(v||0).toLocaleString('es-CO');
 const redes=Object.entries(p.metricas||{});
 return <div className="rounded-xl bg-gray-50 p-3 text-xs space-y-1">
  {redes.length?redes.map(([red,m])=><p key={red}><b>{RED[red]||red}:</b> {m.error?<span className="text-amber-700">sin métricas ({String(m.error)})</span>:<>alcance {n(m.alcance)} · {red==='facebook'?`reacciones ${n(m.reacciones)}`:`interacciones ${n(m.interacciones)}`} · comentarios {n(m.comentarios)} · compartidos {n(m.compartidos)}{m.guardados!==undefined?` · guardados ${n(m.guardados)}`:''}</>}</p>)
   :<p className="text-gray-500">Las métricas de alcance llegan al día siguiente de publicar.</p>}
  <p><b>Resultados (código {p.codigo||'—'}):</b> {n(res?.chats)} chats · {n(res?.citas)} citas · {n(res?.asistieron)} asistieron · {n(res?.contratos)} contratos{res?.valor?` · $${n(res.valor)}`:''}</p>
 </div>;
}

/** A post published straight on Instagram: paste its link and it joins «Publicadas» with its own code, ready for «Promocionar». */
function ImportarIG({sedes,busy,run}:{sedes:Sede[];busy:string;run:(k:string,b:Record<string,unknown>,ok?:()=>void)=>Promise<void>}){
 const [enlace,setEnlace]=useState(''),[sede,setSede]=useState('');
 return <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2 text-xs">
  <p className="font-black text-indigo-900">Promocionar una publicación de Instagram</p>
  <p className="text-gray-500">Pega el enlace de un reel o publicación que se subió directo en Instagram y, si quieres, la sede. Aparece abajo en Publicadas con el botón «Promocionar con anuncio a WhatsApp».</p>
  <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
   <input className={input} value={enlace} onChange={e=>setEnlace(e.target.value)} placeholder="https://www.instagram.com/reel/…"/>
   <select className={input} value={sede} onChange={e=>setSede(e.target.value)}><option value="">Sede (opcional)</option>{sedes.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
   <button type="button" disabled={!!busy||!/instagram\.com\//.test(enlace)} onClick={()=>void run('importar_ig',{accion:'importar_ig',enlace:enlace.trim(),sede_id:sede},()=>{setEnlace('');setSede('');})} className="px-3 py-2 rounded-lg bg-indigo-600 text-white font-black disabled:opacity-50">{busy==='importar_ig'?'Buscando…':'Traer'}</button>
  </div>
 </div>;
}

const PUBLICO:Record<string,string>={similar:'Parecidas a clientas que alquilaron (1%)',clientas:'Clientas que alquilaron (180 días)',abierto:'Abierto en la ciudad'};
/** Anuncios fase 3: promote a published piece as a WhatsApp ad. It is created paused; it starts when administration activates it in
 *  WhatsApp › Anuncios › Portafolio (with the caps of Configuración). */
function Promocion({p,sedes,busy,run}:{p:Pieza;sedes:Sede[];busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>}){
 const [abierto,setAbierto]=useState(false),[presupuesto,setPresupuesto]=useState('10000'),[dias,setDias]=useState('7'),[publicos,setPublicos]=useState<string[]>(['similar']);
 const [donde,setDonde]=useState<string[]>(p.sede_id?[p.sede_id]:[]),[colombia,setColombia]=useState(false),[radio,setRadio]=useState('40'),[edadMin,setEdadMin]=useState('18'),[edadMax,setEdadMax]=useState('55');
 const [audiencias,setAudiencias]=useState<{id:string;nombre:string}[]>([]),[aviso,setAviso]=useState('');
 useEffect(()=>{if(!abierto||audiencias.length)return;api({accion:'audiencias'}).then(d=>setAudiencias((d as {audiencias?:{id:string;nombre:string}[]}).audiencias||[])).catch(e=>setAviso(e instanceof Error?e.message:'No cargaron los públicos guardados.'));},[abierto,audiencias.length]);
 if(p.anuncio)return <p className="text-xs font-bold text-indigo-700 bg-indigo-50 rounded-lg px-2 py-1">{p.anuncio.activo?'Anuncio creado y activado':'Anuncio creado en pausa'} · {p.anuncio.publico.split(' + ').map(x=>PUBLICO[x]||x).join(' + ')}{p.anuncio.lugar?` · ${p.anuncio.lugar}`:''}{p.anuncio.activo?' · ACTIVO':''} · ${p.anuncio.presupuesto.toLocaleString('es-CO')}/día · {p.anuncio.dias} días. Actívalo en WhatsApp › Anuncios › Portafolio.</p>;
 if(!abierto)return <button type="button" disabled={!!busy} onClick={()=>setAbierto(true)} className="text-xs font-black text-indigo-700 underline">Promocionar con anuncio a WhatsApp</button>;
 const k=`promocionar:${p.id}`,elegidas=audiencias.filter(a=>publicos.includes(a.id)),base=publicos.find(x=>x==='similar'||x==='clientas')||'abierto';
 const marcar=(id:string,on:boolean)=>setPublicos(l=>on?[...l.filter(x=>x!==id),id]:l.filter(x=>x!==id));
 const todas=!colombia&&sedes.length>1&&donde.length===sedes.length;
 const lugar=colombia?'toda Colombia':todas?'todas las sedes':sedes.filter(x=>donde.includes(x.id)).map(x=>x.nombre).join(', ');
 const listo=!!Number(presupuesto)&&!!Number(dias)&&(colombia||donde.length>0)&&Number(edadMin)>=18&&Number(edadMax)>=Number(edadMin)&&Number(edadMax)<=65;
 return <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2 text-xs">
  <p className="font-black text-indigo-900">Promocionar esta pieza</p>
  <div className="font-bold text-gray-600">Ubicación
   <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1">
    <label className="flex items-center gap-1"><input type="checkbox" checked={todas} onChange={e=>{setColombia(false);setDonde(e.target.checked?sedes.map(x=>x.id):[]);}}/>Todas las sedes</label>
    {sedes.map(x=><label key={x.id} className="flex items-center gap-1"><input type="checkbox" checked={!colombia&&donde.includes(x.id)} onChange={e=>{setColombia(false);setDonde(d=>e.target.checked?[...d,x.id]:d.filter(y=>y!==x.id));}}/>{x.nombre}</label>)}
    <label className="flex items-center gap-1"><input type="checkbox" checked={colombia} onChange={e=>setColombia(e.target.checked)}/>Toda Colombia</label>
   </div>
  </div>
  <div className="grid grid-cols-3 gap-2">
   <label className="block font-bold text-gray-600">Radio<select className={`${input} mt-1`} value={radio} disabled={colombia} onChange={e=>setRadio(e.target.value)}>{['10','20','40','80'].map(r=><option key={r} value={r}>{r} km</option>)}</select></label>
   <label className="block font-bold text-gray-600">Edad desde<input inputMode="numeric" className={`${input} mt-1`} value={edadMin} onChange={e=>setEdadMin(e.target.value.replace(/\D/g,''))}/></label>
   <label className="block font-bold text-gray-600">hasta<input inputMode="numeric" className={`${input} mt-1`} value={edadMax} onChange={e=>setEdadMax(e.target.value.replace(/\D/g,''))}/></label>
  </div>
  <div className="font-bold text-gray-600">Públicos <span className="font-normal text-gray-400">(marca uno o varios; le llega a quien esté en cualquiera. Sin marcar = abierto en la ubicación)</span>
   <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border bg-white p-2 space-y-1">
    {(['similar','clientas'] as const).map(v=><label key={v} className="flex items-center gap-2 font-normal"><input type="checkbox" checked={publicos.includes(v)} onChange={e=>setPublicos(l=>e.target.checked?[...l.filter(x=>x!=='similar'&&x!=='clientas'),v]:l.filter(x=>x!==v))}/>{PUBLICO[v]}</label>)}
    {audiencias.length>0&&<p className="pt-1 text-[10px] uppercase tracking-widest text-gray-400">Públicos guardados en Meta</p>}
    {audiencias.map(a=><label key={a.id} className="flex items-center gap-2 font-normal"><input type="checkbox" checked={publicos.includes(a.id)} onChange={e=>marcar(a.id,e.target.checked)}/>{a.nombre}</label>)}
   </div>
  </div>
  {aviso&&<p className="text-amber-700">{aviso}</p>}
  <div className="grid grid-cols-2 gap-2">
   <label className="block font-bold text-gray-600">Presupuesto diario (COP)<MoneyInput inputMode="numeric" className={`${input} mt-1`} value={presupuesto} onChange={e=>setPresupuesto(e.target.value.replace(/\D/g,''))}/></label>
   <label className="block font-bold text-gray-600">Días<input inputMode="numeric" className={`${input} mt-1`} value={dias} onChange={e=>setDias(e.target.value.replace(/\D/g,''))}/></label>
  </div>
  <p className="text-gray-500">Mujeres de {edadMin||'?'} a {edadMax||'?'} años en {lugar||'…'}{colombia?'':` (${radio} km)`}, con botón a WhatsApp. «Crear anuncio en pausa» no gasta hasta que lo actives en el portafolio; «Crear y activar ya» empieza apenas Meta lo apruebe.</p>
  <div className="flex flex-wrap gap-2">{(['pausa','activar'] as const).map(modo=><button key={modo} type="button" disabled={!!busy||!listo} onClick={()=>{if(window.confirm(modo==='activar'?`¿Crear y ACTIVAR YA el anuncio en ${lugar} con $${Number(presupuesto).toLocaleString('es-CO')} diarios por ${dias} días? Empieza a gastar apenas Meta lo apruebe.`:`¿Crear el anuncio en pausa en ${lugar} con $${Number(presupuesto).toLocaleString('es-CO')} diarios por ${dias} días?`))void run(k,{accion:'promocionar',id:p.id,activar:modo==='activar',publico:base,audiencias:elegidas.map(a=>({id:a.id,nombre:a.nombre})),
    ...(colombia?{colombia:true}:{sedes:donde}),radio:Number(radio),edad_min:Number(edadMin),edad_max:Number(edadMax),presupuesto:Number(presupuesto),dias:Number(dias)});}} className={`px-3 py-1.5 rounded-lg font-black disabled:opacity-40 ${modo==='activar'?'bg-emerald-600 text-white':'bg-indigo-600 text-white'}`}>{busy===k?'Creando…':modo==='activar'?'Crear y activar ya':'Crear anuncio en pausa'}</button>)}
   <button type="button" onClick={()=>setAbierto(false)} className="px-3 py-1.5 rounded-lg border font-black text-gray-600">Cancelar</button></div>
 </div>;
}

/** Uploads a branded JPG (signed URL, straight to Storage) and swaps it into the piece. */
async function subirDiseno(p:Pieza,m:Medio,plantilla:string,kit:Kit){
 const blob=await disenar(m.original||m.url,plantilla,kit,{historia:p.formato==='historia',codigo:p.codigo,titulo:m.nota&&!/^[A-Z]?\d/.test(m.nota)?m.nota:null});
 const {ruta,token}=await api({accion:'subir',tipo:'image/jpeg'}) as {ruta:string;token:string};
 const {error}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,blob,{contentType:'image/jpeg'});if(error)throw error;
 return ruta;
}
/** Design templates of the brand kit applied to every photo of the piece (videos stay as they are). «Sin diseño» restores the originals. */
function Disenos({p,kit,busy,run,setError}:{p:Pieza;kit:Kit;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>;setError:(e:string)=>void}){
 const [trabajando,setTrabajando]=useState(false);
 const actual=p.medios.find(m=>m.tipo==='imagen')?.diseno||'';
 const aplicar=async(plantilla:string)=>{
  setTrabajando(true);setError('');
  try{
   const fotos=p.medios.filter(m=>m.tipo==='imagen'&&(plantilla||m.original)),bodies:Record<string,unknown>[]=[];
   for(const m of fotos)bodies.push(plantilla?{accion:'disenar',id:p.id,url:m.url,plantilla,ruta:await subirDiseno(p,m,plantilla,kit)}:{accion:'disenar',id:p.id,url:m.url,ruta:null});
   for(const [i,body] of bodies.entries()){if(i<bodies.length-1)await api(body);else await run(`disenar:${p.id}`,body);}
  }catch(e){setError(e instanceof Error?e.message:'No se pudo aplicar el diseño.');}
  finally{setTrabajando(false);}
 };
 return <div className="flex gap-2 flex-wrap items-center text-xs">
  <span className="font-bold text-gray-600">Diseño:</span>
  {Object.entries(PLANTILLAS).map(([k,l])=><button key={k} type="button" disabled={trabajando||!!busy} onClick={()=>void aplicar(k)} className={`px-2.5 py-1 rounded-lg font-black disabled:opacity-40 ${actual===k?'bg-gray-900 text-white':'bg-amber-50 text-amber-800'}`}>{l}</button>)}
  {actual&&<button type="button" disabled={trabajando||!!busy} onClick={()=>void aplicar('')} className="px-2.5 py-1 rounded-lg border font-black text-gray-600 disabled:opacity-40">Sin diseño</button>}
  {trabajando&&<span className="text-gray-500">Aplicando…</span>}
 </div>;
}

/** Kit de marca: logo (PNG with transparency), colors, fonts, Instagram user and phrase, with a live preview of the templates. */
function Marca({kit,admin,muestra,busy,run,setError}:{kit:Kit;admin:boolean;muestra:string|null;busy:string;run:(k:string,b:Record<string,unknown>,ok?:()=>void)=>Promise<void>;setError:(e:string)=>void}){
 const [f,setF]=useState(kit),[logo,setLogo]=useState<{ruta:string;url:string}|null>(null),[subiendo,setSubiendo]=useState(false),[vistas,setVistas]=useState<Record<string,string>>({});
 const kitVista=logo?{...f,logo_url:logo.url}:f;
 const subirLogo=async(file:File|undefined)=>{
  if(!file)return;if(file.type!=='image/png'){setError('El logo debe ser PNG (con fondo transparente).');return;}
  setSubiendo(true);setError('');
  try{const {ruta,token}=await api({accion:'marca_logo'}) as {ruta:string;token:string};
   const {error}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,file,{contentType:'image/png'});if(error)throw error;
   setLogo({ruta,url:supabase.storage.from('contenido_marketing').getPublicUrl(ruta).data.publicUrl});
  }catch(e){setError(e instanceof Error?e.message:'No se pudo subir el logo.');}finally{setSubiendo(false);}
 };
 const previsualizar=async()=>{
  if(!muestra){setError('Sube al menos una foto a la Biblioteca para ver la vista previa.');return;}
  setError('');const out:Record<string,string>={};
  try{for(const k of Object.keys(PLANTILLAS))out[k]=URL.createObjectURL(await disenar(muestra,k,kitVista,{historia:false,codigo:'P7K2QX',titulo:null}));setVistas(out);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo crear la vista previa.');}
 };
 const color=(k:'color_principal'|'color_secundario'|'color_texto',l:string)=><label className="text-sm font-black text-gray-700">{l}<input type="color" disabled={!admin} className="block mt-1 h-10 w-20 rounded" value={f[k]} onChange={e=>setF({...f,[k]:e.target.value})}/></label>;
 const fuente=(k:'fuente_titulo'|'fuente_texto',l:string)=><label className="text-sm font-black text-gray-700">{l}<select disabled={!admin} className={`${input} mt-1`} value={f[k]} onChange={e=>setF({...f,[k]:e.target.value})}>{FUENTES.map(x=><option key={x}>{x}</option>)}</select></label>;
 return <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4 max-w-3xl">
  <p className="text-sm text-gray-600">Lo que pongas aquí se usa en las plantillas de diseño de cada pieza («Diseño» en la tarjeta, antes de aprobar).{!admin&&' Solo administración lo edita.'}</p>
  <div className="flex items-center gap-4 flex-wrap">
   {/* eslint-disable-next-line @next/next/no-img-element */}
   {kitVista.logo_url?<img src={kitVista.logo_url} alt="Logo" className="h-20 rounded-xl p-2" style={{background:f.color_principal}}/>:<p className="text-sm font-bold text-amber-700">Falta el logo.</p>}
   {admin&&<label className="text-sm font-black text-gray-700">Logo (PNG con fondo transparente)<input type="file" accept="image/png" disabled={subiendo} className="block mt-1 text-xs" onChange={e=>void subirLogo(e.target.files?.[0])}/></label>}
  </div>
  <div className="flex gap-4 flex-wrap">{color('color_principal','Color principal')}{color('color_secundario','Color de acento')}{color('color_texto','Color del texto')}</div>
  <div className="grid sm:grid-cols-2 gap-3">{fuente('fuente_titulo','Tipografía de títulos')}{fuente('fuente_texto','Tipografía de textos')}</div>
  <div className="grid sm:grid-cols-2 gap-3">
   <label className="text-sm font-black text-gray-700">Usuario de Instagram<input disabled={!admin} className={`${input} mt-1`} maxLength={40} value={f.usuario_instagram||''} placeholder="ambarcouture" onChange={e=>setF({...f,usuario_instagram:e.target.value})}/></label>
   <label className="text-sm font-black text-gray-700">Frase de la marca<input disabled={!admin} className={`${input} mt-1`} maxLength={80} value={f.frase||''} placeholder="Tu momento, tu vestido" onChange={e=>setF({...f,frase:e.target.value})}/></label>
  </div>
  <div className="flex gap-2 flex-wrap">
   <button type="button" disabled={subiendo} onClick={()=>void previsualizar()} className="px-4 py-2 rounded-xl border text-sm font-black text-gray-700">Ver vista previa</button>
   {admin&&<button type="button" disabled={!!busy||subiendo} onClick={()=>void run('marca',{accion:'marca_guardar',...f,...(logo?{logo_ruta:logo.ruta}:{})},()=>setLogo(null))} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-black disabled:opacity-40">{busy==='marca'?'Guardando…':'Guardar kit de marca'}</button>}
  </div>
  {Object.keys(vistas).length>0&&<div className="grid grid-cols-3 gap-2">{Object.entries(vistas).map(([k,u])=><figure key={k} className="text-center text-xs font-bold text-gray-600">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={u} alt={PLANTILLAS[k]} className="rounded-xl w-full"/>{PLANTILLAS[k]}</figure>)}</div>}
 </section>;
}

/** Reels editados: cut, logo, opening phrase and WhatsApp code over the piece's video, recorded in the browser as MP4 (it replaces
 *  the video; «Sin edición» restores the original). Two taps: prepare, then record (phones need a tap to play the sound). */
function Reel({p,kit,busy,run,setError}:{p:Pieza;kit:Kit;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>;setError:(e:string)=>void}){
 const m=p.medios.find(x=>x.tipo==='video')!;
 const [abierto,setAbierto]=useState(false),[o,setO]=useState({inicio:'0',fin:'',logo:true,frase:kit.frase||'',codigo:true});
 const [listo,setListo]=useState<null|{grabar:(cb:(p:number)=>void)=>Promise<Blob>}>(null),[avance,setAvance]=useState<number|null>(null);
 const k=`reel:${p.id}`;
 if(!abierto)return <div className="flex gap-3 items-center text-xs">
  <button type="button" disabled={!!busy} onClick={()=>setAbierto(true)} className="font-black text-amber-800 underline">Editar reel (corte, logo y textos)</button>
  {m.original&&<button type="button" disabled={!!busy} onClick={()=>void run(k,{accion:'disenar',id:p.id,url:m.url,ruta:null})} className="font-black text-gray-600 underline">Sin edición</button>}
 </div>;
 const opts=()=>({inicio:Number(o.inicio)||0,fin:Number(o.fin)||9999,logo:o.logo,frase:o.frase.trim()||null,codigo:o.codigo?p.codigo:null});
 const preparar=async()=>{setError('');try{setListo(await prepararReel(m.original||m.url,kit,opts()));}catch(e){setError(e instanceof Error?e.message:'No se pudo preparar el video.');}};
 const grabar=async()=>{
  if(!listo)return;setError('');setAvance(0);
  try{
   const blob=await listo.grabar(setAvance);
   const {ruta,token}=await api({accion:'subir',tipo:'video/mp4'}) as {ruta:string;token:string};
   const {error}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,blob,{contentType:'video/mp4'});if(error)throw error;
   await run(k,{accion:'disenar',id:p.id,url:m.url,ruta,plantilla:'reel'});setAbierto(false);
  }catch(e){setError(e instanceof Error?e.message:'No se pudo grabar el reel.');}
  finally{setListo(null);setAvance(null);}
 };
 const campo=(c:'inicio'|'fin',l:string)=><label className="block font-bold text-gray-600">{l}<input inputMode="decimal" className={`${input} mt-1`} value={o[c]} placeholder={c==='fin'?'hasta el final':'0'} onChange={e=>{setListo(null);setO({...o,[c]:e.target.value.replace(/[^\d.]/g,'')});}}/></label>;
 return <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3 space-y-2 text-xs">
  <p className="font-black text-amber-900">Editar reel</p>
  {!mp4Soportado()&&<p className="font-bold text-red-700">Este navegador no graba MP4. Usa Safari en el celular o Chrome actualizado.</p>}
  <div className="grid grid-cols-2 gap-2">{campo('inicio','Empieza en (segundos)')}{campo('fin','Termina en (segundos)')}</div>
  <label className="block font-bold text-gray-600">Frase al inicio (3 segundos)<input className={`${input} mt-1`} maxLength={80} value={o.frase} onChange={e=>{setListo(null);setO({...o,frase:e.target.value});}}/></label>
  <div className="flex gap-4 font-bold text-gray-700">
   <label className="flex items-center gap-2"><input type="checkbox" checked={o.logo} disabled={!kit.logo_url} onChange={e=>{setListo(null);setO({...o,logo:e.target.checked});}}/>Logo{!kit.logo_url&&' (falta en el kit)'}</label>
   <label className="flex items-center gap-2"><input type="checkbox" checked={o.codigo} disabled={!p.codigo} onChange={e=>{setListo(null);setO({...o,codigo:e.target.checked});}}/>Código {p.codigo||''} abajo</label>
  </div>
  <p className="text-gray-500">Se graba en tiempo real: tarda lo que dure el corte (máximo 90 segundos). Deja la pantalla abierta mientras graba.</p>
  {avance!==null?<p className="font-black text-amber-900">Grabando… {Math.round(avance*100)} %</p>:
  <div className="flex gap-2 flex-wrap">
   {!listo?<button type="button" disabled={!!busy||!mp4Soportado()} onClick={()=>void preparar()} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-black disabled:opacity-40">1. Preparar</button>
   :<button type="button" disabled={!!busy} onClick={()=>void grabar()} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-black">2. Grabar reel editado</button>}
   <button type="button" onClick={()=>{setAbierto(false);setListo(null);}} className="px-3 py-1.5 rounded-lg border font-black text-gray-600">Cancelar</button>
  </div>}
 </div>;
}

/** Reel from the piece's photos: one phrase per photo (from the piece's script, editable), closing card and WhatsApp code.
 *  Recorded in the browser as MP4 and saved as the piece's video; «Volver a las fotos» undoes it. */
function ReelFotos({p,kit,busy,run,setError}:{p:Pieza;kit:Kit;busy:string;run:(k:string,b:Record<string,unknown>)=>Promise<void>;setError:(e:string)=>void}){
 const hecho=!!p.medios[0]?.fotos,fotos=hecho?p.medios[0].fotos!:p.medios.filter(m=>m.tipo==='imagen');
 const guion=(p.idea||'').split('\n').map(x=>x.replace(/^[-•·]\s*/,'').trim()).filter(Boolean);
 const [abierto,setAbierto]=useState(false),[frases,setFrases]=useState(guion.slice(0,fotos.length).join('\n')),[cierre,setCierre]=useState(guion[fotos.length]||kit.frase||''),[codigo,setCodigo]=useState(true),[avance,setAvance]=useState<number|null>(null);
 const k=`reelfotos:${p.id}`;
 if(hecho)return <div className="flex gap-3 items-center text-xs"><span className="font-bold text-emerald-700">Reel creado con {fotos.length} fotos.</span>
  <button type="button" disabled={!!busy} onClick={()=>void run(k,{accion:'reel_fotos',id:p.id,ruta:null})} className="font-black text-gray-600 underline">Volver a las fotos</button></div>;
 if(!abierto)return <button type="button" disabled={!!busy} onClick={()=>setAbierto(true)} className="text-xs font-black text-amber-800 underline">Crear reel con estas {fotos.length} fotos</button>;
 const crear=async()=>{
  setError('');setAvance(0);
  try{
   const blob=await fotosAReel(fotos.map(f=>f.url),kit,{frases:frases.split('\n').map(x=>x.trim()),cierre:cierre.trim(),codigo:codigo?p.codigo:null},setAvance);
   const {ruta,token}=await api({accion:'subir',tipo:'video/mp4'}) as {ruta:string;token:string};
   const {error}=await supabase.storage.from('contenido_marketing').uploadToSignedUrl(ruta,token,blob,{contentType:'video/mp4'});if(error)throw error;
   await run(k,{accion:'reel_fotos',id:p.id,ruta});setAbierto(false);
  }catch(e){setError(e instanceof Error?e.message:'No se pudo crear el reel.');}
  finally{setAvance(null);}
 };
 return <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3 space-y-2 text-xs">
  <p className="font-black text-amber-900">Reel con {fotos.length} fotos (≈{Math.round(fotos.length*2.4+3)} s)</p>
  {!mp4VideoSoportado()&&<p className="font-bold text-red-700">Este navegador no graba MP4. Usa Safari en el celular o Chrome actualizado.</p>}
  <label className="block font-bold text-gray-600">Una frase por foto (en orden; línea vacía = sin frase)<textarea className={`${input} mt-1 min-h-28`} value={frases} onChange={e=>setFrases(e.target.value)}/></label>
  <label className="block font-bold text-gray-600">Frase final<input className={`${input} mt-1`} maxLength={90} value={cierre} onChange={e=>setCierre(e.target.value)}/></label>
  <label className="flex items-center gap-2 font-bold text-gray-700"><input type="checkbox" checked={codigo} disabled={!p.codigo} onChange={e=>setCodigo(e.target.checked)}/>Código {p.codigo||''} al final</label>
  <p className="text-gray-500">Sale sin música: puedes agregarla en Instagram. Se graba en tiempo real; deja la pantalla abierta.</p>
  {avance!==null?<p className="font-black text-amber-900">Creando reel… {Math.round(avance*100)} %</p>:
  <div className="flex gap-2"><button type="button" disabled={!!busy||!mp4VideoSoportado()} onClick={()=>void crear()} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-black disabled:opacity-40">Crear reel</button>
   <button type="button" onClick={()=>setAbierto(false)} className="px-3 py-1.5 rounded-lg border font-black text-gray-600">Cancelar</button></div>}
 </div>;
}

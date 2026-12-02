'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';

type Video={id:string;modulo:string;titulo:string;url:string;orden:number;activo:boolean};
const input='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';

/** Google Drive link → embeddable player (plays inside the page). Other https links are shown as given. */
export function videoEmbed(url:string){
 const id=/\/file\/d\/([\w-]+)/.exec(url)?.[1]||/[?&]id=([\w-]+)/.exec(url)?.[1];
 return id?`https://drive.google.com/file/d/${id}/preview`:url;
}

/** Videos of a manual module (public.manual_videos): vertical players that load on tap; administración adds, edits, orders or hides them. */
export default function ManualVideos({modulo,titulo='🎬 Videos de este instructivo'}:{modulo:string;titulo?:string}){
 const [videos,setVideos]=useState<Video[]|null>(null),[admin,setAdmin]=useState(false),[abierto,setAbierto]=useState<string|null>(null);
 const [editar,setEditar]=useState<Partial<Video>|null>(null),[error,setError]=useState('');
 const load=useCallback(async()=>{const {data}=await supabase.from('manual_videos').select('id,modulo,titulo,url,orden,activo').eq('modulo',modulo).order('orden').order('created_at');setVideos((data||[]) as Video[]);},[modulo]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);void supabase.rpc('es_admin').then(({data})=>setAdmin(data===true));return()=>clearTimeout(t);},[load]);
 const guardar=async()=>{
  if(!editar)return;setError('');
  const fila={modulo,titulo:String(editar.titulo||'').trim(),url:String(editar.url||'').trim(),orden:Number(editar.orden)||0,activo:editar.activo!==false,updated_at:new Date().toISOString()};
  if(fila.titulo.length<3||!/^https:\/\//i.test(fila.url)){setError('Escribe el título y pega el enlace del video (https://…).');return;}
  const {error:e}=editar.id?await supabase.from('manual_videos').update(fila).eq('id',editar.id):await supabase.from('manual_videos').insert(fila);
  if(e)setError(e.message);else{setEditar(null);void load();}
 };
 const visibles=(videos||[]).filter(v=>v.activo||admin);
 if(!videos||(!visibles.length&&!admin))return null;
 return <div className="mb-8 print:hidden">
  <div className="flex items-center justify-between mb-3"><h3 className="text-lg font-black text-gray-900">{titulo}</h3>
   {admin&&<button type="button" onClick={()=>setEditar({orden:(videos.length||0)+1,activo:true})} className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-black">+ Agregar video</button>}</div>
  {!visibles.length&&<p className="text-sm text-gray-500">Aún no hay videos. Agrega el enlace de Drive del video.</p>}
  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{visibles.map(v=><div key={v.id} className={`rounded-2xl border bg-white overflow-hidden ${v.activo?'border-gray-100':'border-dashed border-gray-300 opacity-60'}`}>
   <div className="relative w-full bg-gray-900" style={{aspectRatio:'9 / 16'}}>
    {abierto===v.id?<iframe src={videoEmbed(v.url)} title={v.titulo} allow="autoplay; fullscreen" allowFullScreen className="absolute inset-0 w-full h-full border-0"/>
     :<button type="button" onClick={()=>setAbierto(v.id)} className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white"><span className="w-14 h-14 rounded-full bg-white/20 flex items-center justify-center text-2xl">▶</span><span className="text-xs font-bold px-3 text-center">Ver video</span></button>}
   </div>
   <div className="p-2"><p className="text-xs font-black text-gray-800 leading-snug">{v.titulo}</p>
    {admin&&<div className="flex gap-2 mt-1"><button type="button" onClick={()=>setEditar(v)} className="text-[11px] font-black text-indigo-600">Editar</button>
     <button type="button" onClick={()=>void supabase.from('manual_videos').update({activo:!v.activo,updated_at:new Date().toISOString()}).eq('id',v.id).then(()=>load())} className="text-[11px] font-black text-gray-500">{v.activo?'Ocultar':'Mostrar'}</button></div>}</div>
  </div>)}</div>
  {editar&&<div role="dialog" aria-modal="true" aria-label="Video del manual" className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={()=>setEditar(null)}>
   <div className="bg-gray-50 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-4 space-y-3" onClick={e=>e.stopPropagation()}>
    <h2 className="font-black text-gray-900">{editar.id?'Editar video':'Agregar video'}</h2>
    <label className="text-xs font-bold text-gray-600 block">Título<input className={input} value={editar.titulo||''} onChange={e=>setEditar({...editar,titulo:e.target.value})} placeholder="Ej.: A · Vestido devuelto que va a lavandería"/></label>
    <label className="text-xs font-bold text-gray-600 block">Enlace del video (Google Drive)<input className={input} value={editar.url||''} onChange={e=>setEditar({...editar,url:e.target.value})} placeholder="https://drive.google.com/file/d/…/view"/>
     <span className="font-normal text-gray-500">En Drive, comparte el video como «Cualquier persona con el enlace · Lector» para que las asesoras lo vean.</span></label>
    <label className="text-xs font-bold text-gray-600 block">Orden<input type="number" className={input} value={editar.orden??0} onChange={e=>setEditar({...editar,orden:Number(e.target.value)})}/></label>
    {error&&<p role="alert" className="text-red-600 text-xs font-bold">{error}</p>}
    <div className="flex gap-2"><button type="button" onClick={()=>setEditar(null)} className="flex-1 py-2 rounded-xl border font-black text-sm">Cancelar</button><button type="button" onClick={()=>void guardar()} className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-black text-sm">Guardar</button></div>
   </div></div>}
 </div>;
}

'use client';
import {useEffect,useMemo,useState} from 'react';
import {Loader2,Check} from 'lucide-react';

type Vestido={codigo:string;nombre:string|null;color:string|null;talla:string|null;foto:string|null};
type Data={nombre:string;sede:string;sede_id:string;favoritos:string[];vestidos:Vestido[]};

/** Public page: after her visit the customer marks (up to 3) the dresses she tried and liked. The follow-up then tells her if they are free for her date. */
export default function ElegirFavoritos(){
 const [token]=useState(()=>typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('t')||window.location.hash.slice(1)),[data,setData]=useState<Data|null>(null),[error,setError]=useState('');
 const [sel,setSel]=useState<string[]>([]),[buscar,setBuscar]=useState(''),[guardando,setGuardando]=useState(false),[listo,setListo]=useState(false);
 useEffect(()=>{const t=token;
  fetch('/api/primeras-citas/elegir-favoritos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t})})
   .then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo abrir.');setData(d as Data);setSel(((d as Data).favoritos||[]).slice(0,3));})
   .catch(e=>setError(e instanceof Error?e.message:'No se pudo abrir.'));},[token]);
 const lista=useMemo(()=>{const b=buscar.trim().toUpperCase();return (data?.vestidos||[]).filter(v=>!b||v.codigo.includes(b)||String(v.nombre||'').toUpperCase().includes(b)||String(v.color||'').toUpperCase().includes(b));},[data,buscar]);
 const tocar=(c:string)=>setSel(s=>s.includes(c)?s.filter(x=>x!==c):s.length>=3?s:[...s,c]);
 const guardar=async()=>{setGuardando(true);setError('');
  const r=await fetch('/api/primeras-citas/elegir-favoritos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,codigos:sel})});
  const d=await r.json().catch(()=>({}));setGuardando(false);if(!r.ok){setError(d.error||'No se pudo guardar.');return;}setListo(true);};
 if(listo)return <main translate="no" className="min-h-screen bg-[#faf8f5] py-10 px-4"><div className="max-w-md mx-auto text-center space-y-4">
  <p className="text-5xl">💛</p><h1 className="text-2xl font-black text-gray-900">¡Listo{data?.nombre?`, ${data.nombre}`:''}!</h1>
  <p className="text-gray-600">Guardamos tus favoritos: {sel.join(', ')}. Te avisaremos por WhatsApp si siguen libres para tu fecha.</p>
  {data&&<a href={`/agendar-primera-cita?sede=${data.sede_id}&o=favoritos`} className="block w-full px-4 py-3 rounded-xl bg-gray-900 text-white text-sm font-black">Agendar otra cita para medírmelos</a>}
 </div></main>;
 return <main translate="no" className="min-h-screen bg-[#faf8f5] pb-28 pt-8 px-4">
  <div className="max-w-2xl mx-auto space-y-5">
   <header className="text-center"><p className="text-[11px] font-black tracking-[.2em] text-amber-700">ÁMBAR COUTURE{data?.sede?` · ${data.sede.toUpperCase()}`:''}</p>
    <h1 className="text-2xl font-black text-gray-900 mt-2">{data?.nombre?`${data.nombre}, ¿cuáles te encantaron?`:'¿Cuáles te encantaron?'}</h1>
    <p className="text-sm text-gray-500 mt-1">Toca hasta 3 vestidos que te mediste y te gustaron.</p></header>
   {error&&<p role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-4 text-sm font-bold">{error}</p>}
   {!data&&!error&&<p className="flex items-center justify-center gap-2 text-gray-500"><Loader2 className="w-5 h-5 animate-spin"/> Cargando…</p>}
   {data&&<input value={buscar} onChange={e=>setBuscar(e.target.value)} placeholder="Busca por código o color" className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm"/>}
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
    {lista.map(v=>{const on=sel.includes(v.codigo);return <button key={v.codigo} type="button" onClick={()=>tocar(v.codigo)} className={`relative text-left bg-white rounded-2xl overflow-hidden border-2 ${on?'border-amber-500':'border-transparent'} shadow-sm`}>
     {/* eslint-disable-next-line @next/next/no-img-element */}
     <img src={v.foto||''} alt={`Vestido ${v.codigo}`} loading="lazy" className="w-full aspect-[3/4] object-cover"/>
     {on&&<span className="absolute top-2 right-2 bg-amber-500 text-white rounded-full p-1"><Check className="w-4 h-4"/></span>}
     <span className="block p-2 text-xs"><b>{v.codigo}</b>{v.color?` · ${v.color}`:''}{v.talla?` · ${v.talla}`:''}</span>
    </button>;})}
   </div>
   {data&&!lista.length&&<p className="text-center text-sm text-gray-500">No encontramos vestidos con esa búsqueda.</p>}
  </div>
  {data&&<div className="fixed bottom-0 inset-x-0 bg-white border-t p-3"><div className="max-w-2xl mx-auto flex items-center gap-3">
   <p className="text-sm text-gray-600 flex-1">{sel.length?`Elegiste: ${sel.join(', ')}`:'Elige hasta 3'}</p>
   <button type="button" disabled={!sel.length||guardando} onClick={()=>void guardar()} className="px-5 py-3 rounded-xl bg-gray-900 text-white text-sm font-black disabled:opacity-40">{guardando?'Guardando…':'Guardar mis favoritos'}</button>
  </div></div>}
 </main>;
}

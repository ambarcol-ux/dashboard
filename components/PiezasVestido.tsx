'use client';
import {useState} from 'react';
import {PIEZAS,type Pieza} from '@/lib/dress-pieces';

/** Inventario › vestido › «Piezas que van con el vestido» (kit): se marca cada pieza suelta con su valor de reposición, o «No lleva piezas». */
export default function PiezasVestido({value,onChange,label}:{value:Pieza[]|null;onChange:(v:Pieza[]|null)=>void;label:string}){
 const [otra,setOtra]=useState('');
 const lista=value||[],tiene=(n:string)=>lista.some(p=>p.nombre===n);
 const toggle=(n:string)=>onChange(tiene(n)?lista.filter(p=>p.nombre!==n):[...lista,{nombre:n,valor:0}]);
 const valor=(n:string,v:string)=>onChange(lista.map(p=>p.nombre===n?{...p,valor:Number(v.replace(/\D/g,''))||0}:p));
 const extras=lista.filter(p=>!(PIEZAS as readonly string[]).includes(p.nombre));
 return <div className="col-span-full space-y-2">
  <p className={label}>Piezas que van con el vestido * (se verifican al entregar y al recibir)</p>
  <label className="flex items-center gap-2 text-sm font-bold text-gray-700 normal-case tracking-normal"><input type="checkbox" checked={value!==null&&!lista.length} onChange={e=>onChange(e.target.checked?[]:null)}/>No lleva piezas sueltas</label>
  <div className="flex flex-wrap gap-2 normal-case tracking-normal">{[...PIEZAS,...extras.map(p=>p.nombre)].map(n=><button key={n} type="button" onClick={()=>toggle(n)}
   className={`px-3 py-1.5 rounded-full text-sm font-bold border ${tiene(n)?'bg-rose-500 text-white border-rose-500':'bg-white text-gray-700 border-gray-300'}`}>{n}</button>)}</div>
  <div className="flex gap-2 normal-case tracking-normal"><input className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm" placeholder="Otra pieza (escríbela)" value={otra} onChange={e=>setOtra(e.target.value)}/>
   <button type="button" disabled={otra.trim().length<2||tiene(otra.trim())} onClick={()=>{onChange([...lista,{nombre:otra.trim().slice(0,60),valor:0}]);setOtra('');}} className="px-3 rounded-xl border text-sm font-bold disabled:opacity-40">Agregar</button></div>
  {lista.length>0&&<div className="space-y-1 normal-case tracking-normal"><p className="text-xs text-gray-500">Valor de reposición de cada pieza (se descuenta del depósito si no vuelve):</p>
   {lista.map(p=><label key={p.nombre} className="flex items-center gap-2 text-sm"><span className="flex-1 font-bold text-gray-700">{p.nombre}</span>
    <span className="text-gray-400">$</span><input inputMode="numeric" className="w-32 px-3 py-1.5 border border-gray-200 rounded-xl text-sm text-right" value={p.valor?p.valor.toLocaleString('es-CO'):''} placeholder="0" onChange={e=>valor(p.nombre,e.target.value)}/></label>)}</div>}
 </div>;
}

'use client';
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {piezasDe,type Pieza} from '@/lib/dress-pieces';

/** Entrega y devolución › chequeo del kit de piezas de cada vestido del contrato (orden del dueño, 29/12/2026): cada pieza se marca
 *  (o se explica por qué no va / no volvió). Sin el chequeo completo no se entrega ni se recibe. */
export type ItemChequeo={vestido_id:string;codigo:string;nombre:string;valor:number;ok:boolean;nota:string};
export type ResultadoChequeo={items:ItemChequeo[];sinRevisar:string[];completo:boolean;faltan:ItemChequeo[]};

export default function ChequeoPiezas({contratoId,modo,onChange}:{contratoId:string;modo:'entrega'|'devolucion';onChange:(r:ResultadoChequeo)=>void}){
 const [items,setItems]=useState<ItemChequeo[]|null>(null),[sinRevisar,setSinRevisar]=useState<string[]>([]);
 useEffect(()=>{let live=true;void supabase.from('contrato_items_vestidos').select('vestido_id,vestidos(codigo,piezas)').eq('contrato_id',contratoId).then(({data})=>{
  if(!live)return;const out:ItemChequeo[]=[],sr:string[]=[];
  for(const r of (data||[]) as unknown as {vestido_id:string;vestidos:{codigo:string;piezas:unknown}|null}[]){if(!r.vestidos)continue;const ps=piezasDe(r.vestidos.piezas);
   if(ps===null)sr.push(r.vestidos.codigo);else for(const p of ps as Pieza[])out.push({vestido_id:r.vestido_id,codigo:r.vestidos.codigo,nombre:p.nombre,valor:p.valor,ok:false,nota:''});}
  setItems(out);setSinRevisar(sr);});return()=>{live=false;};},[contratoId]);
 useEffect(()=>{if(!items)return;const faltan=items.filter(i=>!i.ok);
  onChange({items,sinRevisar,faltan,completo:sinRevisar.length===0&&faltan.every(i=>i.nota.trim().length>=5)});
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[items,sinRevisar]);
 if(!items)return <p className="text-xs text-gray-500">Cargando piezas del vestido…</p>;
 const set=(i:number,v:Partial<ItemChequeo>)=>setItems(x=>x!.map((y,j)=>j===i?{...y,...v}:y));
 const entrega=modo==='entrega';
 return <div className="rounded-xl border-2 border-rose-200 bg-rose-50/60 p-3 space-y-2">
  <p className="text-sm font-black text-rose-900">{entrega?'🧩 Piezas que deben salir con el vestido *':'🧩 Piezas que deben volver con el vestido *'}</p>
  {sinRevisar.length>0&&<p role="alert" className="text-xs font-bold text-red-700">El vestido {sinRevisar.join(', ')} no tiene sus piezas registradas. Antes de {entrega?'entregarlo':'recibirlo'}, abre Inventario › Editar vestido y marca sus piezas (o «No lleva piezas sueltas»).</p>}
  {!items.length&&!sinRevisar.length&&<p className="text-xs text-gray-600">Este vestido no lleva piezas sueltas.</p>}
  {items.map((it,i)=><div key={`${it.vestido_id}-${it.nombre}`} className="space-y-1">
   <label className="flex items-center gap-2 text-sm font-bold text-gray-800"><input type="checkbox" className="w-5 h-5" checked={it.ok} onChange={e=>set(i,{ok:e.target.checked})}/>
    {it.nombre}<span className="text-xs font-normal text-gray-500">· {it.codigo}{!entrega&&it.valor?` · reposición $${it.valor.toLocaleString('es-CO')}`:''}</span></label>
   {!it.ok&&<input className="w-full bg-white border border-rose-200 rounded-lg px-3 py-1.5 text-xs" placeholder={entrega?'Si no va, explica por qué (mín. 5 caracteres)':'No volvió: explica qué pasó (mín. 5 caracteres)'} value={it.nota} onChange={e=>set(i,{nota:e.target.value})}/>}
  </div>)}
  {!entrega&&items.some(i=>!i.ok)&&<p className="text-xs font-bold text-rose-800">Las piezas que no volvieron quedan en el contrato y se descuentan del depósito por su valor de reposición.</p>}
 </div>;
}

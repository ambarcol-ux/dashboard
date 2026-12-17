'use client';
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {signDeliveryPhotos} from '@/lib/delivery-photos';
import ArregloFotos from './ArregloFotos';

/** Contract file: the photos taken when the dress was delivered next to the photos and video taken when it came back, to compare its condition. */
export default function RecepcionFotos({contratoId}:{contratoId:string}){
 const [entrega,setEntrega]=useState<string[]>([]),[recibo,setRecibo]=useState<string[]>([]);
 useEffect(()=>{
  let live=true;
  void (async()=>{
   const [{data:e},{data:m}]=await Promise.all([
    supabase.from('entregas_bitacora').select('fotos_uris').eq('contrato_id',contratoId).is('anulada_at',null).order('created_at',{ascending:false}).limit(1).maybeSingle(),
    supabase.from('mantenimiento_bitacora').select('fotos_antes').eq('contrato_id',contratoId)]);
   const urls=await signDeliveryPhotos(supabase,(e?.fotos_uris as string[]|null)||[]);
   const rutas=[...new Set((m||[]).flatMap(x=>(x.fotos_antes as string[]|null)||[]))];
   if(live){setEntrega(urls);setRecibo(rutas);}
  })();
  return()=>{live=false;};
 },[contratoId]);
 if(!recibo.length)return null;
 return <div className="p-3 rounded-2xl border border-rose-100 bg-rose-50/40 space-y-2">
  <p className="text-[10px] font-black uppercase tracking-widest text-rose-600">Estado del vestido: entrega vs. devolución</p>
  {entrega.length>0&&<div className="flex items-center gap-1.5 flex-wrap"><span className="text-[10px] font-black uppercase text-gray-500 w-14">Entrega</span>
   {entrega.map(u=><a key={u} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt="Foto de la entrega" className="w-14 h-14 rounded-lg object-cover border"/></a>)}</div>}
  <ArregloFotos antes={recibo} tituloAntes="Recibido"/>
 </div>;
}

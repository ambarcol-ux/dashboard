'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Inbox} from 'lucide-react';
import {abiertoConBandeja,loadBandeja,type Bandeja} from '@/lib/mi-bandeja';

/** «Mi bandeja» link in the menu with the count of her items; when the tray is mandatory, other modules show a notice instead. */
export default function MiBandejaGate({onNavigate}:{onNavigate?:()=>void}){
 const path=usePathname()||'',[b,setB]=useState<Bandeja|null>(null);
 useEffect(()=>{let live=true;void loadBandeja().then(d=>{if(live)setB(d);});return()=>{live=false;};},[path]);
 if(!b||!b.items.length)return null;
 const rojos=b.items.filter(i=>i.estado==='rojo').length,bloqueado=b.bloquea&&!abiertoConBandeja(path,b.items);
 return <>
  <Link href="/dashboard/mi-bandeja" onClick={onNavigate} className={`flex items-center gap-3 px-4 py-3 rounded-xl font-black text-sm transition-all ${rojos?'bg-red-50 text-red-700':'text-gray-500 hover:text-rose-500 hover:bg-rose-50'}`}>
   <Inbox className="w-5 h-5"/> MI BANDEJA <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${rojos?'bg-red-600 text-white':'bg-gray-100 text-gray-700'}`}>{b.items.length}</span>
  </Link>
  {bloqueado&&<div role="alertdialog" aria-label="Primero tus pendientes" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
   <div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-xl space-y-3">
    <p className="text-lg font-black text-gray-900">Primero tus pendientes</p>
    <p className="text-sm text-gray-600">Tienes pendientes vencidos hace más de 48 horas. Puedes vender, atender clientas y resolverlos; este módulo se abre cuando estés al día.</p>
    <Link href="/dashboard/mi-bandeja" className="inline-block rounded-xl bg-rose-600 px-4 py-2 font-black text-white">Ir a Mi bandeja</Link>
   </div></div>}
 </>;
}

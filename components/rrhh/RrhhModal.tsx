'use client';
import type {ReactNode} from 'react';

export const rrhhInput='border border-gray-200 rounded-xl px-3 py-2 text-sm w-full bg-white';
export const fechaCo=(d:string|null|undefined)=>d?d.split('-').reverse().join('/'):'—';
export const hoyBogota=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());

/** Modal window of the Recursos humanos screens. */
export default function RrhhModal({titulo,children,onClose}:{titulo:string;children:ReactNode;onClose:()=>void}){
 return <div className="fixed inset-0 z-[120] bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
  <div className="bg-white rounded-2xl p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3" onClick={e=>e.stopPropagation()}>
   <p className="font-black text-lg text-gray-900">{titulo}</p>{children}
  </div>
 </div>;
}

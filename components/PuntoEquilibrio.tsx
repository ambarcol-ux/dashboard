'use client';
import Link from 'next/link';
import {useEffect,useMemo,useState} from 'react';
import {supabase} from '@/lib/supabase';

type Linea={sede_id:string|null;sede:string;grupo:'ingreso'|'gasto'|'dato';concepto:string;valor:number;costo:'fijo'|'variable'|null};
type Base={id:string|null;nombre:string;empleados:number|null;nomina:number|null;seguridad_social:number|null;arriendo:number|null;servicios:number|null;internet:number|null;pauta:number|null;otros:number|null;variables:number|null};
const cop=(n:number)=>`${n<0?'−':''}$${Math.round(Math.abs(n)).toLocaleString('es-CO')}`;
// What a store needs loaded for a real break-even, and where it is loaded (self-service).
const RUBROS:{k:keyof Base;l:string;href:string;donde:string}[]=[
 {k:'nomina',l:'Nómina',href:'/dashboard/nomina',donde:'Nómina › Empleadas (o Pagos fijos)'},
 {k:'seguridad_social',l:'Seguridad social',href:'/dashboard/pagos-fijos',donde:'Pagos fijos'},
 {k:'arriendo',l:'Arriendo',href:'/dashboard/pagos-fijos',donde:'Pagos fijos'},
 {k:'servicios',l:'Servicios públicos',href:'/dashboard/pagos-fijos',donde:'Pagos fijos'},
 {k:'internet',l:'Internet y teléfono',href:'/dashboard/pagos-fijos',donde:'Pagos fijos'},
 {k:'pauta',l:'Pauta (anuncios)',href:'/dashboard/pagos-fijos',donde:'Pagos fijos'},
 {k:'variables',l:'Gastos del mes',href:'/dashboard/gastos',donde:'Gastos'},
];

/** Break-even per store (one place, shown in Tablero CEO and in Estado de resultados).
 *  Fixed cost of the period = the higher of what is already paid (estado_resultados) and what is scheduled (public.punto_equilibrio: Nómina, Pagos fijos).
 *  Break-even = fixed ÷ (1 − variable ÷ income). Shows what is loaded and what is still missing, so each store completes it day by day. */
export default function PuntoEquilibrio({desde,hasta}:{desde:string;hasta:string}){
 const [rows,setRows]=useState<Linea[]|null>(null),[base,setBase]=useState<Base[]>([]),[error,setError]=useState(''),[abierta,setAbierta]=useState<string|null>(null);
 useEffect(()=>{let live=true;
  void Promise.all([supabase.rpc('estado_resultados',{p_desde:desde,p_hasta:hasta}),supabase.rpc('punto_equilibrio',{p_mes:desde})]).then(([r,b])=>{if(!live)return;
   setError(r.error?.message||b.error?.message||'');setRows((r.data||[]) as Linea[]);setBase(((b.data as {sedes?:Base[]}|null)?.sedes)||[]);});
  return()=>{live=false;};},[desde,hasta]);
 const hoy=new Date(Date.now()-5*3600000).toISOString().slice(0,10);
 const d0=new Date(`${desde}T12:00:00Z`),d1=new Date(`${(hasta<hoy?hasta:hoy)}T12:00:00Z`),finMes=new Date(Date.UTC(d0.getUTCFullYear(),d0.getUTCMonth()+1,0,12));
 const diasPer=Math.max(1,Math.round((new Date(`${hasta}T12:00:00Z`).getTime()-d0.getTime())/86400000)+1),meses=Math.max(1,Math.round(diasPer/30.44));
 const enCurso=hasta>=hoy&&desde<=hoy,transcurridos=Math.max(1,Math.round((d1.getTime()-d0.getTime())/86400000)+1),diasMes=finMes.getUTCDate();
 const filas=useMemo(()=>{
  const m=new Map<string,{id:string|null;nombre:string;ti:number;fijosReal:number;variables:number;contratos:number;valorContratos:number}>();
  for(const l of rows||[]){const k=l.sede_id||'admin',s=m.get(k)||{id:l.sede_id,nombre:l.sede,ti:0,fijosReal:0,variables:0,contratos:0,valorContratos:0},v=Number(l.valor);
   if(l.grupo==='dato'){if(l.concepto==='contratos')s.contratos+=v;else if(l.concepto!=='inventario')s.valorContratos+=v;}else if(l.grupo==='ingreso')s.ti+=v;else if(l.costo==='variable')s.variables+=v;else s.fijosReal+=v;m.set(k,s);}
  return base.map(b=>{const r=m.get(b.id||'admin')||{id:b.id,nombre:b.nombre,ti:0,fijosReal:0,variables:0,contratos:0,valorContratos:0};
   const programado=RUBROS.filter(x=>x.k!=='variables').reduce((a,x)=>a+Number(b[x.k]||0),0)+Number(b.otros||0);
   const fijos=Math.max(r.fijosReal,programado*meses),margen=r.ti>0?Math.max(0.05,1-r.variables/r.ti):1,pe=fijos>0?fijos/margen:0;
   const faltan=RUBROS.filter(x=>!(Number(b[x.k])>0)&&!(x.k==='variables'&&r.variables>0));
   // Without payroll or rent the break-even is not real: show «Incompleto» instead of a misleading %.
   const incompleto=faltan.some(x=>x.k==='nomina'||x.k==='arriendo');
   const ritmo=r.ti/transcurridos,dia=pe>0&&ritmo>0?Math.ceil(pe/ritmo):null;
   return {...r,nombre:b.nombre,b,programado,fijos,pe,faltan,incompleto,proyeccion:enCurso?ritmo*diasMes:r.ti,dia,ticket:r.contratos?r.valorContratos/r.contratos:0};});
 },[rows,base,meses,transcurridos,diasMes,enCurso]);
 if(rows===null)return <p className="text-sm text-gray-400">Cargando…</p>;
 const sedes=filas.filter(f=>f.id),admin=filas.find(f=>!f.id);
 return <div className="bg-white rounded-2xl border p-4 space-y-3">
  <div className="flex items-baseline justify-between gap-2 flex-wrap"><p className="text-xs font-black text-gray-500 uppercase tracking-widest">⚖️ Punto de equilibrio por sede</p>
   <p className="text-[11px] text-gray-500">{enCurso?`Día ${transcurridos} de ${diasMes}`:`${desde} a ${hasta}`}</p></div>
  {error&&<p role="alert" className="text-red-600 text-sm font-bold">{error}</p>}
  <div className="sm:hidden space-y-2">{sedes.map(f=>{const av=f.pe>0?Math.round(f.ti/f.pe*100):0,ok=f.pe>0&&f.proyeccion>=f.pe,abre=abierta===f.nombre;
   return <div key={f.nombre} className="rounded-2xl border"><button type="button" onClick={()=>setAbierta(abre?null:f.nombre)} className="w-full text-left p-3 space-y-1">
    <p className="font-black flex justify-between gap-2">{f.nombre}{f.incompleto?<span className="text-xs font-bold text-gray-500">Incompleto · faltan {f.faltan.length} ▼</span>:<span className={`text-sm ${av>=100?'text-emerald-700':'text-amber-700'}`}>{av} % ▼</span>}</p>
    <p className="text-sm flex justify-between"><span className="text-gray-500">Costo fijo</span><b>{f.fijos>0?cop(f.fijos):'Vacío'}</b></p>
    <p className="text-sm flex justify-between"><span className="text-gray-500">Debe recibir · lleva</span><b>{f.pe>0?cop(f.pe):'—'} · {cop(f.ti)}</b></p>
    {!f.incompleto&&f.pe>0&&<p className={`text-sm font-bold ${ok?'text-emerald-700':'text-rose-600'}`}>{enCurso?(ok?`Lo logra${f.dia&&f.dia<=diasMes?` el día ${f.dia}`:''}`:`Al ritmo actual faltarían ${cop(f.pe-f.proyeccion)}`):(f.ti>=f.pe?`Superó por ${cop(f.ti-f.pe)}`:`Faltaron ${cop(f.pe-f.ti)}`)}</p>}</button>
    {abre&&<div className="p-3 pt-0"><Detalle f={f}/></div>}</div>;})}</div>
  <div className="hidden sm:block overflow-x-auto"><table className="w-full text-sm whitespace-nowrap [&_td]:px-2 [&_th]:px-2">
   <thead><tr className="text-left text-[11px] uppercase text-gray-500"><th className="py-1">Sede</th><th className="text-right">Costo fijo</th><th className="text-right">Debe recibir</th><th className="text-right">Lleva</th><th className="text-right">Avance</th><th className="text-right">{enCurso?'Al cierre (ritmo)':'Resultado'}</th><th className="text-right">Contratos</th><th className="pl-3">Datos</th></tr></thead>
   <tbody>{sedes.map(f=>{const av=f.pe>0?Math.round(f.ti/f.pe*100):0,ok=f.pe>0&&f.proyeccion>=f.pe,abre=abierta===f.nombre;
    return [<tr key={f.nombre} className="border-t cursor-pointer hover:bg-gray-50" onClick={()=>setAbierta(abre?null:f.nombre)}>
     <td className="py-2 font-black">{f.nombre} <span className="text-xs text-gray-400">{abre?'▲':'▼'}</span></td>
     <td className="text-right">{f.fijos>0?cop(f.fijos):<span className="text-rose-600 font-bold">Vacío</span>}</td>
     <td className="text-right font-black">{f.pe>0?cop(f.pe):'—'}</td><td className="text-right">{cop(f.ti)}</td>
     <td className="text-right"><span className={`font-black ${f.pe<=0||f.incompleto?'text-gray-400':av>=100?'text-emerald-700':'text-amber-700'}`}>{f.incompleto?'Incompleto':f.pe>0?`${av} %`:'—'}</span></td>
     <td className={`text-right font-bold ${f.pe<=0||f.incompleto?'text-gray-400':ok?'text-emerald-700':'text-rose-600'}`}>{f.incompleto?'Faltan datos':f.pe<=0?'—':enCurso?(ok?`Lo logra${f.dia&&f.dia<=diasMes?` (día ${f.dia})`:''}`:`Faltarían ${cop(f.pe-f.proyeccion)}`):(f.ti>=f.pe?`Superó por ${cop(f.ti-f.pe)}`:`Faltaron ${cop(f.pe-f.ti)}`)}</td>
     <td className="text-right">{f.contratos} / {f.pe>0&&f.ticket>0?Math.ceil(f.pe/f.ticket):'—'}</td>
     <td className="pl-3 text-xs">{f.faltan.length?<span className="text-rose-600 font-bold">✗ Faltan {f.faltan.length}</span>:<span className="text-emerald-700 font-bold">✓ Completo</span>}</td></tr>,
     abre&&<tr key={`${f.nombre}-d`} className="bg-gray-50"><td colSpan={8} className="p-3"><Detalle f={f}/></td></tr>];})}</tbody>
  </table></div>
  {admin&&<div className="rounded-xl border p-3 text-sm"><p className="font-black">Administración (gastos comunes: contadora, software, personal central)</p>
   <p className="text-xs text-gray-600">{admin.programado>0||admin.fijosReal>0?`Costo fijo ${cop(Math.max(admin.fijosReal,admin.programado*meses))}: se suma a lo que deben cubrir entre todas las sedes.`:'Vacío: carga en Pagos fijos (sin sede) los gastos comunes.'}</p></div>}
  <p className="text-[11px] text-gray-500">Costo fijo = el mayor entre lo ya pagado en el periodo y lo programado (Nómina y Pagos fijos). Debe recibir = costo fijo ÷ (1 − gastos variables ÷ ingresos). Lleva = lo que entró a caja y bancos por ventas (sin depósitos). Toca una sede para ver qué está cargado y qué falta. Si a una sede le falta la nómina o el arriendo, sale «Incompleto» en vez del porcentaje, porque el resultado no sería real.</p>
 </div>;
}

function Detalle({f}:{f:{b:Base;fijosReal:number;variables:number;faltan:{k:keyof Base}[]}}){
 const falta=new Set(f.faltan.map(x=>x.k));
 return <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
  {RUBROS.map(x=>{const v=x.k==='variables'?Math.max(Number(f.b.variables||0),f.variables):Number(f.b[x.k]||0);
   return <div key={x.k} className={`rounded-xl border p-2 ${falta.has(x.k)?'bg-rose-50 border-rose-200':'bg-white'}`}>
    <p className="text-[11px] font-black text-gray-500 uppercase">{x.l}</p>
    {falta.has(x.k)?<Link href={x.href} className="text-sm font-black text-rose-600">✗ Falta · cargar en {x.donde}</Link>
     :<p className="text-sm font-black text-gray-900">✓ {cop(v)}{x.k==='nomina'&&f.b.empleados?<span className="text-xs font-normal text-gray-500"> · {f.b.empleados} personas</span>:''}</p>}
   </div>;})}
  {Number(f.b.otros)>0&&<div className="rounded-xl border p-2 bg-white"><p className="text-[11px] font-black text-gray-500 uppercase">Otros fijos</p><p className="text-sm font-black">✓ {cop(Number(f.b.otros))}</p></div>}
 </div>;
}

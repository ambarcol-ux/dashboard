'use client';
import {Fragment,useCallback,useEffect,useMemo,useState} from 'react';
import {thGet,thPost} from '@/lib/talento/cliente';

/** Nómina › Liquidación › Pre-nómina legal (Talento humano, traído de Nexora): estimación por empleada con recargos nocturnos,
 *  dominicales y festivos, horas extra aprobadas, novedades, seguridad social (PILA) y provisiones, cada concepto con su explicación y
 *  los parámetros legales vigentes. «Usar en la liquidación» lleva días y recargos a la liquidación de siempre. No es liquidación legal. */
type Linea={concept:string;label:string;kind:'DEVENGADO'|'DEDUCCION'|'APORTE_EMPLEADOR'|'PROVISION';quantity:number;rate:number;amount:number;basis:string};
type Aviso={code:string;severity:'block'|'warn'|'info';message:string};
export type FilaPre={empleado_id:string;bloqueado:boolean;devengado:number;deducciones:number;neto:number;costo_empleador:number;dias_pagados:number;conceptos:Linea[];advertencias:Aviso[];calculado_at:string;
 empleado:{nombre:string;documento:string;cargo:string;sede_id:string}|null};
const cop=(n:number)=>`$${Math.round(n||0).toLocaleString('es-CO')}`;
const RECARGOS=['RN','RDF','RNDF','HED','HEN','HEDDF','HENDF'];
const TIPO:Record<Linea['kind'],string>={DEVENGADO:'Devengado',DEDUCCION:'Deducción',APORTE_EMPLEADOR:'Aporte del empleador',PROVISION:'Provisión'};
const suma=(f:FilaPre,k:Linea['kind'],c?:string[])=>f.conceptos.filter(l=>l.kind===k&&(!c||c.includes(l.concept))).reduce((s,l)=>s+Number(l.amount),0);
export const recargosDe=(f:FilaPre)=>suma(f,'DEVENGADO',RECARGOS);

export default function PrenominaLegal({periodo,editable,sedeNombre,onUsar}:{periodo:{id:string;mes:string;tipo:string;desde:string;hasta:string};editable:boolean;sedeNombre:(id:string)=>string;onUsar:(filas:FilaPre[])=>void}){
 const [filas,setFilas]=useState<FilaPre[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[abierta,setAbierta]=useState<string|null>(null);
 const cargar=useCallback(async()=>{try{setFilas((await thGet<{filas:FilaPre[]}>('prenomina',{periodo:periodo.id})).filas);}catch(e){setError((e as Error).message);}},[periodo.id]);
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[cargar]);
 const calcular=async()=>{setBusy(true);setError('');try{await thPost('prenomina_calcular',{periodo_id:periodo.id});await cargar();}catch(e){setError((e as Error).message);}setBusy(false);};
 const tot=useMemo(()=>{const f=(filas||[]).filter(x=>!x.bloqueado);const k=(x:Linea['kind'])=>f.reduce((s,r)=>s+suma(r,x),0);
  const pila=f.reduce((s,r)=>s+suma(r,'DEDUCCION',['SALUD_EMPLEADO','PENSION_EMPLEADO'])+suma(r,'APORTE_EMPLEADOR'),0);
  return {neto:f.reduce((s,r)=>s+Number(r.neto),0),pila,provisiones:k('PROVISION'),costo:f.reduce((s,r)=>s+Number(r.costo_empleador),0),bloqueados:(filas||[]).filter(x=>x.bloqueado).length};},[filas]);
 const excel=async()=>{if(!filas)return;const {default:writeXlsxFile}=await import('write-excel-file');
  const b=(value:string)=>({value,fontWeight:'bold' as const}),n=(value:number)=>({value:Math.round(value),type:Number,format:'#,##0'});
  const cab=['Empleada','Documento','Cargo','Sede','Estado','Días pagados','Básico','Recargos y extras','Auxilio transporte','Devengado','Salud (trab.)','Pensión (trab.)','Neto','Aportes empleador','Provisiones','Costo total','Advertencias'].map(b);
  const datos=filas.map(f=>[{value:f.empleado?.nombre||''},{value:f.empleado?.documento||''},{value:f.empleado?.cargo||''},{value:sedeNombre(f.empleado?.sede_id||'')},{value:f.bloqueado?'Sin calcular':'Calculada'},n(f.dias_pagados),
   n(suma(f,'DEVENGADO',['SALARIO_BASICO'])),n(recargosDe(f)),n(suma(f,'DEVENGADO',['AUX_TRANSPORTE'])),n(f.devengado),n(suma(f,'DEDUCCION',['SALUD_EMPLEADO'])),n(suma(f,'DEDUCCION',['PENSION_EMPLEADO'])),n(f.neto),
   n(suma(f,'APORTE_EMPLEADOR')),n(suma(f,'PROVISION')),n(f.costo_empleador),{value:f.advertencias.map(a=>a.message).join(' | ')}]);
  const detalle=[['Empleada','Concepto','Tipo','Cantidad','Valor','Cómo se calculó'].map(b),...filas.flatMap(f=>f.conceptos.map(l=>[{value:f.empleado?.nombre||''},{value:l.label},{value:TIPO[l.kind]},{value:Number(l.quantity),type:Number},n(Number(l.amount)),{value:l.basis}]))];
  await writeXlsxFile([[cab,...datos],detalle] as never,{sheets:['Resumen','Detalle por concepto'],fileName:`pre-nomina-${periodo.mes}-${periodo.tipo}.xlsx`} as never);};
 const pdf=async(sola?:FilaPre)=>{if(!filas)return;const {jsPDF}=await import('jspdf');const doc=new jsPDF({unit:'pt',format:'letter'});let primero=true;
  for(const f of (sola?[sola]:filas.filter(x=>!x.bloqueado))){if(!primero)doc.addPage();primero=false;let y=50;
   doc.setFont('helvetica','bold');doc.setFontSize(14);doc.text('Ámbar Couture · Comprobante de pago (pre-nómina estimada)',40,y);y+=18;
   doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text(`Período ${periodo.desde.split('-').reverse().join('/')} al ${periodo.hasta.split('-').reverse().join('/')}${editable?' · BORRADOR':''}`,40,y);y+=16;
   doc.text(`${f.empleado?.nombre||''} · CC ${f.empleado?.documento||''} · ${f.empleado?.cargo||''} · ${sedeNombre(f.empleado?.sede_id||'')} · ${f.dias_pagados} días pagados`,40,y);y+=22;
   for(const k of ['DEVENGADO','DEDUCCION'] as const){doc.setFont('helvetica','bold');doc.text(k==='DEVENGADO'?'Devengado':'Deducciones',40,y);y+=14;doc.setFont('helvetica','normal');
    for(const l of f.conceptos.filter(x=>x.kind===k)){doc.text(l.label,50,y);doc.text(cop(Number(l.amount)),540,y,{align:'right'});y+=13;}
    doc.setFont('helvetica','bold');doc.text(k==='DEVENGADO'?'Total devengado':'Total deducciones',50,y);doc.text(cop(k==='DEVENGADO'?f.devengado:f.deducciones),540,y,{align:'right'});y+=20;}
   doc.setFontSize(12);doc.text('Neto a pagar',50,y);doc.text(cop(f.neto),540,y,{align:'right'});y+=50;doc.setFontSize(10);doc.setFont('helvetica','normal');
   doc.line(50,y,250,y);doc.line(330,y,540,y);y+=12;doc.text('Firma del empleador',50,y);doc.text('Recibí conforme',330,y);y+=30;
   doc.setFontSize(8);doc.text('Estimación con los parámetros legales vigentes; la contadora valida los valores antes de pagar.',40,y);}
  doc.save(sola?`comprobante-${(sola.empleado?.nombre||'').replace(/\s+/g,'-')}-${periodo.mes}.pdf`:`comprobantes-${periodo.mes}-${periodo.tipo}.pdf`);};
 return <div className="bg-white rounded-2xl border p-4 space-y-3">
  <div className="flex flex-wrap justify-between items-center gap-2"><div><p className="font-black text-gray-900">Pre-nómina legal</p>
   <p className="text-xs text-gray-500">Estimación por empleada con recargos (nocturno, dominical y festivo), horas extra aprobadas en Control de asistencia, novedades, seguridad social y provisiones. No es una liquidación legal: la contadora la valida.</p></div>
   <div className="flex flex-wrap gap-2">{editable&&<button type="button" disabled={busy} onClick={()=>void calcular()} className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-black disabled:opacity-40">{busy?'Calculando…':filas?.length?'Recalcular':'Calcular pre-nómina'}</button>}
    {!!filas?.length&&editable&&<button type="button" onClick={()=>onUsar(filas.filter(f=>!f.bloqueado))} className="px-3 py-2 rounded-xl bg-sky-600 text-white text-xs font-black">Usar en la liquidación</button>}
    {!!filas?.length&&<button type="button" onClick={()=>void excel()} className="px-3 py-2 rounded-xl border text-xs font-black text-gray-700">Resumen para la contadora (Excel)</button>}
    {!!filas?.length&&<button type="button" onClick={()=>void pdf()} className="px-3 py-2 rounded-xl border text-xs font-black text-gray-700">Comprobantes de pago (PDF)</button>}</div></div>
  {error&&<p className="text-sm font-bold text-red-600">{error}</p>}
  {!filas?null:!filas.length?<p className="text-sm text-gray-500">Toca «Calcular pre-nómina» para estimar este período.</p>:<>
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{([['Neto a pagar',tot.neto],['Seguridad social (PILA)',tot.pila],['Provisiones a reservar',tot.provisiones],['Costo total empleador',tot.costo]] as const).map(([l,v])=>
    <div key={l} className="border rounded-2xl p-3"><p className="text-xs font-bold text-gray-500">{l}</p><p className="text-lg font-black text-gray-900">{cop(v)}</p></div>)}</div>
   {tot.bloqueados>0&&<p className="text-xs font-bold text-amber-700">{tot.bloqueados} empleada(s) sin calcular: revisa su advertencia (contrato o parámetro faltante).</p>}
   <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-2">Empleada</th><th>Días</th><th className="text-right">Devengado</th><th className="text-right">Recargos y extras</th><th className="text-right">Deducciones</th><th className="text-right">Neto</th><th className="text-right">Costo empleador</th><th/></tr></thead>
    <tbody>{filas.map(f=><Fragment key={f.empleado_id}><tr className="border-t align-top"><td className="py-2"><b>{f.empleado?.nombre}</b><span className="block text-xs text-gray-400">{sedeNombre(f.empleado?.sede_id||'')}</span>
     {f.advertencias.filter(a=>a.severity!=='info'||f.bloqueado).map(a=><span key={a.code} className={`block text-xs ${a.severity==='block'?'text-rose-700 font-bold':'text-amber-700'}`}>{a.message}</span>)}</td>
     {f.bloqueado?<td colSpan={6} className="text-xs font-black text-rose-700">Sin calcular</td>:<><td>{f.dias_pagados}</td><td className="text-right">{cop(f.devengado)}</td><td className="text-right">{cop(recargosDe(f))}</td><td className="text-right">{cop(f.deducciones)}</td>
      <td className="text-right font-black">{cop(f.neto)}</td><td className="text-right">{cop(f.costo_empleador)}</td></>}
     <td className="text-right whitespace-nowrap">{!f.bloqueado&&<><button type="button" className="text-xs font-black text-rose-600" onClick={()=>setAbierta(abierta===f.empleado_id?null:f.empleado_id)}>{abierta===f.empleado_id?'Ocultar':'Detalle'}</button>
      <button type="button" className="text-xs font-black text-gray-500 ml-2" onClick={()=>void pdf(f)}>PDF</button></>}</td></tr>
     {abierta===f.empleado_id&&<tr><td colSpan={8} className="bg-gray-50 rounded-xl p-2"><table className="w-full text-xs"><tbody>{f.conceptos.map((l,i)=><tr key={i} className="border-t">
      <td className="py-1 pr-2"><b>{l.label}</b><span className="block text-gray-500">{l.basis}</span></td><td className="text-gray-500 pr-2">{TIPO[l.kind]}</td><td className="text-right font-bold">{cop(Number(l.amount))}</td></tr>)}</tbody></table>
      {f.advertencias.filter(a=>a.severity==='info').map(a=><p key={a.code} className="text-[11px] text-gray-500 mt-1">ⓘ {a.message}</p>)}</td></tr>}</Fragment>)}</tbody></table></div>
  </>}
 </div>;
}

type Param={id:string;clave:string;valor:number;unidad:string;desde:string;hasta:string|null;norma:string;fuente_url:string|null;notas:string|null;verificado_at:string|null};
const UNIDAD:Record<string,(v:number)=>string>={COP:v=>cop(v),PERCENT:v=>`${String(Number(v)).replace('.',',')} %`,HOURS:v=>`${Number(v)} h`,MINUTES:v=>`${Number(v)} min`,
 TIME_OF_DAY:v=>`${String(Math.floor(v/60)).padStart(2,'0')}:${String(v%60).padStart(2,'0')}`,DAYS:v=>`${Number(v)} días`,COUNT:v=>`${Number(v)} SMMLV`};
export function ParametrosLegales(){
 const [ps,setPs]=useState<Param[]|null>(null),[error,setError]=useState(''),[nuevo,setNuevo]=useState<Param|null>(null),[f,setF]=useState({valor:'',desde:'',norma:'',fuente_url:'',notas:''});
 const cargar=useCallback(async()=>{try{setPs((await thGet<{parametros:Param[]}>('parametros')).parametros);}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{const t=setTimeout(()=>void cargar(),0);return()=>clearTimeout(t);},[cargar]);
 const validar=async(id:string)=>{try{await thPost('parametro_validar',{id});void cargar();}catch(e){setError((e as Error).message);}};
 const guardar=async()=>{if(!nuevo)return;try{await thPost('parametro_nuevo',{clave:nuevo.clave,valor:Number(f.valor.replace(',','.')),desde:f.desde,norma:f.norma,fuente_url:f.fuente_url,notas:f.notas});setNuevo(null);void cargar();}catch(e){setError((e as Error).message);}};
 const hoy=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'}).format(new Date());
 return <div className="bg-white rounded-2xl border p-4 space-y-3">
  <p className="font-black text-gray-900">Parámetros legales de la pre-nómina</p>
  <p className="text-xs text-gray-500">Salario mínimo, auxilio, jornada, franja nocturna, recargos, aportes y prestaciones, con su norma y vigencia. Ningún valor está escrito en el código: si falta uno, esa empleada queda «Sin calcular». La contadora revisa cada fila y toca <b>Validar</b>; cuando cambie la ley, <b>Nueva versión</b> (la anterior termina el día antes).</p>
  {error&&<p className="text-sm font-bold text-red-600">{error}</p>}
  {nuevo&&<div className="border rounded-2xl p-3 space-y-2 bg-rose-50/40"><p className="text-sm font-black">Nueva versión de {nuevo.clave}</p>
   <div className="grid sm:grid-cols-2 gap-2"><input className="border rounded-xl px-3 py-2 text-sm" placeholder={`Valor (${nuevo.unidad})`} value={f.valor} onChange={e=>setF({...f,valor:e.target.value})}/>
    <input type="date" className="border rounded-xl px-3 py-2 text-sm" value={f.desde} onChange={e=>setF({...f,desde:e.target.value})}/>
    <input className="border rounded-xl px-3 py-2 text-sm sm:col-span-2" placeholder="Norma (ej.: Decreto 1234 de 2027)" value={f.norma} onChange={e=>setF({...f,norma:e.target.value})}/>
    <input className="border rounded-xl px-3 py-2 text-sm sm:col-span-2" placeholder="Enlace a la norma (opcional)" value={f.fuente_url} onChange={e=>setF({...f,fuente_url:e.target.value})}/></div>
   <div className="flex gap-2"><button type="button" onClick={()=>void guardar()} className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-black">Guardar versión</button><button type="button" onClick={()=>setNuevo(null)} className="px-3 py-2 rounded-xl border text-xs font-black">Cancelar</button></div></div>}
  {!ps?<p className="text-sm text-gray-500">Cargando…</p>:<div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-left text-gray-500"><th className="py-2">Parámetro</th><th>Valor</th><th>Vigencia</th><th>Norma</th><th>Validado</th><th/></tr></thead>
   <tbody>{ps.map(p=>{const vigente=p.desde<=hoy&&(!p.hasta||p.hasta>=hoy);return <tr key={p.id} className={`border-t align-top ${vigente?'':'text-gray-400'}`}><td className="py-1.5 font-bold">{p.clave}</td><td>{(UNIDAD[p.unidad]||String)(Number(p.valor))}</td>
    <td>{p.desde.split('-').reverse().join('/')} – {p.hasta?p.hasta.split('-').reverse().join('/'):'hoy'}</td><td className="max-w-xs">{p.fuente_url?<a href={p.fuente_url} target="_blank" rel="noopener noreferrer" className="underline">{p.norma}</a>:p.norma}{p.notas&&<span className="block text-gray-400">{p.notas}</span>}</td>
    <td>{p.verificado_at?p.verificado_at.split('-').reverse().join('/'):<button type="button" className="font-black text-rose-600" onClick={()=>void validar(p.id)}>Validar</button>}</td>
    <td>{vigente&&!p.hasta&&<button type="button" className="font-black text-gray-600" onClick={()=>{setNuevo(p);setF({valor:'',desde:'',norma:'',fuente_url:'',notas:''});}}>Nueva versión</button>}</td></tr>;})}</tbody></table></div>}
 </div>;
}

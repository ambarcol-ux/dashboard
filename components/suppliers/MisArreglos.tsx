'use client';
import {useState} from 'react';
import {supabase} from '@/lib/supabase';
import {CAMPOS_MEDIDAS,hacerMedida,type Medidas} from '@/lib/medidas-ficha';

export type ArregloPortal={id:string;vestido:string;vestido_nombre:string|null;sede:string|null;contrato:string|null;clienta:string|null;limite:string|null;trabajo:string|null;descripcion:string|null;
 recibido_at:string|null;aviso:string|null;terminado_at:string|null;medidas_finales:Medidas|null;devoluciones:number;
 ficha:{estado:string;vestido:Medidas;clienta:Medidas;notas:string|null;aceptada_at:string|null;firmo:string|null}|null};
const dia=(d:string)=>new Date(`${d.slice(0,10)}T12:00:00`).toLocaleDateString('es-CO',{weekday:'short',day:'numeric',month:'short'});
const diasA=(d:string)=>Math.round((Date.parse(`${d.slice(0,10)}T12:00:00`)-Date.parse(`${new Date(Date.now()-5*3600e3).toISOString().slice(0,10)}T12:00:00`))/864e5);

/** Portal del proveedor › Mis arreglos: la sastre ve las medidas firmadas por la clienta (solo lectura) y marca Recibido, «Esta medida no se puede» o Terminado. */
export default function MisArreglos({arreglos,onDone}:{arreglos:ArregloPortal[];onDone:(msg:string)=>void}){
 const [abierto,setAbierto]=useState<string|null>(arreglos[0]?.id||null),[modo,setModo]=useState<''|'aviso'|'terminado'>(''),[texto,setTexto]=useState(''),[fin,setFin]=useState<Medidas>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const accion=async(id:string,a:string,datos:Record<string,unknown>,msg:string)=>{
  setBusy(true);setError('');const {error:e}=await supabase.rpc('proveedor_arreglo',{p_id:id,p_accion:a,p_datos:datos});setBusy(false);
  if(e)return setError(e.message);setModo('');setTexto('');setFin({});onDone(msg);
 };
 if(!arreglos.length)return <p className="text-sm text-gray-400 font-bold">No tienes arreglos pendientes.</p>;
 return <div className="space-y-3">
  {error&&<p role="alert" className="text-sm font-bold text-rose-700 bg-rose-50 rounded-xl p-3">{error}</p>}
  {arreglos.map(a=>{const d=a.limite?diasA(a.limite):null,color=d===null?'border-gray-100':d<=1?'border-red-300':d<=3?'border-amber-300':'border-emerald-200',ver=abierto===a.id;
   const campos=CAMPOS_MEDIDAS.filter(c=>a.ficha?.clienta?.[c.k]);
   return <div key={a.id} className={`bg-white rounded-2xl border-2 ${color} p-4 space-y-3`}>
    <button type="button" onClick={()=>{setAbierto(ver?null:a.id);setModo('');}} className="w-full text-left">
     <p className="text-sm font-black">{d===null?'':d<=1?'🔴':d<=3?'🟡':'🟢'} {a.limite?`${d!==null&&d<=0?'¡Hoy!':d===1?'Para mañana':`En ${d} días`} · `:''}{a.contrato||'Sin contrato'} · {a.sede}</p>
     <p className="text-xs text-gray-500">Vestido <b>{a.vestido}</b>{a.vestido_nombre?` · ${a.vestido_nombre}`:''}{a.limite?` · entregar en tienda: ${dia(a.limite)}`:''}{a.devoluciones?` · ↩️ devuelto ${a.devoluciones}`:''}</p>
    </button>
    {ver&&<>
     {a.ficha?<>
      <p className={`text-xs font-bold ${a.ficha.estado==='Aceptada'?'text-emerald-700':'text-red-700'}`}>{a.ficha.estado==='Aceptada'?`✅ Medidas firmadas por la clienta${a.ficha.aceptada_at?` el ${new Date(a.ficha.aceptada_at).toLocaleString('es-CO')}`:''}`:`⚠️ La clienta aún no acepta sus medidas: no cortes todavía.`}</p>
      <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-gray-500"><th>Medida</th><th>Vestido hoy</th><th>Clienta</th><th>Hacer</th>{modo==='terminado'&&<th>Quedó</th>}</tr></thead>
       <tbody>{campos.map(c=><tr key={c.k} className="border-t"><td className="py-1.5 font-bold">{c.l}</td><td>{a.ficha!.vestido?.[c.k]||'—'}</td><td>{a.ficha!.clienta[c.k]}</td><td className="font-black text-rose-700">{hacerMedida(c.k,a.ficha!.vestido?.[c.k],a.ficha!.clienta[c.k])}</td>
        {modo==='terminado'&&<td><input inputMode="decimal" value={fin[c.k]||''} onChange={e=>setFin({...fin,[c.k]:e.target.value})} className="w-16 border rounded-lg p-1 text-center" placeholder="cm"/></td>}</tr>)}</tbody></table>
      {a.ficha.notas&&<p className="text-sm">📝 <b>Indicaciones:</b> {a.ficha.notas}</p>}</>
      :<p className="text-sm">{a.trabajo||a.descripcion||'Sin descripción'}</p>}
     {a.trabajo&&a.ficha&&<p className="text-xs text-gray-500 whitespace-pre-line">{a.trabajo}</p>}
     {a.aviso&&<p className="text-xs font-bold text-amber-700">Avisaste: «{a.aviso}». La sede lo consulta con la clienta.</p>}
     {a.terminado_at?<p className="text-xs font-bold text-emerald-700">Marcaste terminado. La sede lo revisa al recibirlo.</p>:<>
      {modo==='aviso'&&<textarea value={texto} onChange={e=>setTexto(e.target.value)} rows={2} placeholder="¿Qué medida no se puede y por qué? (ej.: busto, no hay tela para ampliar 4 cm)" className="w-full border rounded-xl p-2 text-sm"/>}
      <div className="flex flex-wrap gap-2">
       {!modo&&!a.recibido_at&&<button disabled={busy} onClick={()=>void accion(a.id,'recibido',{},'Listo: la sede ve que tienes el vestido.')} className="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black">Recibido</button>}
       {!modo&&<button disabled={busy} onClick={()=>setModo('aviso')} className="px-3 py-2 rounded-xl bg-amber-100 text-amber-800 text-xs font-black">Esta medida no se puede</button>}
       {!modo&&<button disabled={busy} onClick={()=>setModo('terminado')} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black">Terminado</button>}
       {modo==='aviso'&&<button disabled={busy} onClick={()=>void accion(a.id,'no_se_puede',{texto},'Aviso enviado a la sede.')} className="px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-black">Enviar aviso</button>}
       {modo==='terminado'&&<button disabled={busy} onClick={()=>{if(campos.length&&campos.some(c=>!fin[c.k]?.trim()))return setError('Anota cómo quedó cada medida.');void accion(a.id,'terminado',{medidas:campos.length?fin:{general:'ok'}},'Marcado terminado. La sede lo revisa al recibirlo.');}} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black">Confirmar terminado</button>}
       {modo&&<button onClick={()=>{setModo('');setError('');}} className="px-3 py-2 rounded-xl bg-gray-100 text-xs font-bold">Volver</button>}
      </div></>}
    </>}
   </div>;})}
 </div>;
}

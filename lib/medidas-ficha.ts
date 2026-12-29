/** Ficha de medidas del contrato (cláusula SÉPTIMA): medidas de la prenda y de la clienta, en centímetros. */
export const CAMPOS_MEDIDAS=[
 {k:'busto',l:'Busto',largo:false},{k:'cintura',l:'Cintura',largo:false},{k:'cadera',l:'Cadera',largo:false},
 {k:'espalda',l:'Espalda',largo:false},{k:'talle',l:'Talle',largo:true},{k:'largo',l:'Largo',largo:true}] as const;
export type Medidas=Record<string,string>;
export type FichaMedidas={contrato_id:string;token:string;vestido:Medidas;clienta:Medidas;notas:string|null;estado:'Por aceptar'|'Aceptada'|'Corrección'|'Rechazada';
 decision_nota:string|null;nombre_firma:string|null;decision_at:string|null};
const num=(v:unknown)=>{const n=Number(String(v??'').replace(',','.'));return String(v??'').trim()&&Number.isFinite(n)?n:null;};
/** What the seamstress has to do on one measurement: «Entallar 4 cm», «Subir 3 cm», «Sin cambio» or '' when a value is missing. */
export function hacerMedida(campo:string,vestido:unknown,clienta:unknown){
 const v=num(vestido),c=num(clienta);if(v===null||c===null)return '';
 const d=Math.round((c-v)*10)/10,cm=`${Math.abs(d).toLocaleString('es-CO')} cm`;
 if(d===0)return 'Sin cambio';
 const largo=CAMPOS_MEDIDAS.find(f=>f.k===campo)?.largo;
 return largo?(d<0?`Subir ${cm}`:`Bajar ${cm}`):(d<0?`Entallar ${cm}`:`Ampliar ${cm}`);
}
export const medidaValida=(v:unknown)=>{const n=num(v);return n===null||(n>=10&&n<=250);};
/** Text the customer signs on the delivery act (cláusula SÉPTIMA, punto 4). */
export function textoConformidad(estadoPrueba:string|null|undefined,tipoEntrega?:string|null,piezas?:{nombre:string;entregada:boolean}[]|null){
 // Kit de piezas (orden del dueño, 29/12/2026): la clienta firma con qué piezas recibe el vestido.
 const ps=(piezas||[]).filter(p=>p.entregada).map(p=>p.nombre.toLowerCase());
 const kit=ps.length?` La recibo con: ${ps.length===1?ps[0]:`${ps.slice(0,-1).join(', ')} y ${ps[ps.length-1]}`}, y me comprometo a devolverlas.`:'';
 if(tipoEntrega==='PREXV')return 'Recibo la prenda revisada y conforme para la sesión Pre XV.'+kit;
 return (estadoPrueba==='Asistió'
  ?'Me probé la prenda en la prueba final y la recibo conforme con el ajuste realizado.'
  :'Recibo la prenda sin haber hecho la prueba final y acepto el ajuste realizado según las medidas que acepté. Asumo el riesgo de cualquier diferencia, según la cláusula SÉPTIMA de mi contrato.')+kit;
}
/** Warnings (never blocking) when the contract appointments leave no time to adjust or to correct (recommended: measures ~7 days
 *  before the event, final fitting ~3 days before, delivery 1–2 days before). Dates as YYYY-MM-DD. */
export function avisoFechasCitas(medidas?:string|null,prueba?:string|null,entrega?:string|null){
 const d=(a?:string|null,b?:string|null)=>a&&b?Math.round((Date.parse(`${b}T12:00:00`)-Date.parse(`${a}T12:00:00`))/864e5):null;
 const out:string[]=[],mp=d(medidas,prueba),pe=d(prueba,entrega);
 if(mp!==null&&mp<0)out.push('La prueba final quedó antes de la cita de medidas.');
 else if(mp!==null&&mp<3)out.push(`Entre medidas y prueba final hay ${mp===0?'el mismo día':mp===1?'1 día':`${mp} días`}: la sastre tiene muy poco tiempo para ajustar. Lo ideal son 3 días o más.`);
 if(pe!==null&&pe<0)out.push('La entrega quedó antes de la prueba final.');
 else if(pe===0)out.push('La prueba final es el mismo día de la entrega: no habrá tiempo de corregir. Si se puede, deja al menos 1 día entre las dos.');
 return out;
}

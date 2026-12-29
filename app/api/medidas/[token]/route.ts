import {publicServerClient,publicReply,readJson,UUID_RE,validSignature} from '@/lib/public-db';
export const dynamic='force-dynamic';

// Ficha de medidas (cláusula SÉPTIMA): la clienta la revisa en la tablet de la tienda o en su celular y la acepta con firma, pide corrección o la rechaza.
async function cargar(token:string){
 const db=publicServerClient();
 const {data:f}=await db.from('contrato_ficha_medidas').select('contrato_id,token,vestido,clienta,notas,estado,decision_nota,nombre_firma,decision_at,contratos(numero_contrato,cliente_nombre,quinceanera_name,fecha_evento,fecha_prueba_final,sedes(nombre))').eq('token',token).maybeSingle();
 return {db,f};
}
export async function GET(_r:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!UUID_RE.test(token))return publicReply({error:'Enlace inválido.'},400);
 try{const {f}=await cargar(token);if(!f)return publicReply({error:'No encontramos esta ficha de medidas.'},404);
  const k=f.contratos as unknown as {numero_contrato:string;cliente_nombre:string|null;quinceanera_name:string|null;fecha_evento:string|null;fecha_prueba_final:string|null;sedes:{nombre:string}|null};
  return publicReply({estado:f.estado,vestido:f.vestido,clienta:f.clienta,notas:f.notas,decision_nota:f.decision_nota,nombre_firma:f.nombre_firma,decision_at:f.decision_at,
   contrato:k.numero_contrato,clienta_nombre:String(k.cliente_nombre||'').split(' ')[0],quinceanera:k.quinceanera_name,evento:k.fecha_evento,prueba_final:k.fecha_prueba_final,sede:k.sedes?.nombre||''});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!UUID_RE.test(token))return publicReply({error:'Enlace inválido.'},400);
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return publicReply({error:'Solicitud no permitida.'},403);
 let b:{decision?:unknown;nota?:unknown;firma?:unknown;nombre?:unknown};
 try{b=await readJson(request);}catch{return publicReply({error:'Datos no válidos.'},400);}
 const decision=String(b.decision||''),nota=String(b.nota||'').trim().slice(0,600),nombre=String(b.nombre||'').trim().slice(0,120);
 if(!['Aceptada','Corrección','Rechazada'].includes(decision))return publicReply({error:'Elige una opción.'},400);
 if(decision==='Aceptada'&&(nombre.length<3||!validSignature(b.firma)))return publicReply({error:'Escribe tu nombre y firma en el recuadro para aceptar.'},400);
 if(decision!=='Aceptada'&&nota.length<5)return publicReply({error:'Cuéntanos qué medida está mal o por qué no estás de acuerdo.'},400);
 try{const {db,f}=await cargar(token);if(!f)return publicReply({error:'No encontramos esta ficha de medidas.'},404);
  if(f.estado!=='Por aceptar')return publicReply({error:'Esta ficha ya fue respondida. Si necesitas cambiarla, avisa a tu asesora.'},409);
  const {data:ok,error}=await db.from('contrato_ficha_medidas').update({estado:decision,decision_nota:nota||null,firma:decision==='Aceptada'?b.firma:null,nombre_firma:decision==='Aceptada'?nombre:null,decision_at:new Date().toISOString()})
   .eq('token',token).eq('estado','Por aceptar').select('contrato_id').maybeSingle();
  if(error||!ok)return publicReply({error:'No se pudo guardar tu respuesta.'},400);
  await db.from('bitacora_contratos').insert({contrato_id:f.contrato_id,accion:`Medidas: ${decision==='Aceptada'?'aceptadas por la clienta':decision==='Corrección'?'la clienta pidió corrección':'rechazadas por la clienta'}`,detalle:nota||`Firmó ${nombre}.`});
  return publicReply({ok:true});
 }catch{return publicReply({error:'El servicio no está disponible.'},503);}
}

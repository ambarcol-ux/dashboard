import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {randomInt} from 'node:crypto';
export const dynamic='force-dynamic';

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const tempPassword=()=>Array.from({length:12},()=>ALPHABET[randomInt(ALPHABET.length)]).join('');

const SASTRE='Costura y arreglos';
type Db=SupabaseClient;
/** A store leader (asesora_lider) or the franchisee may enable the portal of the seamstresses of their own store (owner's order, 29/12/2026). */
async function sedeLider(db:Db,userId:string){
 const [{data:roles},{data:perfil}]=await Promise.all([db.from('usuarios_roles').select('rol_id').eq('usuario_id',userId),db.from('profiles').select('sede_id,activo').eq('id',userId).maybeSingle()]);
 const ok=(roles||[]).some((r:{rol_id:string})=>['asesora_lider','franquiciado'].includes(r.rol_id));
 return ok&&perfil?.sede_id&&perfil.activo!==false?String(perfil.sede_id):null;
}
async function sastresDeSede(db:Db,sede:string){
 const {data}=await db.from('proveedor_sedes').select('proveedores!inner(id,nombre,correo,usuario_id,estado,tipo_servicio)').eq('sede_id',sede);
 return ((data||[]) as unknown as {proveedores:{id:string;nombre:string;correo:string|null;usuario_id:string|null;estado:string;tipo_servicio:string}}[]).map(x=>x.proveedores).filter(v=>v.tipo_servicio===SASTRE&&v.estado==='Activo');
}
async function quien(request:Request){
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return null;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL!;
 const userDb=createClient(url,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth}=await userDb.auth.getUser(bearer.slice(7));
 return auth.user?{userDb,user:auth.user}:null;
}

/** Seamstresses of the leader's store, for Adaptaciones › «Acceso de la sastre al portal». */
export async function GET(request:Request){
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!service)return reply({error:'El servidor no tiene configurada la llave de servicio.'},503);
 const q=await quien(request);if(!q)return reply({error:'Inicia sesión.'},401);
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const sede=await sedeLider(db,q.user.id);if(!sede)return reply({sastres:[]});
 return reply({sastres:(await sastresDeSede(db,sede)).map(v=>({id:v.id,nombre:v.nombre,correo:v.correo,acceso:!!v.usuario_id}))});
}

/** Creates the supplier's portal login (role 'proveedor') and links it on the supplier file: administration for any supplier,
 *  the store leader or franchisee for the seamstresses of their store (they may also write the e-mail when it is missing). */
export async function POST(request:Request){
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'Solicitud no permitida.'},403);
 const bearer=request.headers.get('authorization')||'';
 if(!bearer.startsWith('Bearer '))return reply({error:'Inicia sesión.'},401);
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL!,service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!service)return reply({error:'El servidor no tiene configurada la llave de servicio.'},503);
 try{
  const body=await request.json().catch(()=>({}));
  const id=String(body?.proveedor_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(id))return reply({error:'Proveedor no válido.'},400);
  // Read the supplier as the signed-in user: RLS only lets administration see it.
  const userDb=createClient(url,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth}=await userDb.auth.getUser(bearer.slice(7));
  if(!auth.user)return reply({error:'Inicia sesión.'},401);
  const {data:esAdmin}=await userDb.rpc('es_admin');
  let {data:supplier}=esAdmin?await userDb.from('proveedores').select('id,nombre,correo,usuario_id,estado').eq('id',id).maybeSingle():{data:null};
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  if(!supplier){
   const sede=await sedeLider(db,auth.user.id);
   const propia=sede?(await sastresDeSede(db,sede)).find(v=>v.id===id):null;
   if(!propia)return reply({error:'Solo administración, la líder de la sede o el franquiciado pueden crear el acceso de su sastre.'},403);
   const correo=String(body?.correo||'').trim().toLowerCase();
   if(!propia.correo&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)){await db.from('proveedores').update({correo}).eq('id',id);propia.correo=correo;}
   supplier=propia;
  }
  if(supplier.usuario_id)return reply({error:'Este proveedor ya tiene usuario.'},409);
  if(supplier.estado!=='Activo')return reply({error:'Activa el proveedor antes de crearle acceso.'},400);
  const email=String(supplier.correo||'').trim().toLowerCase();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return reply({error:'Guarda un correo válido en la ficha del proveedor.'},400);

  const {data:taken}=await db.from('profiles').select('id').ilike('email',email).maybeSingle();
  if(taken)return reply({error:'Ese correo ya pertenece a otro usuario del ERP. Usa un correo distinto para el proveedor.'},409);
  const password=tempPassword();
  const created=await db.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{nombre:supplier.nombre,rol:'proveedor'}});
  if(created.error||!created.data.user)return reply({error:created.error?.message?.includes('already')?'Ese correo ya tiene una cuenta. Usa otro correo.':'No se pudo crear la cuenta.'},400);
  const userId=created.data.user.id;
  const profile=await db.from('profiles').upsert({id:userId,email,nombre:supplier.nombre,rol:'proveedor',activo:true,sede_id:null});
  const link=profile.error?null:await db.from('proveedores').update({usuario_id:userId}).eq('id',id).is('usuario_id',null).select('id');
  if(profile.error||link?.error||!link?.data?.length){
   await db.auth.admin.deleteUser(userId); // roll back the half-created login
   return reply({error:'No se pudo enlazar el usuario. Intenta de nuevo.'},500);
  }
  return reply({ok:true,password});
 }catch{return reply({error:'No se pudo crear el usuario. Intenta de nuevo.'},503);}
}

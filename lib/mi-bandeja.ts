import {supabase} from '@/lib/supabase';

export type Pendiente={clave:string;funcion:string;tipo:string;sede:string|null;titulo:string;detalle:string|null;href:string|null;vence_at:string;estado:'verde'|'amarillo'|'rojo';reasignado:string|null};
export type Bandeja={items:Pendiente[];bloquea:boolean;personas:{id:string;nombre:string}[];avisos_desde?:string;bloqueo_desde?:string};

const KEY='ambar-mi-bandeja';
/** The signed-in person's tray, cached 3 minutes in the tab (every page asks for it). */
export async function loadBandeja(force=false):Promise<Bandeja|null>{
 if(!force&&typeof sessionStorage!=='undefined'){
  try{const c=JSON.parse(sessionStorage.getItem(KEY)||'null') as {at:number;d:Bandeja}|null;if(c&&Date.now()-c.at<180000)return c.d;}catch{/* cache inválido */}
 }
 const {data,error}=await supabase.rpc('mis_pendientes');
 if(error||!data)return null;
 const d=data as Bandeja;
 try{sessionStorage.setItem(KEY,JSON.stringify({at:Date.now(),d}));}catch{/* sin almacenamiento */}
 return d;
}
export const clearBandeja=()=>{try{sessionStorage.removeItem(KEY);}catch{/* sin almacenamiento */}};

/** With the tray mandatory, selling and the modules that resolve her items stay open. */
const SIEMPRE=['/dashboard/mi-bandeja','/contratos','/dashboard/whatsapp','/dashboard/primeras-citas','/dashboard/manuales','/perfil'];
export function abiertoConBandeja(path:string,items:Pendiente[]){
 const clean=path.replace(/(.)\/$/,'$1');
 if(clean==='/dashboard')return true;
 const rutas=[...SIEMPRE,...items.map(i=>(i.href||'').split(/[?#]/)[0]).filter(r=>r&&r!=='/dashboard')];
 return rutas.some(r=>clean===r||clean.startsWith(r+'/'));
}
export const venceTexto=(iso:string)=>{
 const h=Math.round((Date.parse(iso)-Date.now())/3600000);
 if(h<0)return h>-48?`Vencido hace ${-h} h`:`Vencido hace ${Math.round(-h/24)} días`;
 return h<48?`Vence en ${h} h`:`Vence el ${new Date(iso).toLocaleDateString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short'})}`;
};

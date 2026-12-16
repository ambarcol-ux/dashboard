'use client';
import {supabase} from '@/lib/supabase';

async function llamar(body:Record<string,unknown>){
 const {data:s}=await supabase.auth.getSession();
 const r=await fetch('/api/rrhh/documento',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${s.session?.access_token||''}`},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'No se pudo procesar el archivo.');
 return d;
}
/** Uploads a Recursos humanos file into the employee's private folder and returns its path. */
export async function subirDocumentoRrhh(empleado:string,archivo:File){
 const d=await llamar({accion:'subir',empleado_id:empleado,tipo:archivo.type});
 const {error}=await supabase.storage.from('documentos_rrhh').uploadToSignedUrl(d.ruta,d.token,archivo,{contentType:archivo.type});
 if(error)throw error;
 return String(d.ruta);
}
export async function abrirDocumentoRrhh(ruta:string){
 const d=await llamar({accion:'ver',ruta});
 window.open(String(d.url),'_blank','noopener');
}

import {jsPDF} from 'jspdf';
import type {SupabaseClient} from '@supabase/supabase-js';
import {sendEmail,type EmailConnection} from './email-providers';

import {cop,cuentaLink,dia,type CuentaPublica} from './cuentas-cobro-formato';
export * from './cuentas-cobro-formato';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
export const CUENTAS_BUCKET='comprobantes_proveedores';

const marco=(sede:string,titulo:string,cuerpo:string)=>`<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937"><p style="font-size:12px;letter-spacing:.2em;color:#b45309;font-weight:bold">ÁMBAR COUTURE${sede?` · ${esc(sede).toUpperCase()}`:''}</p><h2 style="margin:4px 0 12px">${esc(titulo)}</h2>${cuerpo}</div>`;
const boton=(href:string,texto:string)=>`<p><a href="${href}" style="display:inline-block;background:#7c3aed;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:bold">${esc(texto)}</a></p>`;

type Datos={token:string;consecutivo:number;neto:number;bruto:number;proveedor:string;correo:string;sede:string;servicios:number};
/** Correo al proveedor: su cuenta de cobro armada para revisar y firmar (o el recordatorio del sábado). */
export async function enviarCuentaProveedor(conn:EmailConnection,d:Datos,origin:string,recordatorio=false){
 const link=cuentaLink(origin,d.token),nombre=d.proveedor.split(/\s+/)[0]||'hola';
 const intro=recordatorio?`tu cuenta de cobro N.° ${d.consecutivo} sigue sin firmar. Fírmala hoy para que se te pague este sábado.`
  :`tu cuenta de cobro N.° ${d.consecutivo} con Ámbar Couture ${d.sede} ya está lista: ${d.servicios} servicio(s) por ${cop(d.bruto)}. Revísala y fírmala desde tu celular; se paga el sábado.`;
 const texto=`Hola ${nombre}, ${intro}\n\nNeto a pagar: ${cop(d.neto)}\nRevisar y firmar: ${link}\n\nSi algo no está bien, toca «No estoy de acuerdo» en el mismo enlace y escribe qué falta.`;
 const html=marco(d.sede,recordatorio?'Tu cuenta de cobro está pendiente de firma':'Tu cuenta de cobro está lista para firmar',
  `<p>Hola ${esc(nombre)}, ${esc(intro)}</p><p><b>Neto a pagar:</b> ${cop(d.neto)}</p>${boton(link,'Revisar y firmar')}<p style="font-size:12px;color:#6b7280">Si algo no está bien, toca «No estoy de acuerdo» en el mismo enlace y escribe qué falta. No respondas este correo con datos bancarios.</p>`);
 const r=await sendEmail(conn,{to:d.correo,nombre:d.proveedor,asunto:recordatorio?`Recordatorio: firma tu cuenta de cobro N.° ${d.consecutivo}`:`Tu cuenta de cobro N.° ${d.consecutivo} con Ámbar Couture`,html,texto});
 if(!r.ok)throw Error(`correo a ${d.correo} falló: ${r.error}`);
}

/** Aviso interno (contadora, franquiciado o líderes de la sede). */
export async function avisoInterno(conn:EmailConnection,to:string[],asunto:string,parrafos:string[],link:string,sede=''){
 const texto=`${parrafos.join('\n\n')}\n\n${link}`;
 const html=marco(sede,asunto,parrafos.map(p=>`<p>${esc(p)}</p>`).join('')+boton(link,'Abrir en el ERP'));
 for(const correo of [...new Set(to.filter(x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))]){
  const r=await sendEmail(conn,{to:correo,nombre:null,asunto,html,texto});if(!r.ok)console.error('Aviso de cuentas de cobro:',correo,r.error);}
}

/** Correos de las líderes activas de una sede (para objeciones y devoluciones). */
export async function correosLideres(db:SupabaseClient,sede:string){
 const {data:perfiles}=await db.from('profiles').select('id,email,activo').eq('sede_id',sede);
 const vivos=(perfiles||[]).filter(p=>p.activo!==false&&p.email);
 if(!vivos.length)return [];
 const {data:roles}=await db.from('usuarios_roles').select('usuario_id').eq('rol_id','asesora_lider').in('usuario_id',vivos.map(p=>p.id));
 const ids=new Set((roles||[]).map(r=>r.usuario_id));
 return vivos.filter(p=>ids.has(p.id)).map(p=>String(p.email));
}

/** PDF de la cuenta de cobro firmada (servidor): formato «Ámbar Couture DEBE A», detalle, retención, neto, declaraciones y firma. */
export function cuentaCobroPdf(k:CuentaPublica){
 const doc=new jsPDF({unit:'pt',format:'letter'}),M=48,W=516,H=792;let y=M;
 const t=(s:string,size=10,bold=false,x=M,w=W)=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);
  for(const line of doc.splitTextToSize(s,w) as string[]){if(y>H-M){doc.addPage();y=M;}doc.text(line,x,y);y+=size*1.4;}};
 t(`CUENTA DE COBRO N.° ${k.consecutivo}`,15,true);y+=2;
 t(`Fecha: ${dia(k.firmada_at||k.corte)} · Corte: viernes ${dia(k.corte)}`,9);y+=10;
 t(`${k.empresa.razon_social}${k.empresa.nit?`, NIT ${k.empresa.nit}`:''} (sede ${k.empresa.sede})`,11,true);
 t('DEBE A:',10,true);
 t(`${k.firma_nombre||k.proveedor.nombre}, documento ${k.firma_documento||k.proveedor.documento||''}`,11,true);
 t(`La suma de ${cop(k.neto)} por los siguientes servicios prestados:`,10);y+=6;
 doc.setFontSize(9);doc.setFont('helvetica','bold');doc.text('Fecha',M,y);doc.text('Servicio',M+70,y);doc.text('Contrato / clienta',M+280,y);doc.text('Valor',M+W,y,{align:'right'});y+=6;
 doc.line(M,y,M+W,y);y+=12;doc.setFont('helvetica','normal');
 for(const l of k.detalle){if(y>H-M-40){doc.addPage();y=M;}
  doc.text(dia(l.fecha).replace(/ de \d{4}$/,''),M,y);doc.text((doc.splitTextToSize(l.concepto,200) as string[])[0]||'',M+70,y);
  doc.text((doc.splitTextToSize([l.contrato,l.clienta].filter(Boolean).join(' · '),170) as string[])[0]||'',M+280,y);doc.text(cop(l.valor),M+W,y,{align:'right'});y+=14;}
 doc.line(M,y-6,M+W,y-6);y+=6;
 const fila=(a:string,b:string,bold=false)=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(10);doc.text(a,M+300,y);doc.text(b,M+W,y,{align:'right'});y+=15;};
 fila('Total bruto',cop(k.bruto));if(k.retencion>0)fila('Retención en la fuente',`- ${cop(k.retencion)}`);fila('Neto a pagar',cop(k.neto),true);y+=8;
 t(`Pago a: ${[k.proveedor.banco,k.proveedor.tipo_cuenta,k.proveedor.numero_cuenta].filter(Boolean).join(' · ')||'—'}`,9);y+=6;
 t('Declaraciones del proveedor',10,true);
 t(`${k.no_obligado?'[X]':'[  ]'} No estoy obligado a expedir factura electrónica ni soy responsable de IVA.`,9);
 t(`${k.declarante?'Sí':'No'} soy declarante de renta${k.retencion>0?'; acepto la retención en la fuente aplicada':''}.`,9);
 if(k.pila_path)t('[X] Adjunté mi planilla de seguridad social (PILA) del período.',9);
 t('Declaro que los servicios relacionados fueron prestados y que los datos de esta cuenta son ciertos.',9);y+=8;
 if(k.firma_base64){if(y>H-M-110){doc.addPage();y=M;}try{doc.addImage(k.firma_base64,'PNG',M,y,170,70);}catch{/* firma ilegible: queda el nombre */}y+=78;}
 t(`Firmado electrónicamente por ${k.firma_nombre||''}, documento ${k.firma_documento||''}, el ${k.firmada_at?new Date(k.firmada_at).toLocaleString('es-CO',{timeZone:'America/Bogota'}):''}`,8);
 t(`Documento soporte para la DIAN generado por el ERP de Ámbar Couture · ref. ${k.id}`,7);
 return Buffer.from(doc.output('arraybuffer'));
}

/** Formato y tipos de la cuenta de cobro, sin dependencias de servidor (los usa también la página pública /cuenta-cobro/[token]). */
/** Cuenta de cobro de un proveedor a Ámbar (supabase/migrations/20271003120000_cuentas_cobro_proveedores.sql): el ERP la arma con
 *  el corte del viernes 12:00 m, la contadora o el franquiciado la envía, el proveedor la firma en /cuenta-cobro/[token] y se paga el sábado. */
export type CuentaLinea={clase:'servicio'|'arreglo';id:string;fecha:string|null;concepto:string;contrato:string|null;clienta:string|null;valor:number};
export type CuentaPublica={id:string;consecutivo:number;corte:string;estado:string;bruto:number;retencion:number;neto:number;detalle:CuentaLinea[];
 firmada_at:string|null;firma_nombre:string|null;firma_documento:string|null;firma_base64:string|null;declarante:boolean|null;no_obligado:boolean|null;
 pdf_path:string|null;pila_path:string|null;objecion:string|null;pagada_at:string|null;
 proveedor:{id:string;nombre:string;documento:string|null;correo:string|null;banco:string|null;tipo_cuenta:string|null;numero_cuenta:string|null;declarante:boolean|null;factura_electronica:boolean};
 empresa:{sede:string;razon_social:string;nit:string|null;agente_retenedor:boolean}};

export const cop=(v:number)=>`$${Math.round(Number(v)||0).toLocaleString('es-CO')}`;
export const dia=(v:string|null|undefined)=>v?new Date(String(v).length<=10?`${v}T12:00:00-05:00`:String(v)).toLocaleDateString('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'long',year:'numeric'}):'';
export const cuentaLink=(origin:string,token:string)=>`${origin.replace(/\/$/,'')}/cuenta-cobro/${token}`;

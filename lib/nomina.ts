// Nómina: payroll calculation in the same format as the owner's spreadsheet (Recursos humanos › Nómina).
export type NominaTipo='mensual'|'quincena1'|'quincena2';
export type NominaEmpleado={id:string;nombre:string;documento:string;cargo:string;sede_id:string;sueldo_basico:number;auxilio_transporte:boolean|null;usuario_id?:string|null;activo?:boolean};
export type NominaEntrada={dias:number;otros_devengos?:number;otras_deducciones?:number;nota?:string|null};
export type NominaLinea={empleado_id:string;dias:number;basico:number;aux_transporte:number;otros_devengos:number;devengado:number;cesantias:number;int_cesantias:number;prima:number;vacaciones:number;salud:number;pension:number;otras_deducciones:number;total_deducciones:number;neto:number;nota:string|null};

const peso=(n:number)=>Math.round(Number.isFinite(n)?n:0);
const pos=(n:unknown)=>{const v=Number(n);return Number.isFinite(v)&&v>0?v:0;};

export const NOMINA_TIPOS:Record<NominaTipo,string>={mensual:'Mensual',quincena1:'1.ª quincena (1 al 15)',quincena2:'2.ª quincena (16 a fin de mes)'};

// Days of a full period (commercial month of 30 days).
export function diasPeriodo(tipo:NominaTipo){return tipo==='mensual'?30:15;}

export function rangoPeriodo(mes:string,tipo:NominaTipo){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))throw new Error('Mes inválido');
 const [y,m]=mes.split('-').map(Number);const fin=new Date(Date.UTC(y,m,0)).getUTCDate();
 const d=(n:number)=>`${mes}-${String(n).padStart(2,'0')}`;
 return tipo==='quincena1'?{desde:d(1),hasta:d(15)}:tipo==='quincena2'?{desde:d(16),hasta:d(fin)}:{desde:d(1),hasta:d(fin)};
}

// Transport allowance: forced yes/no, or automatic for salaries up to 2 minimum wages.
export function tieneAuxilio(e:Pick<NominaEmpleado,'sueldo_basico'|'auxilio_transporte'>,smmlv:number){
 return e.auxilio_transporte===true||(e.auxilio_transporte==null&&e.sueldo_basico<=2*smmlv);
}

export function calcularLinea(e:NominaEmpleado,x:NominaEntrada,cfg:{smmlv:number;auxilio:number;tipo:NominaTipo}):NominaLinea{
 const dias=Math.max(0,Math.min(diasPeriodo(cfg.tipo),Math.floor(Number(x.dias)||0)));
 const basico=peso(e.sueldo_basico*dias/30);
 const aux_transporte=tieneAuxilio(e,cfg.smmlv)?peso(cfg.auxilio*dias/30):0;
 const otros_devengos=peso(pos(x.otros_devengos));
 const devengado=basico+aux_transporte+otros_devengos;
 const cesantias=peso(devengado/12);
 const int_cesantias=peso(cesantias*0.12);
 const prima=peso(devengado/12);
 const vacaciones=peso(basico/24);
 const ibc=basico+otros_devengos;
 const salud=peso(ibc*0.04),pension=peso(ibc*0.04);
 const otras_deducciones=peso(pos(x.otras_deducciones));
 const total_deducciones=salud+pension+otras_deducciones;
 return {empleado_id:e.id,dias,basico,aux_transporte,otros_devengos,devengado,cesantias,int_cesantias,prima,vacaciones,salud,pension,otras_deducciones,total_deducciones,neto:devengado-total_deducciones,nota:(x.nota||'').trim()||null};
}

const SUMAS=['basico','aux_transporte','otros_devengos','devengado','cesantias','int_cesantias','prima','vacaciones','salud','pension','otras_deducciones','total_deducciones','neto'] as const;
export type NominaTotales=Record<typeof SUMAS[number],number>&{personas:number};
export function totalesNomina(lineas:Partial<NominaLinea>[]):NominaTotales{
 const t={personas:lineas.length} as NominaTotales;
 for(const k of SUMAS)t[k]=lineas.reduce((s,l)=>s+(Number(l[k])||0),0);
 return t;
}

// CSV in the column order of the payroll spreadsheet (opens in Excel with ; and UTF-8 BOM).
export function nominaCsv(filas:(Partial<NominaLinea>&{nombre:string;documento:string;cargo:string;sueldo_basico:number;sede?:string})[]){
 const cols=['NOMBRE','No DOCUMENTO','CARGO','SEDE','SUELDO BASICO','DIAS TRAB.','BASICO','AUX. TRANS','DEVENGADO','CESANTIAS','INT. CESA','PRIMA','VACACIONES','SALUD','PENSION','OTRAS DEDUC.','TOTAL DEDUC','NETO A PAGAR'];
 const q=(v:unknown)=>{const s=String(v??'');return /[;"\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
 const row=(f:typeof filas[number])=>[f.nombre,f.documento,f.cargo,f.sede||'',f.sueldo_basico,f.dias,f.basico,f.aux_transporte,f.devengado,f.cesantias,f.int_cesantias,f.prima,f.vacaciones,f.salud,f.pension,f.otras_deducciones,f.total_deducciones,f.neto].map(q).join(';');
 const t=totalesNomina(filas);
 const total=['TOTAL','','','','','',t.basico,t.aux_transporte,t.devengado,t.cesantias,t.int_cesantias,t.prima,t.vacaciones,t.salud,t.pension,t.otras_deducciones,t.total_deducciones,t.neto].join(';');
 return '﻿'+[cols.join(';'),...filas.map(row),total].join('\r\n');
}

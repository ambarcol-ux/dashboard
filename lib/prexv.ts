export const prexvServices = [
  { id: 'fotos', label: 'Fotos', name: 'prexv_fotografo', person: 'Nombre del fotógrafo', confirmed: 'prexv_fotografo_agendado', confirmation: 'Fotógrafo agendado', date: 'fecha_fotografia' },
  { id: 'maquillaje', label: 'Maquillaje', name: 'prexv_maquilladora', person: 'Nombre de la maquilladora', confirmed: 'prexv_maquilladora_agendada', confirmation: 'Maquilladora agendada', date: 'fecha_maquillaje' },
  { id: 'locacion', label: 'Locación', name: 'prexv_locacion', person: 'Nombre de la locación', confirmed: 'prexv_locacion_confirmada', confirmation: 'Locación confirmada', date: 'fecha_pre_xv' },
] as const;
export type PrexvComponent = typeof prexvServices[number]['id'];
export type PrexvData = {
  prexv_componentes?: PrexvComponent[] | null;
  prexv_fotografo?: string | null;
  prexv_maquilladora?: string | null;
  prexv_locacion?: string | null;
  prexv_fotografo_agendado?: boolean | null;
  prexv_maquilladora_agendada?: boolean | null;
  prexv_locacion_confirmada?: boolean | null;
  fecha_pre_xv?: string | null;
  fecha_fotografia?: string | null;
  fecha_maquillaje?: string | null;
  tipo_evento?: string | null;
};
// El vestido ya salió y regresó del Pre XV, y el evento (otra fecha, aún futura) sigue pendiente: no se cierra el contrato.
export function enFasePrexv(c:{entregado_prexv?:boolean|null;entregado_evento?:boolean|null;fecha_pre_xv?:string|null;fecha_evento?:string|null}):boolean{
  if(!c.entregado_prexv||c.entregado_evento||!c.fecha_pre_xv||!c.fecha_evento)return false;
  const hoy=new Date().toLocaleDateString('en-CA',{timeZone:'America/Bogota'});
  return c.fecha_pre_xv.slice(0,10)<c.fecha_evento.slice(0,10)&&hoy<c.fecha_evento.slice(0,10);
}
export const prexvFields = ['prexv_componentes', ...prexvServices.flatMap(s => [s.name, s.confirmed])] as const;
export const hasPrexv = (data: PrexvData) => Boolean(data.prexv_componentes?.length || data.fecha_pre_xv || ['prexv', 'ambos'].includes(data.tipo_evento?.toLowerCase() || '') || prexvServices.some(s => data[s.name]));
export const needsPrexvReview = (data: PrexvData) => data.prexv_componentes == null && hasPrexv(data);
export const includedPrexv = (data: PrexvData) => prexvServices.filter(s => data.prexv_componentes?.includes(s.id));
export function prexvPending(data: PrexvData): string[] {
  if (needsPrexvReview(data)) return ['Revisar componentes PRE-XV contratados'];
  return includedPrexv(data).filter(s => !data[s.confirmed]).map(s => s.confirmation);
}
export function prexvSummary(data: PrexvData): string {
  if (needsPrexvReview(data)) return 'PRE-XV · Revisar componentes';
  const included = includedPrexv(data);
  if (!included.length) return 'Sin servicios PRE-XV';
  const pending = prexvPending(data).length;
  return `${included.map(s => s.label).join(' + ')} · ${pending ? `${pending} por confirmar` : 'Confirmado'}`;
}

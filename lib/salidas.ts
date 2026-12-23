/** «Salidas de dinero»: one menu entry and one tab bar for the three money-out screens; each tab follows its own panel permission. */
export const SALIDAS=[
 {id:'gastos',label:'Gastos',href:'/dashboard/gastos'},
 {id:'pagos_fijos',label:'Pagos fijos',href:'/dashboard/pagos-fijos'},
 {id:'proveedores-pagos',label:'Proveedores',href:'/dashboard/proveedores/pagos'},
] as const;
/** Tabs of the Gastos screen shown in the same «Salidas de dinero» bar (one level of navigation). */
export const SALIDAS_GASTOS=[
 {v:'gastos',label:'Gastos'},{v:'sedes',label:'Entre sedes'},{v:'socios',label:'Préstamos de socios'},{v:'resultados',label:'Estado de resultados'},
] as const;
export const SALIDAS_DESCRIPCION='Todo lo que sale de la plata de Ámbar: gastos, pagos fijos, proveedores, movimientos entre sedes y préstamos de socios, con su estado de resultados.';

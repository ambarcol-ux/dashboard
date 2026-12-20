/** «Salidas de dinero»: one menu entry and one tab bar for the three money-out screens; each tab follows its own panel permission. */
export const SALIDAS=[
 {id:'gastos',label:'Gastos, sedes y socios',href:'/dashboard/gastos'},
 {id:'pagos_fijos',label:'Pagos fijos de sede',href:'/dashboard/pagos-fijos'},
 {id:'proveedores-pagos',label:'Pagos a proveedores',href:'/dashboard/proveedores/pagos'},
] as const;

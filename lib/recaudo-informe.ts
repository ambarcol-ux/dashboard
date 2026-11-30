/** Real collection report of a store and period (Reportes y Estadísticas): the same figures as the «Recaudado del periodo (real)»
 *  card, line by line, to download as PDF (for the franchisee) or Excel (to match against the bank statement). No deposits. */
export type RecaudoAbono = { fecha: string; contrato: string; clienta: string; valor: number; medio: string; ajuste: boolean };
export type RecaudoOtro = { fecha: string; concepto: string; valor: number; medio: string; venta: boolean };
export type RecaudoInforme = { sede: string; desde: string; hasta: string; abonos: RecaudoAbono[]; otros: RecaudoOtro[] };

const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO');
const fecha = (d: string) => d.split('-').reverse().join('/');
const medioCorto = (m: string) => /efectivo/i.test(m) && /transfer/i.test(m) ? 'Mixto (transferencia y efectivo)' : /efectivo/i.test(m) ? 'Efectivo' : /transfer/i.test(m) ? 'Transferencia' : /tarjeta|dat[aá]fono/i.test(m) ? 'Tarjeta' : (m || 'Otro');

export function resumenRecaudo(r: RecaudoInforme) {
  const sum = <T,>(l: T[], v: (x: T) => number) => l.reduce((t, x) => t + v(x), 0);
  const abonos = sum(r.abonos.filter(a => !a.ajuste), a => a.valor), ajustes = sum(r.abonos.filter(a => a.ajuste), a => a.valor);
  const ventas = sum(r.otros.filter(o => o.venta), o => o.valor), otros = sum(r.otros.filter(o => !o.venta), o => o.valor);
  const medios = new Map<string, { n: number; v: number }>();
  for (const x of [...r.abonos, ...r.otros]) { const k = medioCorto(x.medio), m = medios.get(k) || { n: 0, v: 0 }; m.n++; m.v += x.valor; medios.set(k, m); }
  return { abonos, ajustes, ventas, otros, total: abonos + ajustes + ventas + otros, medios: [...medios.entries()].sort((a, b) => b[1].v - a[1].v) };
}

const nombreArchivo = (r: RecaudoInforme, ext: string) => `recaudo-${r.sede.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}-${r.desde}-a-${r.hasta}.${ext}`;

export async function descargarRecaudoExcel(r: RecaudoInforme) {
  const { default: writeXlsxFile } = await import('write-excel-file');
  const s = resumenRecaudo(r), b = (value: string) => ({ value, fontWeight: 'bold' as const }), v = (value: string | number) => ({ value });
  const rows = [
    [b(`Recaudo real · ${r.sede} · ${fecha(r.desde)} al ${fecha(r.hasta)}`)], [v('Sin depósitos en garantía ni base de caja')], [],
    [b('Concepto'), b('Valor (COP)')],
    [v('Abonos de contratos'), v(s.abonos)], [v('Abonos registrados tarde (ajuste)'), v(s.ajustes)], [v('Ventas de vestidos'), v(s.ventas)], [v('Otros ingresos'), v(s.otros)], [b('Total recaudado'), { value: s.total, fontWeight: 'bold' as const }], [],
    [b('Medio de pago'), b('Movimientos'), b('Valor (COP)')], ...s.medios.map(([m, x]) => [v(m), v(x.n), v(x.v)]), [],
    [b('Abonos de contratos')], [b('Fecha'), b('Contrato'), b('Clienta'), b('Valor (COP)'), b('Medio'), b('Nota')],
    ...r.abonos.map(a => [v(fecha(a.fecha)), v(a.contrato), v(a.clienta), v(a.valor), v(medioCorto(a.medio)), v(a.ajuste ? 'Registrado tarde (ya estaba en Siigo)' : '')]), [],
    [b('Ventas y otros ingresos')], [b('Fecha'), b('Concepto'), b('Valor (COP)'), b('Medio')],
    ...r.otros.map(o => [v(fecha(o.fecha)), v(o.concepto), v(o.valor), v(medioCorto(o.medio))]),
  ];
  await writeXlsxFile(rows, { fileName: nombreArchivo(r, 'xlsx') });
}

export async function descargarRecaudoPdf(r: RecaudoInforme) {
  const { jsPDF } = await import('jspdf');
  const s = resumenRecaudo(r), doc = new jsPDF({ unit: 'pt', format: 'letter' }), M = 40, W = 612 - 2 * M, H = 792;
  let y = M;
  const salto = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const texto = (t: string, size: number, bold = false, color = 20) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color);
    for (const line of doc.splitTextToSize(t, W) as string[]) { salto(size * 1.4); doc.text(line, M, y); y += size * 1.4; } };
  const tabla = (cols: { t: string; w: number; der?: boolean }[], filas: string[][], negrillaUltima = false) => {
    const fila = (celdas: string[], bold: boolean, fondo: boolean) => {
      salto(18); if (fondo) { doc.setFillColor(245, 240, 242); doc.rect(M, y - 11, W, 16, 'F'); }
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(9); doc.setTextColor(30);
      let x = M; celdas.forEach((c, i) => { const col = cols[i], txt = (doc.splitTextToSize(c, col.w - 6) as string[])[0] || ''; doc.text(txt, col.der ? x + col.w - 14 : x + 2, y, { align: col.der ? 'right' : 'left' }); x += col.w; });
      y += 16; };
    fila(cols.map(c => c.t), true, true);
    filas.forEach((f, i) => fila(f, negrillaUltima && i === filas.length - 1, false));
    y += 8; };
  texto('ÁMBAR COUTURE', 9, true, 150);
  y += 8;
  texto(`Recaudo real · ${r.sede}`, 18, true);
  texto(`Del ${fecha(r.desde)} al ${fecha(r.hasta)} · sin depósitos en garantía ni base de caja`, 10, false, 90);
  y += 6;
  texto(`Total recaudado: ${cop(s.total)}`, 14, true);
  y += 4;
  tabla([{ t: 'Concepto', w: 380 }, { t: 'Valor (COP)', w: W - 380, der: true }], [
    ['Abonos de contratos', cop(s.abonos)], ...(s.ajustes ? [['Abonos registrados tarde (ya estaban en Siigo)', cop(s.ajustes)]] : []),
    ...(s.ventas ? [['Ventas de vestidos', cop(s.ventas)]] : []), ...(s.otros ? [['Otros ingresos', cop(s.otros)]] : []), ['Total recaudado', cop(s.total)]], true);
  texto('Por medio de pago', 12, true);
  tabla([{ t: 'Medio', w: 260 }, { t: 'Movimientos', w: 120, der: true }, { t: 'Valor (COP)', w: W - 380, der: true }], s.medios.map(([m, x]) => [m, String(x.n), cop(x.v)]));
  texto(`Abonos de contratos (${r.abonos.length})`, 12, true);
  tabla([{ t: 'Fecha', w: 60 }, { t: 'Contrato', w: 85 }, { t: 'Clienta', w: 170 }, { t: 'Valor (COP)', w: 90, der: true }, { t: 'Medio', w: W - 405 }],
    r.abonos.map(a => [fecha(a.fecha), a.contrato, a.clienta, cop(a.valor), medioCorto(a.medio) + (a.ajuste ? ' (tarde)' : '')]));
  if (r.otros.length) {
    texto(`Ventas y otros ingresos (${r.otros.length})`, 12, true);
    tabla([{ t: 'Fecha', w: 60 }, { t: 'Concepto', w: 255 }, { t: 'Valor (COP)', w: 90, der: true }, { t: 'Medio', w: W - 405 }], r.otros.map(o => [fecha(o.fecha), o.concepto, cop(o.valor), medioCorto(o.medio)]));
  }
  texto(`Generado desde el ERP el ${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })}. «(tarde)» = pago que ya estaba en Siigo y se registró después en el ERP.`, 8, false, 120);
  doc.save(nombreArchivo(r, 'pdf'));
}

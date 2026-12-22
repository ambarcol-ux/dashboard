/** Shared «Descargar» report for Finance screens (like Siigo): the same table the user sees, as Excel (numbers kept as numbers)
 *  or PDF (Ámbar header, store, period, who downloaded it, table and totals). Built in the browser; nothing is stored. */
import { supabase } from '@/lib/supabase';

export type ReporteCelda = string | number | null | undefined;
export type ReporteColumna = { t: string; tipo?: 'texto' | 'dinero' | 'numero'; ancho?: number };
export type ReporteTabla = { titulo?: string; columnas: ReporteColumna[]; filas: ReporteCelda[][]; totales?: ReporteCelda[] };
/** A payment support (photo or PDF in Storage) attached at the end of the PDF when downloading «PDF con soportes». */
export type ReporteSoporte = { titulo: string; path: string; bucket?: string; abrir?: () => Promise<string | null> };
export type Reporte = {
  titulo: string; sede?: string; periodo?: string; nota?: string;
  resumen?: [string, ReporteCelda][];
  tablas: ReporteTabla[];
  archivo: string;
  soportes?: ReporteSoporte[];
};

const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO');
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const texto = (c: ReporteCelda, tipo?: ReporteColumna['tipo']) => c == null || c === '' ? '' : typeof c === 'number' ? (tipo === 'numero' ? c.toLocaleString('es-CO') : cop(c)) : String(c);
const ahora = () => new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });

async function quien() {
  try {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return '';
    const { data: p } = await supabase.from('profiles').select('nombre').eq('id', data.user.id).maybeSingle();
    return (p as { nombre?: string } | null)?.nombre || data.user.email || '';
  } catch { return ''; }
}

export const sumaColumna = (filas: ReporteCelda[][], i: number) => filas.reduce((t, f) => t + (typeof f[i] === 'number' ? (f[i] as number) : 0), 0);

export async function descargarReporteExcel(r: Reporte) {
  const { default: writeXlsxFile } = await import('write-excel-file');
  const b = (value: string) => ({ value, fontWeight: 'bold' as const });
  const celda = (c: ReporteCelda, tipo?: ReporteColumna['tipo'], bold = false) => {
    const base = typeof c === 'number' && tipo !== 'texto' ? { value: c, type: Number, ...(tipo === 'dinero' ? { format: '#,##0' } : {}) } : { value: c == null ? '' : String(c) };
    return bold ? { ...base, fontWeight: 'bold' as const } : base;
  };
  const usuario = await quien();
  const rows: unknown[][] = [[b(`Ámbar Couture · ${r.titulo}`)]];
  if (r.sede || r.periodo) rows.push([{ value: [r.sede, r.periodo].filter(Boolean).join(' · ') }]);
  rows.push([{ value: `Descargado el ${ahora()}${usuario ? ` por ${usuario}` : ''}` }]);
  if (r.nota) rows.push([{ value: r.nota }]);
  if (r.resumen?.length) { rows.push([]); rows.push([b('Resumen'), b('Valor')]); r.resumen.forEach(([k, v]) => rows.push([{ value: k }, celda(v, 'dinero')])); }
  for (const t of r.tablas) {
    rows.push([]);
    if (t.titulo) rows.push([b(t.titulo)]);
    rows.push(t.columnas.map(c => b(c.t)));
    t.filas.forEach(f => rows.push(t.columnas.map((c, i) => celda(f[i], c.tipo))));
    if (t.totales) rows.push(t.columnas.map((c, i) => celda(t.totales![i], c.tipo, true)));
  }
  const ancho = Math.max(2, ...r.tablas.map(t => t.columnas.length));
  const columns = Array.from({ length: ancho }, (_, i) => ({ width: Math.max(12, ...r.tablas.map(t => t.columnas[i]?.ancho || (t.columnas[i]?.tipo === 'texto' || !t.columnas[i]?.tipo ? 26 : 16))) }));
  // write-excel-file needs a cell object for every slot; blank rows become one empty cell.
  await writeXlsxFile(rows.map(f => f.length ? f : [{ value: '' }]) as never, { columns, fileName: `${r.archivo}.xlsx` } as never);
}

/** Photo of a support, scaled down (max 1600 px, JPEG) so the PDF stays light. Null if it is not an image. */
async function imagenSoporte(s: ReporteSoporte): Promise<{ data: string; w: number; h: number } | null | 'pdf'> {
  const url = s.abrir ? await s.abrir() : s.bucket ? (await supabase.storage.from(s.bucket).createSignedUrl(s.path, 300)).data?.signedUrl : null;
  if (!url) return null;
  const res = await fetch(url); if (!res.ok) return null;
  const blob = await res.blob();
  if (blob.type === 'application/pdf' || /\.pdf$/i.test(s.path)) return 'pdf';
  if (!blob.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic)$/i.test(s.path)) return null;
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); if (!g) return null;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/jpeg', 0.8), w: c.width, h: c.height };
}

export async function descargarReportePdf(r: Reporte, opciones: { conSoportes?: boolean } = {}) {
  const { jsPDF } = await import('jspdf');
  const usuario = await quien();
  const cols = Math.max(...r.tablas.map(t => t.columnas.length), 2);
  const horizontal = cols > 5;
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: horizontal ? 'landscape' : 'portrait' });
  const PW = horizontal ? 792 : 612, PH = horizontal ? 612 : 792, M = 36, W = PW - 2 * M;
  let y = M;
  const salto = (h: number) => { if (y + h > PH - M) { doc.addPage(); y = M; } };
  const linea = (t: string, size: number, bold = false, color = 20) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color);
    for (const l of doc.splitTextToSize(t, W) as string[]) { salto(size * 1.4); doc.text(l, M, y); y += size * 1.4; }
  };
  const tabla = (t: ReporteTabla) => {
    const pesos = t.columnas.map(c => c.ancho || (c.tipo === 'dinero' || c.tipo === 'numero' ? 14 : 22));
    const total = pesos.reduce((a, b) => a + b, 0), anchos = pesos.map(p => (p / total) * W);
    const fila = (celdas: string[], bold: boolean, fondo: boolean) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(8);
      const partes = celdas.map((c, i) => (doc.splitTextToSize(c, anchos[i] - 6) as string[]).slice(0, 3));
      const alto = Math.max(1, ...partes.map(p => p.length)) * 10 + 6;
      salto(alto);
      if (fondo) { doc.setFillColor(245, 240, 242); doc.rect(M, y - 9, W, alto, 'F'); }
      doc.setTextColor(30);
      let x = M;
      partes.forEach((p, i) => {
        const der = t.columnas[i].tipo === 'dinero' || t.columnas[i].tipo === 'numero';
        p.forEach((l, j) => doc.text(l, der ? x + anchos[i] - 3 : x + 3, y + j * 10, { align: der ? 'right' : 'left' }));
        x += anchos[i];
      });
      doc.setDrawColor(230); doc.line(M, y + alto - 9, M + W, y + alto - 9);
      y += alto;
    };
    if (t.titulo) { y += 4; linea(t.titulo, 11, true); }
    fila(t.columnas.map(c => c.t), true, true);
    if (!t.filas.length) linea('Sin movimientos.', 9, false, 120);
    t.filas.forEach(f => fila(t.columnas.map((c, i) => texto(f[i], c.tipo)), false, false));
    if (t.totales) fila(t.columnas.map((c, i) => texto(t.totales![i], c.tipo)), true, true);
    y += 6;
  };
  linea('ÁMBAR COUTURE', 9, true, 150);
  y += 4;
  linea(r.titulo, 16, true);
  if (r.sede || r.periodo) linea([r.sede, r.periodo].filter(Boolean).join(' · '), 10, false, 90);
  if (r.nota) linea(r.nota, 9, false, 110);
  if (r.resumen?.length) {
    y += 4;
    tabla({ columnas: [{ t: 'Resumen', ancho: 60 }, { t: 'Valor', tipo: 'dinero', ancho: 30 }], filas: r.resumen.map(([k, v]) => [k, v]) });
  }
  r.tablas.forEach(tabla);
  linea(`Descargado del ERP el ${ahora()}${usuario ? ` por ${usuario}` : ''}.`, 8, false, 120);
  // «PDF con soportes»: each support on its own page after the report, with its payment as the title.
  if (opciones.conSoportes && r.soportes?.length) {
    for (const [i, s] of r.soportes.entries()) {
      doc.addPage(); y = M;
      linea(`Soporte ${i + 1} de ${r.soportes.length}`, 9, true, 150);
      linea(s.titulo, 11, true);
      y += 4;
      let img: Awaited<ReturnType<typeof imagenSoporte>> = null;
      try { img = await imagenSoporte(s); } catch { img = null; }
      if (img && img !== 'pdf') {
        const maxW = W, maxH = PH - M - y - 24, k = Math.min(maxW / img.w, maxH / img.h);
        doc.addImage(img.data, 'JPEG', M + (maxW - img.w * k) / 2, y, img.w * k, img.h * k);
      } else linea(img === 'pdf' ? 'Este soporte es un archivo PDF: ábrelo desde el ERP (botón Comprobante).' : 'No se pudo cargar este soporte: ábrelo desde el ERP.', 10, false, 110);
    }
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(150); doc.text(`Página ${i} de ${n}`, PW - M, PH - 18, { align: 'right' }); }
  doc.save(`${r.archivo}.pdf`);
}

export const nombreArchivo = (...partes: (string | undefined | null)[]) => partes.filter(Boolean).map(p => slug(String(p))).join('-');

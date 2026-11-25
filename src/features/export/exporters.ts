// Exportação para Excel (XLSX), CSV e PDF. Bibliotecas carregadas sob demanda.
import { downloadBlob } from '@/lib/utils';

export interface Column<T> { header: string; value: (row: T) => string | number | null | undefined; type?: 'money' | 'number' | 'date' | 'text' | 'pct' }
export interface SheetSpec<T = unknown> { name: string; rows: T[]; columns: Column<T>[] }

function csvEscape(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'number' ? v.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 12 }) : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV no padrão brasileiro (separador ";" e vírgula decimal) com BOM para abrir corretamente no Excel. */
export function exportCSV<T>(spec: SheetSpec<T>, filename: string) {
  const lines = [spec.columns.map((c) => csvEscape(c.header)).join(';')];
  for (const r of spec.rows) lines.push(spec.columns.map((c) => csvEscape(c.value(r))).join(';'));
  downloadBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), filename);
}

export async function exportXLSX(sheets: SheetSpec<any>[], filename: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = sheets.map((s) => [
    s.columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const, backgroundColor: '#D1FAE5' })),
    ...s.rows.map((r) => s.columns.map((c) => {
      const v = c.value(r);
      if (v == null || v === '') return null;
      if (c.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
        const [y, m, d] = v.slice(0, 10).split('-').map(Number);
        return { value: new Date(Date.UTC(y, m - 1, d)), type: Date, format: 'dd/mm/yyyy' };
      }
      if (typeof v === 'number') return { value: v, type: Number, format: c.type === 'money' ? '#,##0.00' : c.type === 'pct' ? '0.00' : undefined };
      return { value: String(v), type: String };
    })),
  ]);
  // write-excel-file v4: várias planilhas = lista de { data, sheet, columns }; retorna { toBlob, toFile }
  const result = writeXlsxFile(sheets.map((s, i) => ({
    data: data[i],
    sheet: s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31),
    columns: s.columns.map((c) => ({ width: Math.max(12, Math.min(40, c.header.length + 4)) })),
  })) as never);
  const blob = await (result as unknown as { toBlob: () => Promise<Blob> }).toBlob();
  downloadBlob(blob, filename);
}

export interface PdfSection { title: string; head: string[]; body: (string | number)[][]; note?: string }

export async function exportPDF(title: string, subtitle: string, summary: [string, string][], sections: PdfSection[], filename: string) {
  const [{ jsPDF }, autoTable] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(5, 8, 15);
  doc.rect(0, 0, w, 70, 'F');
  doc.setTextColor(16, 185, 129);
  doc.setFontSize(18);
  doc.text('InvestControl', 40, 32);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(title, 40, 52);
  doc.setFontSize(8);
  doc.text(subtitle, w - 40, 52, { align: 'right' });
  doc.setTextColor(20, 20, 20);
  let y = 92;
  if (summary.length) {
    autoTable.default(doc, {
      startY: y, theme: 'plain', styles: { fontSize: 9, cellPadding: 3 },
      body: summary.map(([k, v]) => [k, v]), columnStyles: { 0: { fontStyle: 'bold', cellWidth: 200 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
  }
  for (const s of sections) {
    if (y > 720) { doc.addPage(); y = 50; }
    doc.setFontSize(11);
    doc.text(s.title, 40, y);
    autoTable.default(doc, {
      startY: y + 6, head: [s.head], body: s.body.map((r) => r.map((c) => String(c))),
      styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [6, 95, 70] }, alternateRowStyles: { fillColor: [240, 253, 244] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
    if (s.note) { doc.setFontSize(7); doc.setTextColor(100); doc.text(doc.splitTextToSize(s.note, w - 80), 40, y); doc.setTextColor(20); y += 18; }
    y += 8;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(120);
    doc.text(`Gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · Não constitui recomendação de investimento · Página ${i}/${pages}`, 40, doc.internal.pageSize.getHeight() - 20);
  }
  doc.save(filename);
}

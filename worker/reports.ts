import { zipSync, strToU8 } from 'fflate';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { decimal, total, type Row } from './domain.js';
const headers = ['Date', 'Title', 'Category', 'Payment method', 'Amount (INR)', 'Notes'];
const safe = (s: unknown) => {
  const t = String(s ?? '');
  return /^[\s]*[=+\-@\t\r]/.test(t) ? "'" + t : t;
};
const xml = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
export async function report(rows: Row[], format: string, label: string): Promise<Response> {
  const data = rows.map((r) => [
    r.date,
    safe(r.title),
    r.category,
    r.payment_method,
    String(r.amount),
    safe(r.notes),
  ]);
  let bytes: Uint8Array, mime: string;
  if (format === 'csv') {
    bytes = strToU8(
      '\ufeff' +
        [headers, ...data]
          .map((row) => row.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(','))
          .join('\r\n'),
    );
    mime = 'text/csv; charset=utf-8';
  } else if (format === 'xlsx') {
    const sheet =
      '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="15" customWidth="1"/><col min="2" max="4" width="28" customWidth="1"/><col min="5" max="5" width="22" customWidth="1"/><col min="6" max="6" width="50" customWidth="1"/></cols><sheetData>' +
      [headers, ...data]
        .map(
          (row, i) =>
            `<row r="${i + 1}">` +
            row
              .map((v, j) =>
                i > 0 && j === 4
                  ? `<c r="E${i + 1}" s="1"><v>${xml(v)}</v></c>`
                  : `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`,
              )
              .join('') +
            '</row>',
        )
        .join('') +
      `</sheetData><autoFilter ref="A1:F${data.length + 1}"/></worksheet>`;
    const files: Record<string, string> = {
      '[Content_Types].xml':
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Expenses" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml':
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      'xl/worksheets/sheet1.xml': sheet,
    };
    bytes = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else {
    const pdf = await PDFDocument.create(),
      font = await pdf.embedFont(StandardFonts.Helvetica),
      bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    pdf.setTitle('SmartSpend expense report');
    // Standard PDF fonts are Latin-only; preserve every character in CSV/XLSX.
    const printable = (s: string) => s.replace(/₹/g, 'INR ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
    const wrap = (s: string, width: number) => {
      const lines: string[] = [];
      let line = '';
      for (const c of printable(s)) {
        if (font.widthOfTextAtSize(line + c, 9) > width) {
          lines.push(line);
          line = '';
        }
        line += c;
      }
      lines.push(line);
      return lines;
    };
    const widths = [70, 155, 105, 100, 95],
      x = [35, 105, 260, 365, 465];
    let page = pdf.addPage([595, 842]),
      y = 0,
      pageNo = 0;
    const header = () => {
      pageNo++;
      page.drawText('SmartSpend | Expense report', {
        x: 35,
        y: 800,
        size: 18,
        font: bold,
        color: rgb(0.08, 0.15, 0.27),
      });
      page.drawText(printable(label), { x: 35, y: 777, size: 10, font });
      page.drawText(`${rows.length} transactions | Total: INR ${decimal(total(rows))}`, {
        x: 35,
        y: 757,
        size: 11,
        font: bold,
      });
      headers
        .slice(0, 5)
        .forEach((h, i) => page.drawText(h, { x: x[i], y: 730, size: 9, font: bold }));
      page.drawText(`Page ${pageNo}`, { x: 35, y: 25, size: 9, font });
      y = 709;
    };
    header();
    for (const row of data) {
      const lines = row.slice(0, 5).map((v, i) => wrap(String(v), widths[i] - 8));
      const count = Math.max(...lines.map((l) => l.length));
      for (let i = 0; i < count; i++) {
        if (y < 50) {
          page = pdf.addPage([595, 842]);
          header();
        }
        for (let j = 0; j < 5; j++)
          if (lines[j][i]) page.drawText(lines[j][i], { x: x[j], y, size: 9, font });
        y -= 12;
      }
      y -= 12;
    }
    bytes = await pdf.save();
    mime = 'application/pdf';
  }
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="smartspend-report.${format}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

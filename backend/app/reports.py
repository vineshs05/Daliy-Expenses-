import csv
import io
from decimal import Decimal
from xml.sax.saxutils import escape
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer
from .analytics import total

def safe_cell(value):
    text = str(value or '')
    return "'"+text if text.lstrip().startswith(('=','+','-','@','\t','\r')) else text

def make_report(rows, format, label):
    headers=['Date','Title','Category','Payment method','Amount (INR)','Notes']
    data=[[r['date'],safe_cell(r['title']),r['category'],r['payment_method'],str(r['amount']),safe_cell(r.get('notes',''))] for r in rows]
    if format=='csv':
        out=io.StringIO(); writer=csv.writer(out); writer.writerow(headers); writer.writerows(data)
        return ('\ufeff'+out.getvalue()).encode('utf-8'),'text/csv; charset=utf-8'
    out=io.BytesIO()
    if format=='xlsx':
        wb=Workbook(); ws=wb.active; ws.title='Expenses'; ws.append(headers)
        for row in data:
            row[4]=Decimal(row[4]); ws.append(row)
        for cell in ws[1]: cell.font=Font(bold=True,color='FFFFFF'); cell.fill=PatternFill('solid',fgColor='142743')
        for c,width in zip('ABCDEF',[15,35,25,22,22,55]): ws.column_dimensions[c].width=width
        for row in ws.iter_rows(min_row=2): row[4].number_format='#,##0.00'
        ws.freeze_panes='A2'; ws.auto_filter.ref=ws.dimensions
        wb.save(out)
        return out.getvalue(),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    styles=getSampleStyleSheet()
    doc=SimpleDocTemplate(out,title='SmartSpend expense report',rightMargin=30,leftMargin=30)
    items=[Paragraph('SmartSpend | Expense report',styles['Title']),Paragraph(escape(label),styles['Normal']),Spacer(1,15),
           Paragraph(f'{len(rows)} transactions · Total: INR {total(rows):,.2f}',styles['Heading2'])]
    table_data=[headers[:5]]+[[Paragraph(escape(str(c)),styles['Normal']) for c in row[:5]] for row in data]
    t=Table(table_data,colWidths=[72,150,108,100,105],repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e9eef8')),('VALIGN',(0,0),(-1,-1),'TOP'),('BOTTOMPADDING',(0,0),(-1,-1),10),('TOPPADDING',(0,0),(-1,-1),8),('LINEBELOW',(0,0),(-1,-1),0.4,colors.HexColor('#dce3ef'))]))
    items.append(t); doc.build(items)
    return out.getvalue(),'application/pdf'

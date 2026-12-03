from datetime import date
from decimal import Decimal
from io import BytesIO
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from openpyxl import load_workbook
from app.analytics import analyze,total
from app.models import Expense,Settings
from app.main import app,db
from app.reports import make_report

def expense(amount='150.25',day='2026-12-01',**kw):
    return dict(title='Lunch',amount=amount,date=day,category='Food & Dining',payment_method='UPI',time='12:30',notes='',**kw)

def test_exact_decimal_sum():
    assert total([expense('0.10'),expense('0.20')])==Decimal('0.30')

def test_year_week_month_and_previous_boundaries():
    rows=[expense('10','2025-12-29'),expense('20','2026-01-01'),expense('30','2026-01-04'),expense('99','2026-01-05')]
    result=analyze(rows,[],date(2026,1,1),'2026-01')
    assert result['week']==60
    assert result['year']==149
    assert result['previous_month']==10
    assert result['month']==149
    assert result['today']==20

def test_leap_month_average_and_negative_savings():
    result=analyze([expense('29','2024-02-01')],[],date(2024,3,1),'2024-02')
    assert result['daily_average']==1
    assert result['savings']==-29
    assert len(result['daily'])==29

def test_empty_data_has_no_invented_insights():
    r=analyze([],[],date(2026,12,1),'2026-12')
    assert r['insights']==[] and r['highest'] is None and r['month']==0

@pytest.mark.parametrize('amount',['-1','0','NaN','Infinity','1.001','1000000000000'])
def test_invalid_amounts(amount):
    with pytest.raises(ValidationError): Expense(**expense(amount))

def test_timezone_and_owner_injection_rejected():
    with pytest.raises(ValidationError): Settings(timezone='not/a/timezone')
    with pytest.raises(ValidationError): Expense(**expense(user_id='someone-else'))
    assert Settings(timezone='Asia/Kolkata').timezone=='Asia/Kolkata'

def test_reports_use_records_and_neutralize_spreadsheet_formula():
    row=expense();row['title']='=HYPERLINK("bad")'
    csv,mime=make_report([row],'csv','Test')
    assert b"'=HYPERLINK" in csv and b'150.25' in csv
    xlsx,_=make_report([row],'xlsx','Test');wb=load_workbook(BytesIO(xlsx));assert wb.active['B2'].data_type=='s';assert wb.active['E2'].value==150.25
    pdf,_=make_report([row]*90,'pdf','2026-12-01 to 2026-12-31');assert pdf.startswith(b'%PDF-') and len(pdf)>1000

def test_unauthenticated_api_denied():
    client=TestClient(app)
    for method,path in [('get','/snapshot?month=2026-12'),('post','/records/expenses'),('get','/backup'),('get','/reports/csv?start=2026-01-01&end=2026-12-31')]:
        assert getattr(client,method)(path).status_code==401

class FakeDatabase:
    user_id='11111111-1111-4111-8111-111111111111'
    def __init__(self): self.rows=[]
    async def request(self,method,path,body=None,params=None,headers=None):
        if method=='POST': self.rows.append({'id':'33333333-3333-4333-8333-333333333333',**body});return self.rows[-1:]
        if method=='PATCH': self.rows[0].update(body);return self.rows
        if method=='DELETE': old=self.rows;self.rows=[];return old
        return self.rows

def test_api_crud_validates_money_and_forces_authenticated_owner():
    fake=FakeDatabase();app.dependency_overrides[db]=lambda:fake
    try:
        client=TestClient(app)
        r=client.post('/records/expenses',json=expense());assert r.status_code==201
        assert fake.rows[0]['user_id']==fake.user_id and fake.rows[0]['amount']=='150.25'
        assert client.post('/records/expenses',json=expense(user_id='forged')).status_code==422
        assert client.post('/records/expenses',json=expense(receipt_path='someone/file.png')).status_code==422
        id=fake.rows[0]['id'];assert client.put('/records/expenses/'+id,json=expense('99.01')).status_code==200
        assert fake.rows[0]['amount']=='99.01'
        assert client.delete('/records/expenses/'+id).status_code==200 and fake.rows==[]
    finally: app.dependency_overrides.clear()

from .models import SaveExpense
import asyncio
import json
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo
import httpx
from fastapi import FastAPI, Depends, HTTPException, Query, UploadFile, File, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.encoders import jsonable_encoder
from .db import Database, config
from .models import Expense, Income, Budget, Recurring, Settings, Profile, PayRecurring, Backup, SavedExpense, SavedIncome, SavedRecurring
from .analytics import analyze
from .reports import make_report

app=FastAPI(title='SmartSpend API',version='1.0.0')
app.add_middleware(CORSMiddleware,allow_origins=config.cors_origins,allow_credentials=False,allow_methods=['GET','POST','PUT','DELETE'],allow_headers=['Authorization','Content-Type'])
bearer=HTTPBearer(auto_error=False)

@app.middleware('http')
async def secure_headers(request: Request, call_next):
    if request.headers.get('content-length','').isdigit() and int(request.headers['content-length'])>25*1024*1024:
        return JSONResponse(status_code=413,content={'detail':'Request exceeds 25 MB.'})
    response=await call_next(request)
    response.headers['Cache-Control']='no-store'
    response.headers['X-Content-Type-Options']='nosniff'
    return response

async def db(credentials: HTTPAuthorizationCredentials | None=Depends(bearer)):
    if not credentials: raise HTTPException(401,'Sign in to continue.')
    if not config.supabase_url or not config.supabase_publishable_key: raise HTTPException(503,'Supabase is not configured on the API server.')
    async with httpx.AsyncClient(timeout=15) as client:
        try:
            r=await client.get(config.supabase_url+'/auth/v1/user',headers={'apikey':config.supabase_publishable_key,'Authorization':f'Bearer {credentials.credentials}'})
        except httpx.RequestError: raise HTTPException(503,'Authentication service is unavailable.')
    if r.status_code!=200: raise HTTPException(401,'Your session has expired. Sign in again.')
    return Database(credentials.credentials,r.json()['id'])

def exact(value):
    return JSONResponse(content=jsonable_encoder(value,custom_encoder={Decimal:lambda d:format(d,'f')}))

@app.get('/health')
async def health(): return {'status':'ok','configured':bool(config.supabase_url and config.supabase_publishable_key)}

@app.get('/snapshot')
async def snapshot(month: str=Query(pattern=r'^\d{4}-(0[1-9]|1[0-2])$'), d: Database=Depends(db)):
    try: date.fromisoformat(month+'-01')
    except ValueError: raise HTTPException(422,'Invalid calendar month.')
    expenses,income,budgets,rules,settings,profile=await asyncio.gather(
        d.all('expenses'),d.all('income'),d.all('budgets'),d.all('recurring_transactions'),
        d.request('GET','user_settings',params={'user_id':f'eq.{d.user_id}'}),d.request('GET','users',params={'id':f'eq.{d.user_id}'}))
    preferences=settings[0] if settings else Settings().model_dump()
    today=datetime.now(ZoneInfo(preferences['timezone'])).date()
    return exact({'expenses':expenses,'income':income,'budgets':budgets,'recurring_transactions':rules,
        'settings':preferences,'profile':profile[0] if profile else {'display_name':''},'today':today,
        'summary':analyze(expenses,income,today,month)})

MODELS={'expenses':Expense,'income':Income,'budgets':Budget,'recurring_transactions':Recurring}

def owned_receipt(data,user_id):
    path=data.get('receipt_path')
    if path and (not path.startswith(user_id+'/') or '..' in path): raise HTTPException(422,'Invalid receipt path.')

async def validate_record(table,request,user_id):
    from pydantic import ValidationError
    try: record=MODELS[table].model_validate(await request.json()).model_dump(mode='json')
    except (ValidationError,ValueError) as e:
        raise HTTPException(422,'Invalid fields. Check the amount, dates and required values.') from e
    owned_receipt(record,user_id)
    return record

TableName=Literal['expenses','income','budgets','recurring_transactions']
@app.post('/records/{table}',status_code=201)
async def create(table: TableName, request: Request, d: Database=Depends(db)):
    record=await validate_record(table,request,d.user_id)
    return await d.request('POST',table,body={**record,'user_id':d.user_id})

@app.put('/records/{table}/{record_id}')
async def update(table: TableName, record_id: UUID, request: Request, d: Database=Depends(db)):
    record=await validate_record(table,request,d.user_id)
    rows=await d.request('PATCH',table,body=record,params={'id':f'eq.{record_id}','user_id':f'eq.{d.user_id}'})
    if not rows: raise HTTPException(404,'Record not found.')
    return rows

@app.delete('/records/{table}/{record_id}')
async def delete(table: TableName, record_id: UUID, d: Database=Depends(db)):
    rows=await d.request('DELETE',table,params={'id':f'eq.{record_id}','user_id':f'eq.{d.user_id}'})
    if not rows: raise HTTPException(404,'Record not found.')
    return {'deleted':True}

@app.post('/recurring/{record_id}/pay')
async def pay(record_id: UUID, payload: PayRecurring, d: Database=Depends(db)):
    return await d.request('POST','rpc/pay_recurring',body={'rule_id':str(record_id),'expected_date':payload.expected_date.isoformat()})

@app.put('/settings')
async def settings(payload: Settings,d: Database=Depends(db)):
    return await d.request('POST','user_settings',body={**payload.model_dump(),'user_id':d.user_id},headers={'Prefer':'resolution=merge-duplicates,return=representation'})

@app.put('/profile')
async def profile(payload: Profile,d: Database=Depends(db)):
    return await d.request('PATCH','users',body=payload.model_dump(),params={'id':f'eq.{d.user_id}'})

@app.post('/receipts')
async def upload(file: UploadFile=File(...),d: Database=Depends(db)):
    data=await file.read(5242881)
    if len(data)>5242880: raise HTTPException(413,'Receipt images must be smaller than 5 MB.')
    signatures={'image/jpeg':data.startswith(b'\xff\xd8\xff'),'image/png':data.startswith(b'\x89PNG\r\n\x1a\n'),'image/webp':data.startswith(b'RIFF') and data[8:12]==b'WEBP'}
    if not signatures.get(file.content_type): raise HTTPException(422,'Upload a JPEG, PNG or WebP image.')
    ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.content_type]
    path=f'{d.user_id}/{uuid4()}.{ext}'
    async with httpx.AsyncClient(timeout=30) as client:
        try:
            r=await client.post(config.supabase_url+'/storage/v1/object/receipts/'+path,content=data,
                headers={'apikey':config.supabase_publishable_key,'Authorization':f'Bearer {d.token}','Content-Type':file.content_type})
        except httpx.RequestError: raise HTTPException(503,'Receipt storage unavailable.')
    if r.status_code>=400: raise HTTPException(400,'Receipt upload failed. Check the storage migration.')
    return {'path':path}

@app.get('/receipts')
async def receipt(path: str,d: Database=Depends(db)):
    owned_receipt({'receipt_path':path},d.user_id)
    async with httpx.AsyncClient(timeout=30) as client:
        try:
            r=await client.get(config.supabase_url+'/storage/v1/object/authenticated/receipts/'+path,
                headers={'apikey':config.supabase_publishable_key,'Authorization':f'Bearer {d.token}'})
        except httpx.RequestError: raise HTTPException(503,'Receipt storage unavailable.')
    if r.status_code!=200: raise HTTPException(404,'Receipt not found.')
    return Response(r.content,media_type=r.headers.get('content-type','application/octet-stream'))

@app.get('/reports/{format}')
async def report(format: Literal['csv','xlsx','pdf'],start: date,end: date,category: str | None=None,d: Database=Depends(db)):
    if end<start: raise HTTPException(422,'End date must follow start date.')
    params={'and':f'(date.gte.{start},date.lte.{end})','order':'date.desc,id.asc'}
    if category: params['category']=f'eq.{category}'
    rows=await d.all('expenses',params)
    content,mime=make_report(rows,format,f'{start} to {end} | {category or "All categories"}')
    return Response(content,media_type=mime,headers={'Content-Disposition':f'attachment; filename="smartspend-{start}-{end}.{format}"'})

@app.get('/backup')
async def backup(d: Database=Depends(db)):
    tables=await asyncio.gather(*(d.all(t) for t in ('expenses','income','recurring_transactions','budgets')))
    preferences=await d.request('GET','user_settings',params={'user_id':f'eq.{d.user_id}'})
    def clean(rows,model): return [{k:v for k,v in r.items() if k in model.model_fields} for r in rows]
    result=Backup(version=1,owner_id=d.user_id,expenses=clean(tables[0],SavedExpense),income=clean(tables[1],SavedIncome),
        recurring_transactions=clean(tables[2],SavedRecurring),budgets=clean(tables[3],Budget),
        settings={k:v for k,v in (preferences[0] if preferences else Settings().model_dump()).items() if k in Settings.model_fields})
    return Response(result.model_dump_json(),media_type='application/json',headers={'Content-Disposition':'attachment; filename="smartspend-backup.json"'})

@app.post('/restore')
async def restore(payload: Backup,d: Database=Depends(db)):
    if str(payload.owner_id)!=d.user_id: raise HTTPException(403,'Restore a backup belonging to this account.')
    for record in payload.expenses: owned_receipt(record.model_dump(),d.user_id)
    await d.request('POST','rpc/restore_backup',body={'payload':payload.model_dump(mode='json')})
    return {'restored':True}

@app.post('/expenses/save')
async def save_expense(payload: SaveExpense, d: Database=Depends(db)):
    owned_receipt(payload.expense.model_dump(), d.user_id)
    return await d.request('POST', 'rpc/save_expense', body={'payload': payload.model_dump(mode='json')})

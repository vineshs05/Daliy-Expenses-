import json
import httpx
from fastapi import HTTPException
from pydantic_settings import BaseSettings, SettingsConfigDict

class Config(BaseSettings):
    supabase_url: str = ''
    supabase_publishable_key: str = ''
    cors_origins: list[str] = ['http://localhost:5173','http://127.0.0.1:5173']
    model_config = SettingsConfigDict(env_file='.env', extra='ignore')

config = Config()

class Database:
    def __init__(self, token: str, user_id: str):
        self.token, self.user_id = token, user_id

    async def request(self, method, path, body=None, params=None, headers=None):
        async with httpx.AsyncClient(timeout=30) as client:
            try:
                r = await client.request(method, config.supabase_url + '/rest/v1/' + path,
                    headers={'apikey':config.supabase_publishable_key,'Authorization':f'Bearer {self.token}',
                             'Prefer':'return=representation', **(headers or {})}, json=body, params=params)
            except httpx.RequestError:
                raise HTTPException(503, 'Database is temporarily unavailable. Please retry.')
        if r.status_code >= 400:
            if r.status_code == 409: raise HTTPException(409, 'This record conflicts with an existing record.')
            if r.status_code in (401,403): raise HTTPException(403, 'Access denied. Sign in again.')
            raise HTTPException(400, 'Database rejected this change. Check your data and database setup.')
        # Parse decimals as strings to avoid precision loss across JSON boundaries.
        return json.loads(r.text, parse_float=str) if r.content else None

    async def all(self, table, params=None):
        rows, offset = [], 0
        while True:
            chunk = await self.request('GET',table,params={'select':'*','user_id':f'eq.{self.user_id}',
                'order':'id.asc','limit':1000,'offset':offset, **(params or {})})
            rows.extend(chunk)
            if len(chunk)<1000: return rows
            offset += len(chunk)

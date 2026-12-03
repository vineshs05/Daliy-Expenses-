import { describe, it, expect } from 'vitest';
import handler from '../api/index';
describe('Vercel API adapter', () => {
  it('routes the health endpoint through Vercel rewrites', async () => {
    const response = await handler.fetch(new Request('https://app.example/api?__path=health'));
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe('ok');
  });
  it('requires authentication for expense writes after rewriting', async () => {
    const response = await handler.fetch(new Request('https://app.example/api?__path=expenses', {method:'POST',body:'{}',headers:{'Content-Type':'application/json'}}));
    expect(response.status).toBe(401);
    expect((await response.json()).detail).toBe('Sign in to continue.');
  });
});

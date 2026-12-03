import assets from 'smartspend:assets';
import { handleApi, type Env } from './api.js';
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, env);
    if (!['GET', 'HEAD'].includes(request.method))
      return new Response('Method not allowed', { status: 405 });
    const asset =
      assets[url.pathname === '/' ? '/index.html' : url.pathname] ||
      (url.pathname.includes('.') ? undefined : assets['/index.html']);
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(
      request.method === 'HEAD' ? null : Uint8Array.from(atob(asset.body), (c) => c.charCodeAt(0)),
      {
        headers: {
          'Content-Type': asset.type,
          'Cache-Control': url.pathname.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
        },
      },
    );
  },
};

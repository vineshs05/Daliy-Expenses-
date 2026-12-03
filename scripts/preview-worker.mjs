import http from 'node:http';
import worker from '../dist/server/index.js';
const server = http.createServer(async (req, res) => {
  try {
    const parts = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts);
    const request = new Request('http://127.0.0.1:8787' + req.url, {
      method: req.method,
      headers: req.headers,
      ...(body.length ? { body, duplex: 'half' } : {}),
    });
    const response = await worker.fetch(request, {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Preview error');
  }
});
server.listen(8787, '127.0.0.1', () =>
  console.log('SmartSpend hosted-backend preview: http://127.0.0.1:8787'),
);

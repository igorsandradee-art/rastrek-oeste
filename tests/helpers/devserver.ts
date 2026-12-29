// Servidor local de demonstração: build estático + /api com o handler real sobre Postgres local.
// Uso: E2E_DATABASE_URL=... npx tsx tests/helpers/devserver.ts
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pgSupabase } from './pgSupabase';
import { __setDb } from '../../netlify/functions/_lib/core';
import handler from '../../netlify/functions/api';
import { localGateway } from './localGateway';

__setDb(pgSupabase(process.env.E2E_DATABASE_URL!));
const dist = path.resolve('dist');
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html', '.png': 'image/png', '.webp': 'image/webp' };
// Prévia completa: com LOCAL_GATEWAY_PASSWORD definido, /sb/* atende o painel (login de contas fictícias e dados sob RLS).
const gw = process.env.LOCAL_GATEWAY_PASSWORD ? localGateway(process.env.E2E_DATABASE_URL!, { password: process.env.LOCAL_GATEWAY_PASSWORD }) : null;
http.createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost:8888');
  if (gw && url.pathname.startsWith('/sb/')) return gw(req, res, url);
  if (url.pathname.startsWith('/api/')) {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const r = await handler(new Request(url, { method: req.method, headers: req.headers as any, body: chunks.length ? Buffer.concat(chunks) : undefined }), { ip: '127.0.0.1' } as any);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  let f = path.join(dist, url.pathname);
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(8888, () => console.log('http://localhost:8888'));

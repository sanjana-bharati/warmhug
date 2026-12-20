/**
 * Local integration server for UI verification only (not shipped):
 * real WarmHug Lambda handler + in-memory DynamoDB + local "S3" + scripted "Bedrock".
 * Also serves the built frontend. JWT claims are read from unsigned test tokens.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { deps } from '../../backend/src/deps.ts';
import { handler, routes } from '../../backend/src/handler.ts';
import { FakeDynamo } from '../../backend/test/fakeDynamo.ts';

const PORT = 8787;
const DIST = path.resolve(process.argv[2] ?? 'dist');
const db = new FakeDynamo();
const objects = new Map<string, { contentType: string; bytes: Uint8Array }>();
let aiCategory = 'Jackets';
let nowShift = 0;

Object.assign(deps, {
  table: 'local', bucket: 'local', db,
  now: () => new Date(Date.now() + nowShift),
  signGet: async (key: string) => `http://localhost:${PORT}/s3/${encodeURIComponent(key)}`,
  presignPost: async (key: string) => ({ url: `http://localhost:${PORT}/upload`, fields: { key } }),
  objectExists: async (key: string) => objects.has(key),
  readObject: async (key: string) => objects.get(key)!,
  converse: async (content: any[]) => {
    const prompt = JSON.stringify(content.at(-1));
    if (prompt.includes('verification team')) return JSON.stringify({ confidence: 0.72, issues: ['Registration date is partly illegible'], summary: 'Mostly consistent; one field hard to read.' });
    return JSON.stringify({ itemName: 'Navy quilted puffer jacket', category: aiCategory, colour: 'Navy blue', features: ['Hood', 'Zip front', 'Quilted'], description: 'Warm quilted jacket with a hood and full zip.', isWinterItem: true, confidence: 'high' });
  },
  addToGroup: async () => {},
});

const routeList = Object.keys(routes).map(k => {
  const [method, p] = k.split(' ');
  return { key: k, method, re: new RegExp('^' + p.replace('{id}', '([^/]+)') + '$') };
});

function claimsFrom(auth?: string) {
  if (!auth) return undefined;
  try { return JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()); } catch { return undefined; }
}

async function api(method: string, url: URL, body: string, auth?: string) {
  const r = routeList.find(x => x.method === method && x.re.test(url.pathname));
  const m = r ? url.pathname.match(r.re) : null;
  const claims = claimsFrom(auth);
  if (r && !['GET /donations', 'GET /impact'].includes(r.key) && !claims) return { statusCode: 401, body: JSON.stringify({ message: 'Unauthorized' }) };
  return handler({
    routeKey: r ? r.key : `${method} ${url.pathname}`, body: body || undefined,
    pathParameters: m?.[1] ? { id: decodeURIComponent(m[1]) } : undefined,
    queryStringParameters: Object.fromEntries(url.searchParams), requestContext: claims ? { authorizer: { jwt: { claims } } } : {},
  });
}

function multipart(buf: Buffer, boundary: string) {
  const parts: Record<string, { value: Buffer; type?: string }> = {};
  for (const raw of buf.toString('latin1').split(`--${boundary}`)) {
    const i = raw.indexOf('\r\n\r\n');
    if (i < 0) continue;
    const head = raw.slice(0, i);
    const name = head.match(/name="([^"]+)"/)?.[1];
    if (!name) continue;
    parts[name] = { value: Buffer.from(raw.slice(i + 4, raw.length - 2), 'latin1'), type: head.match(/Content-Type: (.+)/i)?.[1]?.trim() };
  }
  return parts;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url!, `http://localhost:${PORT}`);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }

  if (url.pathname.startsWith('/__dev/')) {
    if (url.pathname === '/__dev/put-object') { const { key, file } = JSON.parse(body.toString()); objects.set(key, { contentType: 'image/jpeg', bytes: fs.readFileSync(file) }); }
    if (url.pathname === '/__dev/shift') nowShift = Number(url.searchParams.get('ms'));
    if (url.pathname === '/__dev/ai') aiCategory = url.searchParams.get('category') ?? 'Jackets';
    res.writeHead(200).end('ok'); return;
  }
  if (url.pathname === '/upload' && req.method === 'POST') {
    const parts = multipart(body, String(req.headers['content-type']).split('boundary=')[1]);
    const key = parts.key.value.toString();
    objects.set(key, { contentType: parts['Content-Type']?.value.toString() ?? parts.file.type ?? 'image/jpeg', bytes: new Uint8Array(parts.file.value) });
    res.writeHead(204).end(); return;
  }
  if (url.pathname.startsWith('/s3/')) {
    const o = objects.get(decodeURIComponent(url.pathname.slice(4)));
    if (!o) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': o.contentType }).end(Buffer.from(o.bytes)); return;
  }
  if (url.pathname.startsWith('/api/')) {
    const apiUrl = new URL(url.toString()); apiUrl.pathname = url.pathname.slice(4);
    const out = await api(req.method!, apiUrl, body.toString(), req.headers.authorization);
    res.writeHead(out.statusCode, { 'content-type': 'application/json' }).end(out.body); return;
  }
  // Static SPA
  let file = path.join(DIST, url.pathname);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[ext] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
server.listen(PORT, () => console.log(`listening on ${PORT}`));

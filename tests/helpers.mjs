// Startet einen lokalen Worker (wrangler dev) mit frischer, lokaler D1-Datenbank.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const ROOT = new URL('..', import.meta.url).pathname;
const env = { ...process.env, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', WRANGLER_SEND_METRICS: 'false' };

export async function startWorker({ vars = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fk-test-'));
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'familienkalender', '--local', '--persist-to', dir],
    { cwd: ROOT, env, stdio: 'pipe' });
  const port = 18000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${port}`;
  const args = ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false'];
  // Tests nutzen nie die echte Domain: Absender und App-Adresse leer, außer der Test setzt sie.
  for (const [k, v] of Object.entries({ MAIL_FROM: '', APP_URL: base, ...vars })) args.push('--var', `${k}:${v}`);
  const proc = spawn('npx', args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const started = Date.now();
  while (true) {
    try {
      const r = await fetch(base + '/api/rev');
      if (r.status === 401) break;
    } catch {}
    if (Date.now() - started > 60000) {
      stop();
      throw new Error('Worker startet nicht:\n' + log);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  function stop() {
    try { process.kill(-proc.pid, 'SIGTERM'); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
  return { base, stop, log: () => log };
}

// Ein „Browser“ mit eigenem Cookie.
export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }
  async req(method, path, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(this.base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set) {
      const v = set.split(';')[0];
      this.cookie = v.endsWith('=') ? '' : v;
    }
    let data = null;
    const t = await r.text();
    try { data = JSON.parse(t); } catch { data = t; }
    return { status: r.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  patch(p, b = {}) { return this.req('PATCH', p, b); }
  put(p, b = {}) { return this.req('PUT', p, b); }
  del(p) { return this.req('DELETE', p); }
}

// Eindeutige Zugangsdaten für Tests.
let n = 0;
export const PASSWORD = 'geheim-123';
export function creds() {
  n += 1;
  return { email: `test${process.pid}-${n}-${Math.random().toString(36).slice(2, 7)}@example.org`, password: PASSWORD };
}

// Legt eine Familie an und liefert den angemeldeten Client.
export async function makeFamily(base, familyName = 'Familie Test', name = 'Anna', color = '#1e88e5') {
  const c = new Client(base);
  c.creds = creds();
  const r = await c.post('/api/families', { familyName, name, color, ...c.creds });
  if (r.status !== 201) throw new Error('Familie anlegen fehlgeschlagen: ' + JSON.stringify(r));
  const me = await c.get('/api/me');
  c.me = me.data;
  return c;
}

// Kleiner lokaler Ersatz für die Angebots-API.
export async function startMockServer(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

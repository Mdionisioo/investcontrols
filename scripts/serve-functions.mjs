// Desenvolvimento/testes: executa as Edge Functions com o Deno do host (que usa o proxy de rede
// do ambiente) e expõe todas em http://127.0.0.1:54399/functions/v1/<nome>.
// Em produção as funções rodam no Supabase (npx supabase functions deploy).
import { spawn, execSync } from 'node:child_process';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import http from 'node:http';

const root = new URL('../supabase/functions/', import.meta.url).pathname;
const status = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const fileEnv = existsSync(`${root}.env`)
  ? Object.fromEntries(readFileSync(`${root}.env`, 'utf8').split('\n').filter((l) => l && !l.startsWith('#') && l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  : {};
const names = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(`${root}${d.name}/index.ts`)).map((d) => d.name);
const ports = {};
names.forEach((name, i) => {
  const port = 8100 + i;
  ports[name] = port;
  const child = spawn('npx', ['deno', 'run', '--allow-net', '--allow-env', '--allow-read', `${root}${name}/index.ts`], {
    env: {
      ...process.env, ...fileEnv, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, DENO_CERT: process.env.DENO_CERT ?? '/root/.ccr/ca-bundle.crt',
      SUPABASE_URL: status.API_URL, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: status.ANON_KEY,
      CRON_SECRET: fileEnv.CRON_SECRET ?? process.env.CRON_SECRET ?? 'local-cron-secret',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  child.on('exit', (c) => console.log(`[${name}] saiu (${c})`));
});
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
http.createServer((req, res) => {
  const m = /^\/functions\/v1\/([^/?]+)(.*)$/.exec(req.url ?? '');
  if (req.method === 'OPTIONS') { res.writeHead(200, cors); res.end('ok'); return; }
  if (!m || !ports[m[1]]) { res.writeHead(404, cors); res.end('not found'); return; }
  const up = http.request({ host: '127.0.0.1', port: ports[m[1]], path: m[2] || '/', method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers["access-control-allow-origin"] ? r.headers : { ...r.headers, ...cors });
    r.pipe(res);
  });
  up.on('error', (e) => { res.writeHead(502, cors); res.end(String(e)); });
  req.pipe(up);
}).listen(54399, process.env.FUNCTIONS_HOST ?? '127.0.0.1', () => console.log(`Funções em http://127.0.0.1:54399/functions/v1/ → ${JSON.stringify(ports)}`));

// Executa scripts/providers-live.ts com o Deno (instalado via npx).
import { spawnSync } from 'node:child_process';
const env = { ...process.env };
if (!env.DENO_CERT) delete env.DENO_CERT;
const r = spawnSync('npx', ['deno', 'run', '--allow-net', '--allow-env', 'scripts/providers-live.ts'], { stdio: 'inherit', env });
process.exit(r.status ?? 1);

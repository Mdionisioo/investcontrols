// Executa os testes SQL em tests/db contra o banco local do Supabase.
// Cada arquivo roda dentro de uma transação desfeita ao final (ROLLBACK).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const url = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const dir = new URL('../tests/db/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
let failed = 0;
for (const f of files) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(readFileSync(join(dir, f), 'utf8'));
    console.log(`✔ ${f}`);
  } catch (e) {
    failed++;
    console.error(`✘ ${f}: ${e.message}${e.where ? `\n   ${e.where.split('\n')[0]}` : ''}`);
  } finally {
    await client.query('rollback').catch(() => {});
    await client.end();
  }
}
process.exit(failed ? 1 : 0);

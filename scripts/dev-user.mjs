// Cria (ou reutiliza) um usuário confirmado no Supabase local e imprime um JWT de acesso.
// Uso: node scripts/dev-user.mjs email@exemplo.com Senha123
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';

const status = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const url = status.API_URL;
const email = process.argv[2] ?? 'dev@investcontrol.local';
const password = process.argv[3] ?? 'Senha123forte';
const admin = createClient(url, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (error && !/already been registered|already exists/i.test(error.message)) throw error;
const anon = createClient(url, status.ANON_KEY, { auth: { persistSession: false } });
const { data, error: e2 } = await anon.auth.signInWithPassword({ email, password });
if (e2) throw e2;
console.log(JSON.stringify({ user_id: data.user.id, access_token: data.session.access_token, anon_key: status.ANON_KEY, url }));

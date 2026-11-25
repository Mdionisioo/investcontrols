// Teste ponta a ponta (Playwright) contra o Supabase local + Edge Functions locais + build de produção.
// Pré-requisitos: npx supabase start; node scripts/serve-functions.mjs; npm run build && npx vite preview --port 4173
// Uso: IMPORT_FIXTURE=/caminho/Controlador_de_investimentos.xlsx node tests/e2e/run-e2e.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const APP = process.env.APP_URL ?? 'http://127.0.0.1:4173';
const MAIL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
const FUNCS = process.env.FUNCTIONS_URL ?? 'http://127.0.0.1:54399/functions/v1';
const CRON = process.env.CRON_SECRET ?? 'local-cron-secret';
const FIXTURE = process.env.IMPORT_FIXTURE;
const OUT = new URL('./screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cron(fn, body) {
  const r = await fetch(`${FUNCS}/${fn}`, { method: 'POST', headers: { 'x-cron-secret': CRON, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return r.json();
}

async function mailLink(email, pattern, skip = 0) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json();
    const msgs = list.messages ?? [];
    if (msgs.length > skip) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${msgs[0].ID}`)).json();
      const m = pattern.exec(full.HTML ?? '') ?? pattern.exec(full.Text ?? '');
      if (m) return m[1].replace(/&amp;/g, '&');
    }
    await sleep(1000);
  }
  throw new Error('E-mail não chegou');
}

async function confirmationLink(email) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json();
    const msg = list.messages?.[0];
    if (msg) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json();
      const m = /href="([^"]+verify[^"]+)"/.exec(full.HTML ?? '') ?? /(http\S+verify\S+)/.exec(full.Text ?? '');
      if (m) return m[1].replace(/&amp;/g, '&');
    }
    await sleep(1000);
  }
  throw new Error('E-mail de confirmação não chegou');
}

async function noHorizontalScroll(page, label) {
  // compara com a largura física da tela (o viewport de layout cresce quando há conteúdo largo)
  const { sw, iw } = await page.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: screen.width }));
  check(`sem rolagem horizontal: ${label}`, sw <= iw + 1, `${sw}px ≤ ${iw}px`);
}

const browser = await chromium.launch();
const iphone = devices['iPhone 13'];
const ctx = await browser.newContext({ ...iphone, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'dark' });
const page = await ctx.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(e.message));
const email = `e2e+${Date.now()}@investcontrol.local`;
const password = 'Teste123forte';

try {
  // ---------------------------------------------------------------- cadastro + verificação de e-mail
  await page.goto(`${APP}/cadastro`);
  await page.getByLabel('Nome').fill('Teste E2E');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByLabel('Confirme a senha').fill(password);
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await page.getByText('Confirme seu e-mail').waitFor({ timeout: 15000 });
  check('cadastro envia e-mail de verificação', true);
  await page.screenshot({ path: `${OUT}01-verifique-email.png` });

  // login antes de confirmar deve ser recusado
  await page.goto(`${APP}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByText(/Confirme seu e-mail/).waitFor({ timeout: 10000 });
  check('login bloqueado sem verificação de e-mail', true);

  const link = await confirmationLink(email);
  await page.goto(link);
  await page.waitForURL((u) => u.pathname === '/' || u.pathname === '/entrar', { timeout: 20000 });
  if (new URL(page.url()).pathname === '/entrar') {
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  }
  await page.getByText('Sua carteira está vazia').waitFor({ timeout: 20000 });
  check('e-mail verificado e login realizado', true);
  await page.screenshot({ path: `${OUT}02-inicio-vazio.png` });

  // ---------------------------------------------------------------- importação da planilha
  if (FIXTURE && existsSync(FIXTURE)) {
    await page.goto(`${APP}/importar-exportar`);
    await page.locator('input[type=file]').first().setInputFiles(FIXTURE);
    await page.getByText('Proventos a importar').waitFor({ timeout: 20000 });
    const body = await page.textContent('body');
    check('prévia: 54 de 59 proventos (4 duplicados + 1 possível duplicidade)', /54\s*de 59/.test(body ?? ''));
    check('prévia: tickers recuperados dos tipos vinculados do Excel', /tipo de dado "Ações"/.test(body ?? ''));
    await page.screenshot({ path: `${OUT}03-importacao-previa.png`, fullPage: true });
    await page.getByRole('tab', { name: 'Proventos' }).click();
    await page.getByText(/duplicado \(linha 46\)/).first().waitFor();
    await page.screenshot({ path: `${OUT}04-importacao-duplicados.png` });
    await page.getByRole('button', { name: 'Confirmar importação' }).click();
    await page.getByRole('heading', { name: 'Importação concluída' }).waitFor({ timeout: 120000 });
    const done = await page.locator('main').textContent();
    check('importação concluída e quantidades conferem com a planilha', /conferem com a planilha para todos/.test(done ?? ''), (done ?? '').match(/Diferenças de quantidade[^]*?(?=Avisos|Registros)/)?.[0]?.slice(0, 200) ?? '');
    await page.screenshot({ path: `${OUT}05-importacao-concluida.png`, fullPage: true });

    // reimportar o mesmo arquivo não duplica
    await page.getByRole('button', { name: 'Importar outro arquivo' }).click();
    await page.locator('input[type=file]').first().setInputFiles(FIXTURE);
    await page.getByText('Este arquivo já foi importado').waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Confirmar importação' }).click();
    await page.getByRole('heading', { name: 'Importação concluída' }).waitFor({ timeout: 120000 });
    const again = await page.locator('main').textContent();
    check('reimportação idempotente (0 movimentações e 0 proventos novos)', /Movimentações0/.test((again ?? '').replace(/\s/g, '')) && /Proventos0/.test((again ?? '').replace(/\s/g, '')));
  } else {
    check('importação da planilha (IMPORT_FIXTURE não informado)', false, 'pulado');
  }

  // ---------------------------------------------------------------- cotações reais e snapshot
  // API pública da CoinGecko (sem chave) limita requisições: o servidor entra em espera progressiva (429).
  let crypto = await cron('sync-quotes', { mode: 'crypto', force: true });
  for (let i = 0; i < 5 && !(crypto.ok > 0); i++) {
    console.log(`  CoinGecko: ${crypto.skipped ?? crypto.errors?.[0]?.error ?? 'sem dados'} — aguardando para nova tentativa`);
    await sleep(65000);
    crypto = await cron('sync-quotes', { mode: 'crypto', force: true });
  }
  check('cotações de cripto (CoinGecko) atualizadas (respeitando limite/backoff)', crypto.ok > 0, `${crypto.ok} ok, ${crypto.failed} falhas`);
  const b3 = await cron('sync-quotes', { mode: 'b3', force: true });
  check('cotações B3 (brapi) — sem token só ativos de teste', (b3.ok ?? 0) >= 1, `${b3.ok} ok, ${b3.failed} sem token`);
  const snap = await cron('daily-snapshot', {});
  check('registro diário do patrimônio', snap.written >= 1, JSON.stringify(snap));
  await cron('notifications-dispatch', {});

  // ---------------------------------------------------------------- telas
  const pages = [
    ['/', '06-inicio', 'Patrimônio total'], ['/carteira', '07-carteira', 'Carteira'], ['/dividendos', '08-dividendos', 'Dividendos e proventos'],
    ['/aportes', '09-aportes', 'Aportes e alocação'], ['/movimentacoes', '10-movimentacoes', 'Movimentações'], ['/renda-fixa', '11-renda-fixa', 'Renda fixa'],
    ['/rentabilidade', '12-rentabilidade', 'Rentabilidade'], ['/watchlist', '13-watchlist', 'Watchlist'], ['/simulador', '14-simulador', 'Simulador de patrimônio'],
    ['/metas', '15-metas', 'Metas financeiras'], ['/relatorios', '16-relatorios', 'Relatórios'], ['/mais', '17-mais', 'Mais'],
    ['/configuracoes?tab=integracoes', '18-integracoes', 'Configurações'], ['/notificacoes', '19-notificacoes', 'Notificações'], ['/instalar', '20-instalar', 'Instalar o app'],
  ];
  for (const [path, shot, heading] of pages) {
    await page.goto(`${APP}${path}`);
    await (path === '/' ? page.getByText(heading).first() : page.getByRole('heading', { name: heading }).first()).waitFor({ timeout: 20000 });
    await sleep(1200);
    await page.screenshot({ path: `${OUT}${shot}.png` });
    await noHorizontalScroll(page, path);
  }

  // rebalanceamento dos R$ 300: total sugerido nunca maior que o disponível
  await page.goto(`${APP}/aportes`);
  await page.getByText('Sugerido (com taxas)').waitFor({ timeout: 20000 });
  const sug = await page.evaluate(() => {
    const parse = (s) => Number(s.replace(/[^\d,-]/g, '').replace(',', '.'));
    const tiles = [...document.querySelectorAll('div')].filter((d) => d.childElementCount >= 2 && /^(Sugerido \(com taxas\)|Saldo restante)$/.test(d.firstElementChild?.textContent ?? ''));
    return tiles.map((t) => [t.firstElementChild.textContent, parse(t.children[1].textContent ?? '')]);
  });
  const spent = sug.find((s) => s[0].startsWith('Sugerido'))?.[1];
  const left = sug.find((s) => s[0].startsWith('Saldo'))?.[1];
  check('aporte de R$ 300: sugerido + saldo = 300 e sugerido ≤ 300', spent != null && left != null && spent <= 300 && Math.abs(spent + left - 300) < 0.011, `sugerido ${spent}, restante ${left}`);
  await page.screenshot({ path: `${OUT}21-aportes-sugestao.png`, fullPage: true });

  // venda acima do saldo é bloqueada
  await page.goto(`${APP}/movimentacoes?nova=1`);
  await page.getByText('Nova movimentação').first().waitFor();
  await page.getByLabel('Tipo de movimentação').selectOption('sell');
  await page.getByLabel('Buscar ativo').fill('MXRF');
  await page.getByRole('button', { name: /MXRF11/ }).first().click();
  await page.getByLabel('Quantidade').fill('9999');
  await page.getByLabel('Preço unitário (R$)').fill('10');
  await page.getByRole('button', { name: 'Registrar' }).click();
  await page.getByText(/superior à disponível/).waitFor({ timeout: 10000 });
  check('venda acima da quantidade disponível bloqueada', true);
  await page.screenshot({ path: `${OUT}22-venda-bloqueada.png` });
  await page.keyboard.press('Escape');

  // compra válida persiste e recalcula
  await page.goto(`${APP}/movimentacoes?nova=1`);
  await page.getByLabel('Buscar ativo').fill('MXRF');
  await page.getByRole('button', { name: /MXRF11/ }).first().click();
  await page.getByLabel('Quantidade').fill('3');
  await page.getByLabel('Preço unitário (R$)').fill('9,10');
  await page.getByLabel('Taxas e corretagem').fill('0,30');
  await page.getByRole('button', { name: 'Registrar' }).click();
  await page.getByText('Movimentação registrada.').waitFor({ timeout: 10000 });
  await page.reload();
  await page.getByText(/3 × R\$\s?9,10/).first().waitFor({ timeout: 10000 });
  check('movimentação persiste após recarregar a página', true);


  // ---------------------------------------------------------------- relatórios e exportações
  await page.goto(`${APP}/relatorios`);
  await page.getByRole('heading', { name: 'Relatórios' }).waitFor();
  const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'PDF' }).click()]);
  const pdfBytes = require('node:fs').readFileSync(await pdf.path());
  check('relatório em PDF gerado', pdfBytes.subarray(0, 4).toString() === '%PDF' && pdfBytes.length > 2000, `${pdfBytes.length} bytes`);
  const [xl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Excel' }).click()]);
  const xlBytes = require('node:fs').readFileSync(await xl.path());
  check('relatório em Excel (XLSX) gerado', xlBytes.subarray(0, 2).toString() === 'PK' && xlBytes.length > 2000, `${xlBytes.length} bytes`);
  await page.goto(`${APP}/importar-exportar`);
  await page.getByRole('tab', { name: 'Exportar e backup' }).click();
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV — movimentações' }).click()]);
  const csvText = require('node:fs').readFileSync(await csv.path(), 'utf8');
  check('exportação CSV (padrão brasileiro com ;)', csvText.includes('Data;Tipo;Ativo') && csvText.split('\n').length > 5, `${csvText.split('\n').length} linhas`);

  // ---------------------------------------------------------------- backup e restauração
  await page.goto(`${APP}/importar-exportar`);
  await page.getByRole('tab', { name: 'Exportar e backup' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar backup' }).click()]);
  const backupPath = `${OUT}backup-teste.json`;
  await download.saveAs(backupPath);
  const backup = JSON.parse(require('node:fs').readFileSync(backupPath, 'utf8'));
  check('backup JSON gerado com soma de verificação', backup.format === 'investcontrol-backup' && backup.checksum?.length === 64 && backup.data.transactions.length > 0, `${backup.data.transactions.length} movimentações, ${backup.data.dividend_receipts.length} proventos`);
  // arquivo adulterado deve ser rejeitado
  const tampered = { ...backup, data: { ...backup.data, transactions: backup.data.transactions.slice(1) } };
  require('node:fs').writeFileSync(`${OUT}backup-adulterado.json`, JSON.stringify(tampered));
  await page.getByRole('tab', { name: 'Restaurar' }).click();
  await page.locator('input[type=file][accept*=json]').setInputFiles(`${OUT}backup-adulterado.json`);
  await page.getByText(/Soma de verificação inválida/).waitFor({ timeout: 10000 });
  check('restauração rejeita backup adulterado', true);
  await page.locator('input[type=file][accept*=json]').setInputFiles(backupPath);
  await page.getByRole('button', { name: 'Restaurar como novas carteiras' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Restaurar como novas carteiras' }).click();
  await page.getByText(/Restaurado/).first().waitFor({ timeout: 120000 });
  const status = JSON.parse(require('node:child_process').execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  const pg = require('pg');
  const db = new pg.Client({ connectionString: status.DB_URL });
  await db.connect();
  const q = await db.query(`select p.name, coalesce(sum(x.quantity),0)::text qty, count(x.*) n from portfolios p join auth.users u on u.id=p.user_id
    left join positions x on x.portfolio_id=p.id where u.email=$1 group by p.name order by p.name`, [email]);
  await db.end();
  const orig = q.rows.find((r) => r.name === 'Carteira principal');
  const rest = q.rows.find((r) => r.name.startsWith('Carteira principal (restaurada'));
  check('restauração recria carteira com as mesmas posições', !!orig && !!rest && orig.qty === rest.qty && orig.n === rest.n, JSON.stringify(q.rows));

  // ---------------------------------------------------------------- PWA e offline
  const swReady = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r; });
  check('Service Worker registrado', swReady);
  const manifest = await (await fetch(`${APP}/manifest.webmanifest`)).json();
  check('manifest: standalone, ícones 192/512 e maskable', manifest.display === 'standalone' && manifest.icons.some((i) => i.sizes === '192x192') && manifest.icons.some((i) => i.purpose === 'maskable'));
  const apple = await fetch(`${APP}/apple-touch-icon.png`);
  check('Apple Touch Icon disponível', apple.ok);
  await page.goto(`${APP}/`);
  await page.getByText('Patrimônio total').waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await sleep(1500);
  await ctx.setOffline(true);
  await page.reload();
  await page.getByText(/Sem conexão/).waitFor({ timeout: 15000 });
  check('offline: app abre e sinaliza conexão indisponível', true);
  await page.screenshot({ path: `${OUT}23-offline.png` });
  await ctx.setOffline(false);

  // ---------------------------------------------------------------- isolamento entre usuários (UI)
  const ctxB = await browser.newContext({ ...iphone, locale: 'pt-BR' });
  const pb = await ctxB.newPage();
  const emailB = `e2e-b+${Date.now()}@investcontrol.local`;
  await pb.goto(`${APP}/cadastro`);
  await pb.getByLabel('E-mail').fill(emailB);
  await pb.getByLabel('Senha', { exact: true }).fill(password);
  await pb.getByLabel('Confirme a senha').fill(password);
  await pb.getByRole('button', { name: 'Criar conta' }).click();
  await pb.getByText('Confirme seu e-mail').waitFor();
  await pb.goto(await confirmationLink(emailB));
  await pb.getByText('Sua carteira está vazia').waitFor({ timeout: 20000 });
  check('outro usuário não vê os dados importados', true);
  await pb.goto(`${APP}/configuracoes`);
  await pb.getByRole('button', { name: 'Excluir minha conta' }).click();
  await pb.getByLabel('Confirmação').fill('EXCLUIR');
  await pb.getByRole('button', { name: 'Excluir conta', exact: true }).click();
  await pb.waitForURL(/\/entrar/, { timeout: 30000 });
  await pb.getByLabel('E-mail').fill(emailB);
  await pb.getByLabel('Senha').fill(password);
  await pb.getByRole('button', { name: 'Entrar', exact: true }).click();
  await pb.getByText(/E-mail ou senha incorretos/).waitFor({ timeout: 10000 });
  check('exclusão de conta com confirmação remove o acesso', true);
  await ctxB.close();

  // ---------------------------------------------------------------- logout limpa dados locais
  await page.goto(`${APP}/mais`);
  await page.getByRole('button', { name: /Sair/ }).click();
  await page.waitForURL(/\/entrar/, { timeout: 15000 });
  const leftover = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ic-') && !['ic-theme', 'ic-install-dismissed'].includes(k)));
  check('logout remove sessão e dados locais', leftover.length === 0, leftover.join(','));


  // ---------------------------------------------------------------- recuperação de senha
  const before = (await (await fetch(`${MAIL}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json()).messages?.length ?? 0;
  await page.goto(`${APP}/esqueci-senha`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await page.getByText(/você receberá um link/).waitFor();
  const resetLink = await mailLink(email, /href="([^"]+recover[^"]+)"/, before);
  await page.goto(resetLink);
  await page.getByLabel('Nova senha', { exact: true }).waitFor({ timeout: 20000 });
  await page.getByLabel('Nova senha', { exact: true }).fill('NovaSenha456');
  await page.getByLabel('Confirme a nova senha').fill('NovaSenha456');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await page.getByText('Patrimônio total').waitFor({ timeout: 20000 });
  check('recuperação de senha por e-mail', true);

  // computador: menu lateral
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', colorScheme: 'light' });
  const pd = await desk.newPage();
  await pd.goto(`${APP}/entrar`);
  await pd.getByLabel('E-mail').fill(email);
  await pd.getByLabel('Senha').fill('NovaSenha456');
  await pd.getByRole('button', { name: 'Entrar', exact: true }).click();
  await pd.getByText('Patrimônio total').waitFor({ timeout: 20000 });
  await sleep(1500);
  await pd.screenshot({ path: `${OUT}24-desktop-inicio.png` });
  await pd.goto(`${APP}/carteira`);
  await pd.getByRole('heading', { name: 'Carteira' }).waitFor();
  await sleep(1200);
  await pd.screenshot({ path: `${OUT}25-desktop-carteira.png` });
  check('layout de computador com menu lateral', await pd.locator('aside').isVisible());
  await desk.close();
} catch (e) {
  check('execução sem exceções', false, String(e.message ?? e).slice(0, 400));
  await page.screenshot({ path: `${OUT}99-erro.png` }).catch(() => {});
} finally {
  check('sem erros de JavaScript na página', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  await browser.close();
  writeFileSync(new URL('./last-run.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} verificações passaram.`);
  process.exit(failed.length ? 1 : 0);
}

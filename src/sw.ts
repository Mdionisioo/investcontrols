/// <reference lib="webworker" />
// Service Worker do InvestControl.
//  * Pré-carrega apenas os arquivos estáticos do app (HTML/JS/CSS/ícones) — nunca dados financeiros.
//  * Atualização automática: nova versão assume o controle e a página é recarregada pelo app.
//  * Recebe notificações push (Web Push / VAPID).
// As cotações NÃO dependem do Service Worker: são atualizadas no servidor (Supabase Cron).
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { clientsClaim } from 'workbox-core';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// SPA: navegação offline cai no index.html pré-carregado
// funciona na raiz do domínio ou em subpasta (ex.: GitHub Pages /investcontrols/)
const scopeUrl = (path: string) => new URL(path.replace(/^\//, ''), self.registration.scope).href;

registerRoute(new NavigationRoute(createHandlerBoundToURL(scopeUrl('index.html')), {
  denylist: [/^\/functions\//, /^\/rest\//, /^\/auth\//, /\.[a-z0-9]+$/i],
}));

self.addEventListener('push', (event) => {
  let payload: { title?: string; body?: string; url?: string; tag?: string } = {};
  try { payload = event.data?.json() ?? {}; } catch { payload = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(payload.title ?? 'InvestControl', {
    body: payload.body ?? '',
    icon: scopeUrl('icons/icon-192.png'),
    badge: scopeUrl('icons/icon-192.png'),
    tag: payload.tag,
    data: { url: scopeUrl(payload.url ?? 'notificacoes') },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string })?.url ?? self.registration.scope;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) { await c.focus(); (c as WindowClient).navigate(url).catch(() => {}); return; }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'CLEAR_RUNTIME_CACHES') {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('ic-runtime')).map((k) => caches.delete(k)))));
  }
});

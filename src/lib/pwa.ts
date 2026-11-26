// Registro do Service Worker com atualização automática e aviso de nova versão.
import { toast } from 'sonner';

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  try {
    const { Workbox } = await import('workbox-window');
    const wb = new Workbox(`${import.meta.env.BASE_URL}sw.js`); // script clássico (melhor compatibilidade com Safari/iOS)
    let reloading = false;
    wb.addEventListener('controlling', (e) => {
      if (e.isUpdate && !reloading) {
        reloading = true;
        toast.success('InvestControl atualizado para a nova versão.');
        setTimeout(() => window.location.reload(), 600);
      }
    });
    await wb.register();
    // verifica atualizações periodicamente enquanto o app estiver aberto
    setInterval(() => wb.update().catch(() => {}), 60 * 60 * 1000);
  } catch (e) {
    console.warn('Falha ao registrar o Service Worker', e);
  }
}

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
}

// ---- Web Push ---------------------------------------------------------------------------
function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function pushSupported(): { ok: boolean; reason?: string } {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { ok: false, reason: isIOS() && !isStandalone()
      ? 'No iPhone, notificações push só funcionam com o app instalado na Tela de Início (iOS 16.4 ou superior).'
      : 'Este navegador não suporta notificações push.' };
  }
  if (!import.meta.env.VITE_VAPID_PUBLIC_KEY) return { ok: false, reason: 'Chave VAPID pública não configurada (VITE_VAPID_PUBLIC_KEY).' };
  return { ok: true };
}

export async function subscribePush(): Promise<PushSubscriptionJSON> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Permissão de notificações negada. As notificações continuarão disponíveis dentro do app.');
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(import.meta.env.VITE_VAPID_PUBLIC_KEY as string),
  });
  return sub.toJSON();
}

export async function unsubscribePush(): Promise<string | null> {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}

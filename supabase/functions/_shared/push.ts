// Envio de Web Push (VAPID). Requer VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT nos secrets.
import webpush from 'npm:web-push@3.6.7';
import type { SupabaseClient } from './supabase.ts';
import { env } from './supabase.ts';

export function pushConfigured(): boolean {
  return !!(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY'));
}

export async function sendPushToUser(db: SupabaseClient, userId: string, payload: { title: string; body: string; url?: string; tag?: string }) {
  if (!pushConfigured()) return { sent: 0, failed: 0, reason: 'VAPID não configurado' };
  webpush.setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:admin@example.com', env('VAPID_PUBLIC_KEY')!, env('VAPID_PRIVATE_KEY')!);
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', userId);
  let sent = 0, failed = 0;
  for (const s of (subs ?? []) as { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number }[]) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      sent++;
      await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id);
    } catch (e) {
      failed++;
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410 || s.failure_count >= 5) await db.from('push_subscriptions').delete().eq('id', s.id);
      else await db.from('push_subscriptions').update({ failure_count: s.failure_count + 1 }).eq('id', s.id);
    }
  }
  return { sent, failed };
}

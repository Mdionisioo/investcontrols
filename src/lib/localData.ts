// Dados locais do navegador. Dados financeiros só são persistidos se o usuário habilitar o
// modo offline (Configurações > Privacidade). No logout tudo é apagado.
import { clear as idbClear, createStore } from 'idb-keyval';
import { queryClient } from './queryClient';

export const OFFLINE_STORE = createStore('investcontrol-offline', 'query-cache');

export async function clearLocalData() {
  queryClient.clear();
  try { await idbClear(OFFLINE_STORE); } catch { /* indisponível */ }
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('ic-') && !['ic-theme', 'ic-install-dismissed'].includes(k)) localStorage.removeItem(k);
    }
    sessionStorage.clear();
  } catch { /* modo privado */ }
  if ('caches' in window) {
    try {
      for (const name of await caches.keys()) if (name.startsWith('ic-runtime')) await caches.delete(name);
    } catch { /* ignora */ }
  }
}

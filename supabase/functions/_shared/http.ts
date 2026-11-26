// fetch com timeout, novas tentativas com intervalo progressivo e resultado tipado.
export interface HttpResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  text?: string;
  headers: Headers;
  error?: string;
  attempts: number;
}

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;          // novas tentativas para erros transitórios (rede, 429, 5xx)
  baseDelayMs?: number;
  parse?: 'json' | 'text';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchWithRetry<T = unknown>(url: string, opts: FetchOptions = {}): Promise<HttpResult<T>> {
  const { timeoutMs = 20000, retries = 2, baseDelayMs = 800, parse = 'json', ...init } = opts;
  let attempt = 0;
  let last: HttpResult<T> = { ok: false, status: 0, data: null, headers: new Headers(), attempts: 0 };
  while (attempt <= retries) {
    attempt++;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      const body = await res.text();
      let data: T | null = null;
      if (parse === 'json') {
        try { data = body ? JSON.parse(body) as T : null; } catch { data = null; }
      } else {
        data = body as unknown as T;
      }
      last = { ok: res.ok, status: res.status, data, text: body.slice(0, 500), headers: res.headers, attempts: attempt };
      if (res.ok) return last;
      const transient = res.status === 429 || res.status >= 500;
      if (!transient || attempt > retries) {
        last.error = `HTTP ${res.status}`;
        return last;
      }
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 15000) : baseDelayMs * 2 ** (attempt - 1));
    } catch (e) {
      clearTimeout(timer);
      last = { ok: false, status: 0, data: null, headers: new Headers(), error: (e as Error).name === 'AbortError' ? 'Tempo limite excedido' : String((e as Error).message ?? e), attempts: attempt };
      if (attempt > retries) return last;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
  return last;
}

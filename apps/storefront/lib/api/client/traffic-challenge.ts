interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}

let loading: Promise<Turnstile> | undefined;

export function isTrafficChallengeSubmission(path: string, method?: string) {
  return (
    method === 'POST' &&
    /^\/api\/(?:shopper-auth\/(?:sign-in\/email|sign-up\/email|request-password-reset|send-verification-email)|storefront\/v1\/checkouts\/[0-9a-f-]{36}\/placement)$/iu.test(
      path,
    )
  );
}

function loadTurnstile() {
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    if (nonce) script.nonce = nonce;
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const timer = setTimeout(() => {
      script.remove();
      reject(new Error('Security verification could not be loaded.'));
    }, 8000);
    script.onload = () => {
      clearTimeout(timer);
      const api = (window as Window & { turnstile?: Turnstile }).turnstile;
      if (api) resolve(api);
      else reject(new Error('Security verification could not be loaded.'));
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('Security verification could not be loaded.'));
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function challengeToken(
  details: { siteKey: string; action: string },
  signal?: AbortSignal | null,
) {
  const api = await loadTurnstile();
  if (signal?.aborted) throw new DOMException('Request was canceled.', 'AbortError');
  const dialog = document.createElement('dialog');
  dialog.className =
    'm-auto max-w-[calc(100%-2rem)] rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 text-on-surface backdrop:bg-black/40';
  dialog.setAttribute('aria-label', 'Security check');
  const title = document.createElement('p');
  title.textContent = 'Complete the security check to continue.';
  title.className = 'mb-3 text-body-sm';
  const container = document.createElement('div');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  cancel.className = 'mt-3 min-h-10 rounded-full border border-border-subtle px-4 text-body-sm';
  dialog.append(title, container, cancel);
  document.body.append(dialog);
  dialog.showModal();
  let widget: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = new AbortController();
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () =>
        reject(new Error('Security verification did not finish. Please try again.'));
      signal?.addEventListener('abort', fail, { once: true, signal: stop.signal });
      cancel.addEventListener('click', fail, { once: true, signal: stop.signal });
      dialog.addEventListener('cancel', fail, { once: true, signal: stop.signal });
      timer = setTimeout(fail, 90_000);
      widget = api.render(container, {
        sitekey: details.siteKey,
        action: details.action,
        appearance: 'interaction-only',
        size: 'flexible',
        callback: resolve,
        'error-callback': fail,
        'expired-callback': fail,
      });
    });
  } finally {
    stop.abort();
    clearTimeout(timer);
    if (widget) api.remove(widget);
    dialog.remove();
  }
}

export async function fetchWithTrafficChallenge(path: string, init: RequestInit) {
  const send = (headers: RequestInit['headers']) => {
    const timeout = AbortSignal.timeout(15_000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(path, { ...init, ...(headers ? { headers } : {}), signal });
  };
  const response = await send(init.headers);
  if (response.status !== 403 || typeof document === 'undefined') return response;
  const payload = (await response
    .clone()
    .json()
    .catch(() => null)) as {
    error?: { code?: string; details?: { siteKey?: unknown; action?: unknown } };
  } | null;
  const details = payload?.error?.details;
  if (
    payload?.error?.code !== 'BOT_VERIFICATION_REQUIRED' ||
    typeof details?.siteKey !== 'string' ||
    typeof details.action !== 'string'
  )
    return response;
  const token = await challengeToken(
    { siteKey: details.siteKey, action: details.action },
    init.signal,
  );
  const headers = new Headers(init.headers);
  headers.set('x-maevelle-challenge', token);
  return send(headers);
}

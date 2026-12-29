import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const COALESCE_DELAY_MS = 150;
const REQUEST_TIMEOUT_MS = 3_000;

/**
 * Maps successful Admin mutations to the Storefront Next.js cache tags that may
 * now be stale. Broad domain tags keep invalidation resilient without requiring
 * every individual Admin route handler to maintain a manual revalidate call.
 */
export function storefrontTagsForAdminMutation(
  method: string,
  url: string,
  statusCode: number,
): readonly string[] {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return [];
  if (statusCode < 200 || statusCode >= 300) return [];
  const path = url.split('?', 1)[0] ?? '';
  if (!path.startsWith('/admin/')) return [];

  if (path.startsWith('/admin/promotions/announcements')) {
    return ['storefront:context'];
  }
  if (path.startsWith('/admin/settings')) {
    return ['storefront:context'];
  }
  if (path.startsWith('/admin/contact/settings')) {
    return ['storefront:contact'];
  }
  if (path.startsWith('/admin/catalog/categories')) {
    return ['storefront:categories', 'storefront:catalog'];
  }
  if (path.startsWith('/admin/catalog/merchandising')) {
    return ['storefront:merchandising', 'storefront:catalog'];
  }
  if (
    path.startsWith('/admin/catalog') ||
    path.startsWith('/admin/pricing') ||
    path.startsWith('/admin/inventory') ||
    path.startsWith('/admin/sizing') ||
    path.startsWith('/admin/media') ||
    path.startsWith('/admin/promotions')
  ) {
    return ['storefront:catalog', 'storefront:merchandising'];
  }
  if (path.startsWith('/admin/reviews')) {
    return ['storefront:reviews', 'storefront:catalog'];
  }
  return [];
}

export interface StorefrontRevalidator {
  enqueue(tags: readonly string[]): void;
  flush(): Promise<void>;
  close(): void;
}

export function createStorefrontRevalidator(options: {
  readonly baseUrl: string;
  readonly secret: string;
  readonly logger?: FastifyBaseLogger;
  readonly fetchImpl?: typeof fetch;
  readonly coalesceMs?: number;
}): StorefrontRevalidator {
  const endpoint = `${options.baseUrl.replace(/\/+$/u, '')}/internal/revalidate`;
  const fetchFn = options.fetchImpl ?? fetch;
  const coalesceMs = options.coalesceMs ?? COALESCE_DELAY_MS;
  const pendingTags = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const clearTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const flush = async () => {
    clearTimer();
    if (!pendingTags.size) return;
    const tags = [...pendingTags];
    pendingTags.clear();
    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-revalidate-secret': options.secret,
        },
        body: JSON.stringify({ tags }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        options.logger?.warn(
          { status: response.status, tags },
          'Storefront cache revalidation returned non-OK status.',
        );
      }
    } catch (error) {
      options.logger?.warn(
        { err: error, tags },
        'Storefront cache revalidation request failed.',
      );
    }
  };

  return {
    enqueue(tags) {
      if (closed || !tags.length) return;
      for (const tag of tags) pendingTags.add(tag);
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        void flush();
      }, coalesceMs);
    },
    flush,
    close() {
      closed = true;
      clearTimer();
      pendingTags.clear();
    },
  };
}

export function registerStorefrontRevalidationHook(
  app: FastifyInstance,
  config: RuntimeConfig | undefined,
): void {
  const secret = config?.storefrontRevalidateSecret;
  if (!config || !secret) return;
  const baseUrl = config.storefrontInternalUrl ?? config.storefrontBaseUrl;
  const revalidator = createStorefrontRevalidator({
    baseUrl,
    secret,
    logger: app.log,
  });

  app.addHook('onResponse', async (request, reply) => {
    const tags = storefrontTagsForAdminMutation(request.method, request.url, reply.statusCode);
    if (tags.length) revalidator.enqueue(tags);
  });

  app.addHook('onClose', async () => {
    revalidator.close();
  });
}

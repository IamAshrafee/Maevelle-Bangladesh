import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

const MAX_TAGS_PER_REQUEST = 50;
const ALLOWED_TAG_PREFIX = 'storefront:';

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Internal on-demand cache invalidation endpoint for public storefront tags.
 * Lives outside `/api/*` so the Fastify rewrite proxy never intercepts it.
 * Fails closed when `STOREFRONT_REVALIDATE_SECRET` is not configured.
 */
export async function POST(request: Request) {
  const configuredSecret = process.env.STOREFRONT_REVALIDATE_SECRET;
  if (!configuredSecret) {
    return NextResponse.json(
      { error: { code: 'NOT_CONFIGURED', message: 'Revalidation is not configured.' } },
      { status: 503 },
    );
  }

  const provided = request.headers.get('x-revalidate-secret');
  if (!secretMatches(provided, configuredSecret)) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid revalidation secret.' } },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 },
    );
  }

  const rawTags =
    body && typeof body === 'object' && 'tags' in body && Array.isArray(body.tags)
      ? body.tags
      : null;
  if (!rawTags || rawTags.length === 0 || rawTags.length > MAX_TAGS_PER_REQUEST) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_FAILED', message: 'Provide 1 to 50 storefront tags.' } },
      { status: 400 },
    );
  }

  const validTags = [
    ...new Set(
      rawTags.filter(
        (tag): tag is string =>
          typeof tag === 'string' &&
          tag.startsWith(ALLOWED_TAG_PREFIX) &&
          tag.length <= 128 &&
          /^[a-z0-9:_-]+$/i.test(tag),
      ),
    ),
  ];

  if (!validTags.length) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_FAILED', message: 'No valid storefront tags supplied.' } },
      { status: 400 },
    );
  }

  for (const tag of validTags) {
    revalidateTag(tag, 'max');
  }

  return NextResponse.json({ data: { revalidated: validTags } });
}

const configuredOrigin = process.env.DEPLOYMENT_BASE_URL;
if (!configuredOrigin)
  throw new Error('Set DEPLOYMENT_BASE_URL to the deployed application origin.');
const deploymentUrl = new URL(configuredOrigin);
if (
  !['http:', 'https:'].includes(deploymentUrl.protocol) ||
  deploymentUrl.href !== `${deploymentUrl.origin}/`
) {
  throw new Error('DEPLOYMENT_BASE_URL must be an HTTP(S) origin without a path or credentials.');
}
const origin = deploymentUrl.origin;
const requireShopProducts = process.env.DEPLOYMENT_REQUIRE_SHOP_PRODUCTS === 'true';
const checks = [
  '/api/health/live',
  '/api/health/ready',
  '/search',
  '/categories',
  '/cart',
  '/checkout',
  '/orders/track',
  '/admin',
  '/admin/operations',
  '/admin/integrity',
  '/admin/analytics',
  '/admin/team',
  '/admin/notifications',
  '/admin/integrations',
];
let failed = false;

async function checkShop() {
  const entry = await fetch(`${origin}/?utm_source=shop-smoke`, { redirect: 'manual' });
  const location = entry.headers.get('location');
  const target = location ? new URL(location, origin) : null;
  if (entry.status !== 307 || target?.href !== `${origin}/shop?utm_source=shop-smoke`) {
    throw new Error(
      'The root must redirect to the catalog and preserve campaign parameters.',
    );
  }

  const shop = await fetch(`${origin}/shop`, { redirect: 'manual' });
  const html = await shop.text();
  if (shop.status !== 200 || !/<h1\b[^>]*>(?:All Pieces|Shop All)<\/h1>/u.test(html)) {
    throw new Error(`The catalog did not render successfully (${shop.status}).`);
  }
  const productGrid = 'id="catalog-product-grid"';
  if (requireShopProducts && !html.includes(productGrid)) {
    throw new Error('The catalog needs a published product grid for release acceptance.');
  }

  const invalidPage = await fetch(`${origin}/shop?page=0`, { redirect: 'manual' });
  const invalidHtml = await invalidPage.text();
  const streamedNotFound =
    invalidPage.status === 200 &&
    invalidHtml.includes('NEXT_HTTP_ERROR_FALLBACK;404') &&
    /<meta\b[^>]*name="robots"[^>]*content="noindex"[^>]*>/u.test(invalidHtml);
  if ((invalidPage.status !== 404 && !streamedNotFound) || invalidHtml.includes(productGrid)) {
    throw new Error(`An invalid catalog page must render not-found (${invalidPage.status}).`);
  }
}

try {
  await checkShop();
  console.log('PASS Shop entry, listing, and invalid pagination');
} catch (error) {
  console.log(`FAIL Shop ${error instanceof Error ? error.message : 'network error'}`);
  failed = true;
}

for (const path of checks) {
  try {
    const response = await fetch(`${origin}${path}`, { redirect: 'manual' });
    const accepted = response.status >= 200 && response.status < 400;
    console.log(`${accepted ? 'PASS' : 'FAIL'} ${path} ${response.status}`);
    failed ||= !accepted;
  } catch (error) {
    console.log(`FAIL ${path} ${error instanceof Error ? error.message : 'network error'}`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;

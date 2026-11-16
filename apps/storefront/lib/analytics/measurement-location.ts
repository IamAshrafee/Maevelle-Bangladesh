const publicPath =
  /^\/(?:$|(?:shop|search|new-arrivals|sale|cart|checkout)$|(?:categories|collections)(?:\/[a-z0-9-]+)*$|products\/[a-z0-9-]+$)/u;

export function isMeasurementPath(path: string): boolean {
  return publicPath.test(path);
}

export function googlePageContext(path = window.location.pathname) {
  return {
    page_location: new URL(isMeasurementPath(path) ? path : '/', window.location.origin).href,
    page_referrer: document.referrer ? new URL(document.referrer).origin : '',
    // App Router metadata may stream. Search titles can contain private text.
    page_title: 'Maevelle',
  };
}

export function permitsMetaLocation(): boolean {
  try {
    const location = new URL(window.location.href);
    if (!safePixelUrl(location)) return false;
    if (!document.referrer) return true;
    const referrer = new URL(document.referrer);
    return referrer.origin === location.origin
      ? safePixelUrl(referrer)
      : referrer.pathname === '/' && !referrer.search && !referrer.hash;
  } catch {
    return false;
  }
}

function safePixelUrl(url: URL): boolean {
  if (!isMeasurementPath(url.pathname) || url.hash) return false;
  if (!url.search) return true;
  const variant = url.searchParams.get('variant');
  return (
    url.pathname.startsWith('/products/') &&
    url.searchParams.size === 1 &&
    variant !== null &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(variant)
  );
}

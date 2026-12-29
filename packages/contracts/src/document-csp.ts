export const documentNonceHeader = 'x-maevelle-document-nonce';

export function documentScriptPolicy(nonce: string, storefront: boolean) {
  const frameSource = storefront
    ? 'https://challenges.cloudflare.com https://www.google.com https://maps.google.com'
    : "'self'";
  const scriptSource = storefront ? "'self' https://challenges.cloudflare.com" : "'self'";
  return [
    "object-src 'none'",
    "base-uri 'self'",
    'frame-ancestors ' + (storefront ? "'none'" : "'self'"),
    'frame-src ' + frameSource,
    "script-src 'nonce-" + nonce + "' 'strict-dynamic' " + scriptSource,
    "script-src-attr 'none'",
  ].join('; ');
}

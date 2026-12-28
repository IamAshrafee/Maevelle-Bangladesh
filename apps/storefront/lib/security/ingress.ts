export function securityIngress() {
  const secret = process.env.SECURITY_INGRESS_TOKEN;
  const api = process.env.STOREFRONT_INTERNAL_API_URL;
  if (!secret || secret.length < 32 || !api) return;
  try {
    const url = new URL(api);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      return;
    return { origin: url.origin, authorization: 'Bearer ' + secret };
  } catch {
    return;
  }
}

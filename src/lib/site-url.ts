/**
 * The public address that is printed inside every QR code. It must stay the same for as long as printed
 * bills exist, so set NEXT_PUBLIC_SITE_URL to your permanent domain (see README).
 * Order: NEXT_PUBLIC_SITE_URL -> SITE_URL -> Vercel's production URL -> the address of the current request.
 */
export function siteBaseUrl(requestOrigin?: string): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const raw = explicit || (vercel ? `https://${vercel}` : '') || requestOrigin || 'http://localhost:3000';
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProto.replace(/\/+$/, '');
}

/** Origin of the current request, honouring the proxy headers Vercel sets. */
export function originFromHeaders(h: Headers): string | undefined {
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return undefined;
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto.split(',')[0].trim()}://${host}`;
}

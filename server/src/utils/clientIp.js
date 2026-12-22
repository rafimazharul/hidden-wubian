/**
 * Extracts a safe client IP address for rate limiting and connection tracking.
 *
 * Production architecture:
 * - /api/* traffic: Client -> Vercel Edge -> Render Proxy -> Express (2 proxy hops)
 * - Direct Socket.IO / Render traffic: Client -> Render Proxy -> Express (1 proxy hop)
 *
 * Never trusts spoofable leftmost X-Forwarded-For values:
 * - When a request arrives through Vercel (indicated by Vercel proxy headers) and X-Forwarded-For
 *   has 2+ entries, we read the second-from-right hop (the client IP observed by Vercel).
 * - Otherwise we use Express's req.ip (or the rightmost hop for Socket.IO handshakes).
 */
export function getClientIpFromHeaders(headers = {}, fallbackIp = 'unknown') {
  const xffRaw = headers['x-forwarded-for'];
  const xffParts =
    typeof xffRaw === 'string'
      ? xffRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const viaVercel = Boolean(headers['x-vercel-id'] || headers['x-vercel-forwarded-for']);

  if (viaVercel && xffParts.length >= 2) {
    return xffParts[xffParts.length - 2];
  }

  if (xffParts.length >= 1) {
    return xffParts[xffParts.length - 1];
  }

  return fallbackIp || 'unknown';
}

export function getClientIp(req) {
  if (!req) return 'unknown';
  const viaVercel = Boolean(req.headers?.['x-vercel-id'] || req.headers?.['x-vercel-forwarded-for']);
  if (viaVercel) {
    return getClientIpFromHeaders(req.headers, req.ip || req.socket?.remoteAddress || 'unknown');
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

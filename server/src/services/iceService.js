import { env } from '../config/env.js';

// Always-free public STUN servers (no account or credit card required)
export const FREE_STUN_SERVERS = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const TURN_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let cachedTurnServers = null;
let cachedTurnExpiresAt = 0;

/**
 * Returns WebRTC ICE servers for peer-to-peer push-to-talk voice.
 * Uses free Cloudflare + Google STUN by default.
 * If optional METERED_DOMAIN & METERED_API_KEY are configured (Metered.ca free tier, no card),
 * fetches short-lived TURN credentials server-side so secrets never touch the browser.
 */
export async function getIceServers() {
  if (!env.meteredDomain || !env.meteredApiKey) {
    return FREE_STUN_SERVERS;
  }

  const now = Date.now();
  if (cachedTurnServers && cachedTurnExpiresAt > now) {
    return cachedTurnServers;
  }

  try {
    let cleanDomain = env.meteredDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    // Allow users to enter either "myapp" or "myapp.metered.live"
    if (cleanDomain && !cleanDomain.includes('.')) {
      cleanDomain = `${cleanDomain}.metered.live`;
    }
    const url = `https://${cleanDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.meteredApiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    timer.unref?.();

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      console.error(`[VOICE] Metered TURN fetch failed (status=${res.status}); falling back to STUN.`);
      return FREE_STUN_SERVERS;
    }

    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      console.error('[VOICE] Metered TURN returned empty server list; falling back to STUN.');
      return FREE_STUN_SERVERS;
    }

    // Keep free STUN first so same-network pairs connect directly P2P without using free TURN quota,
    // while different-network / mobile CGNAT pairs seamlessly relay via Metered TURN (UDP + TCP + 443 TLS)
    const merged = [...FREE_STUN_SERVERS, ...data];
    cachedTurnServers = merged;
    cachedTurnExpiresAt = now + TURN_CACHE_TTL_MS;
    return merged;
  } catch (err) {
    console.error(`[VOICE] Metered TURN fetch error: ${err?.message || 'Unknown'}; falling back to STUN.`);
    return FREE_STUN_SERVERS;
  }
}

export function clearIceServerCache() {
  cachedTurnServers = null;
  cachedTurnExpiresAt = 0;
}

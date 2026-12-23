/**
 * Lightweight in-memory sliding-window rate limiter for per-socket events.
 * Zero external dependencies and negligible memory footprint per connected socket.
 */
export class SocketEventRateLimiter {
  constructor(rules = {}) {
    // eventName -> { max: number, windowMs: number }
    this.rules = rules;
    // eventName -> number[] (timestamps)
    this.buckets = new Map();
  }

  allow(eventName, now = Date.now()) {
    const rule = this.rules[eventName];
    if (!rule) return true;

    let timestamps = this.buckets.get(eventName);
    if (!timestamps) {
      timestamps = [];
      this.buckets.set(eventName, timestamps);
    }

    const cutoff = now - rule.windowMs;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= rule.max) {
      return false;
    }

    timestamps.push(now);
    return true;
  }

  clear() {
    this.buckets.clear();
  }
}

export const DEFAULT_SOCKET_EVENT_LIMITS = {
  'chat:message': { max: 12, windowMs: 10 * 1000 },
  'chat:edit': { max: 12, windowMs: 10 * 1000 },
  'chat:typing': { max: 20, windowMs: 10 * 1000 },
  'chat:seen': { max: 20, windowMs: 10 * 1000 },
  'chat:react': { max: 15, windowMs: 10 * 1000 },
  'chat:find': { max: 8, windowMs: 30 * 1000 },
  'chat:next': { max: 8, windowMs: 30 * 1000 },
  'friend:request': { max: 8, windowMs: 30 * 1000 },
  'friend:request_respond': { max: 10, windowMs: 30 * 1000 },
  'friend:invite': { max: 10, windowMs: 30 * 1000 },
  'friend:invite_respond': { max: 10, windowMs: 30 * 1000 },
  'voice:request': { max: 6, windowMs: 30 * 1000 },
  'voice:respond': { max: 6, windowMs: 30 * 1000 },
  'voice:floor_request': { max: 20, windowMs: 10 * 1000 },
  'voice:floor_release': { max: 20, windowMs: 10 * 1000 },
  'voice:signal': { max: 80, windowMs: 10 * 1000 },
  'voice:stop': { max: 10, windowMs: 10 * 1000 },
};

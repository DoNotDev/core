// packages/core/utils/src/server/requestCaller.ts

/**
 * @fileoverview Who calls a server function: request header helpers
 * @description Pure helpers a server handler uses to tell a signed-in caller from a guest (a
 * caller with no user session) and to rate-limit each: the bearer token of a request, whether that
 * token is a user's access token, the claims of a JWT, the client IP from the proxy headers, and
 * the rate-limit key of a caller (per account for a user, per IP for a guest). Runtime-agnostic
 * (Node, Deno, Bun, edge): headers are read through `get(name)` (a Web `Headers` fits).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

/** Reads one request header by name (a Web `Headers` fits): null when absent. */
export interface RequestHeaderReader {
  get(name: string): string | null;
}

/** The uid a handler sees for a caller with no user session (same marker as the Firebase handler). */
export const GUEST_UID = 'guest';

/** The client IP when no proxy header gives a valid one: such callers share one rate-limit key. */
export const UNKNOWN_CLIENT_IP = 'unknown';

/** Who calls: a signed-in account, or a guest known only by its client IP. */
export type RequestCaller =
  | { kind: 'user'; uid: string }
  | { kind: 'guest'; ip: string };

// Basic IP format check (IPv4 or IPv6 pattern): a malformed header value is never a key.
const IP_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]{2,45}$/;

/**
 * The client IP of a proxied request: the rightmost valid `x-forwarded-for` entry (the one the
 * nearest trusted proxy appended; the leftmost entries are client-supplied and spoofable), else
 * `cf-connecting-ip`, else {@link UNKNOWN_CLIENT_IP}. Values that are not IP-shaped are ignored.
 *
 * @param headers - The request headers
 * @returns The client IP, or `UNKNOWN_CLIENT_IP`
 *
 * @example
 * ```typescript
 * getClientIp(new Headers({ 'x-forwarded-for': 'spoofed, 203.0.113.7' })); // '203.0.113.7'
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function getClientIp(headers: RequestHeaderReader): string {
  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    const ips = forwardedFor
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean);
    const lastIp = ips[ips.length - 1];
    if (lastIp && IP_PATTERN.test(lastIp)) return lastIp;
  }
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp && IP_PATTERN.test(cfIp)) return cfIp;
  return UNKNOWN_CLIENT_IP;
}

/**
 * The token of an `Authorization: Bearer <token>` header.
 *
 * @param headers - The request headers
 * @returns The token, or null when there is no bearer header or it is empty
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function getBearerToken(headers: RequestHeaderReader): string | null {
  const header = headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

/**
 * The payload (claims) of a JWT, decoded. The signature is NOT checked: read a claim for
 * authorization only from a token already verified (e.g. by `auth.getUser`).
 *
 * @param token - A JWT (`header.payload.signature`)
 * @returns The claims, or null when the token is not a JWT or its payload is not a JSON object
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function readJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload: unknown = JSON.parse(atob(padded));
    if (typeof payload !== 'object' || payload === null) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Whether a bearer token claims to be a user's access token: a JWT whose payload names a
 * subject (`sub`). A project's API keys are not: the legacy anon and service-role keys are JWTs
 * without `sub`, the publishable and secret keys (`sb_…`) are not JWTs. The signature is NOT
 * checked: this only picks the path; a token it accepts must still be verified (e.g.
 * `auth.getUser`), and a token it refuses gets nothing a guest would not.
 *
 * @param token - The bearer token
 * @returns True when the token is shaped like a user access token
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function isUserAccessToken(token: string): boolean {
  const sub = readJwtPayload(token)?.sub;
  return typeof sub === 'string' && sub.length > 0;
}

/**
 * The rate-limit key of a caller for an operation: `<operation>_uid_<uid>` for a signed-in
 * caller (per account), `<operation>_ip_<ip>` for a guest (per client IP).
 *
 * @param operation - The operation (function) name
 * @param caller - Who calls
 * @returns The rate-limit key
 *
 * @example
 * ```typescript
 * rateLimitKey('chatbot-route', { kind: 'guest', ip: '203.0.113.7' }); // 'chatbot-route_ip_203.0.113.7'
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function rateLimitKey(operation: string, caller: RequestCaller): string {
  return caller.kind === 'user'
    ? `${operation}_uid_${caller.uid}`
    : `${operation}_ip_${caller.ip}`;
}

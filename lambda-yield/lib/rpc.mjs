// RPC list resolution and secret-safe logging.
//
// The primary RPC URL comes from an SSM Parameter Store SecureString and embeds
// an API key. It must never be logged, thrown or stored: only its hostname may
// appear in output, and every log line / error message that could echo it
// (viem's HttpRequestError includes the request URL) is passed through a
// sanitiser first. No AWS SDK import here: the SSM read is injected, so this
// module is unit-testable with no network and no AWS.
import { FALLBACK_RPC_URLS } from './config.mjs';

export const REDACTED = '<primary-rpc>';

/** Hostname of a URL, or '<invalid-url>' — never the path or query, which may hold a key. */
export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '<invalid-url>';
  }
}

/** Parses the optional RPC_URLS override (comma list) for the fallbacks. */
export function parseFallbacks(envValue) {
  if (envValue === undefined || envValue === null || String(envValue).trim() === '') return [...FALLBACK_RPC_URLS];
  return String(envValue)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Every textual form a secret URL may take in an error message: as given, as
 * normalised by `new URL()` (viem logs the normalised href), and without a
 * trailing slash. Longest first so a longer variant is replaced whole.
 */
function secretVariants(secret) {
  const out = new Set([secret]);
  try {
    const href = new URL(secret).href;
    out.add(href);
    if (href.endsWith('/')) out.add(href.slice(0, -1));
  } catch {
    // not a URL: the raw string is the only variant
  }
  if (secret.endsWith('/')) out.add(secret.slice(0, -1));
  return [...out].filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
}

/** Returns (text) => text with every occurrence of every secret replaced by REDACTED. */
export function makeSanitizer(secrets = []) {
  const variants = secrets.filter(Boolean).flatMap(secretVariants);
  return (text) => {
    let s = String(text);
    for (const v of variants) s = s.split(v).join(REDACTED);
    return s;
  };
}

/** A log function whose every message is sanitised before it reaches `log`. */
export function makeSafeLog(log, sanitize) {
  return (msg) => log(sanitize(typeof msg === 'string' ? msg : String(msg)));
}

/**
 * A new plain Error carrying only the sanitised message of `err` (and of its
 * cause chain), so nothing that is rethrown to the Lambda runtime can carry
 * the secret in a property the runtime might serialise.
 */
export function sanitizeError(err, sanitize) {
  const parts = [];
  let e = err;
  for (let depth = 0; e && depth < 5; depth++) {
    const m = e?.message ?? String(e);
    if (!parts.includes(m)) parts.push(m);
    e = e?.cause;
  }
  const safe = new Error(sanitize(parts.join(' | caused by: ')));
  safe.name = err?.name ?? 'Error';
  return safe;
}

/**
 * Resolves the RPC list: [ssmUrl, ...fallbacks]. If the SSM read fails or
 * returns nothing, logs a WARNING and returns the fallbacks only; the Lambda
 * must keep working before the human has created the parameter.
 *
 * @param getParameter  async (name) => string — the decrypted SecureString value
 * @param paramName     SSM parameter name (env RPC_URL_PARAM)
 * @param fallbacks     public RPC URLs, in order
 * @param log           (msg) => void
 * @returns { urls, secret }  secret is the SSM URL (for the sanitiser) or null
 */
export async function resolveRpcUrls({ getParameter, paramName, fallbacks, log = console.log }) {
  let secret = null;
  if (paramName) {
    try {
      const v = await getParameter(paramName);
      if (typeof v === 'string' && v.trim() !== '') secret = v.trim();
      else log(`WARN SSM parameter ${paramName} is empty; using public fallback RPCs only`);
    } catch (err) {
      // The SDK error names the parameter, never its value; the name is not secret.
      log(`WARN could not read SSM parameter ${paramName} (${err?.name ?? 'Error'}); using public fallback RPCs only`);
    }
  } else {
    log('WARN RPC_URL_PARAM is empty; using public fallback RPCs only');
  }
  const urls = secret ? [secret, ...fallbacks.filter((u) => u !== secret)] : [...fallbacks];
  log(`RPC order: ${urls.map((u) => (u === secret ? `${hostOf(u)} (primary, from SSM)` : hostOf(u))).join(' → ')}`);
  return { urls, secret };
}

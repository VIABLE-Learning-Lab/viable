/**
 * Who holds this server's token, for the pages behind it (the teacher's page, the console): the token
 * itself, or a session a browser got by giving it once. A session's value is when it started, when it
 * ends, whether the teacher chose to stay signed in, and a signature over them, so the server decides
 * when it ends. The token is never taken from an address. No Node built-ins.
 */
import { markSvg, themeCss } from '../../../harness/src/ui/theme.js';
import { escapeHtml } from '../learner/shell.js';
import { THEME_HEAD_SCRIPT } from '../console/theme.js';

export const COOKIE = 'viable_teacher';
// How long a session lasts after its last use, whatever a browser keeps: the server checks the time in its value.
const SESSION_MS = 8 * 3600000;
// "Stay signed in": a month after its last use, on a computer the teacher chose.
const KEPT_MS = 30 * 24 * 3600000;
// A session in use is written again at most hourly, so its time counts from its last use.
const RENEW_MS = 3600000;
// Signing out ends every session started before it, on any computer: when, in the store, or this process's memory without one.
const SIGNED_OUT = 'teacher/signed-out';
const outHere = new WeakMap();
/** The cookies that renew a request's session, which the handler adds to its answer. */
export const renewals = new WeakMap();

const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const sameValue = (a, b) => a.length === b.length && [...a].reduce((difference, ch, i) => difference | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

/**
 * secret: () => the token, or null. paths: where a browser sends the session: the pages behind the token and a course's, to try what isn't open yet; a panel may need more.
 * ctx: the handler's, whose store keeps when the teacher last signed out.
 */
export function teacherSession({ secret, now = () => Date.now(), paths = ['/teacher', '/console', '/course'], ctx = {} }) {
  const sign = async (payload) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(`viable-teacher:${payload}`)));
  const tokenIs = async (given) => sameValue(await sha256(given), await sha256(secret()));
  const signedOutAt = async () => Number((ctx.store ? await ctx.store.get(SIGNED_OUT) : outHere.get(ctx))?.at || 0);
  const session = async (since, keep) => { const payload = `${since}.${now() + (keep ? KEPT_MS : SESSION_MS)}.${keep ? 1 : 0}`; return `${payload}.${await sign(payload)}`; };
  /** The cookies that set a session, or end one when value is empty. A kept one outlives the browser. */
  const cookies = (value, url) => [...new Set(value ? paths : [...paths, '/teacher', '/console', '/course', '/'])].map((path) => `${COOKIE}=${value}; Path=${path}; HttpOnly; SameSite=Strict${!value ? '; Max-Age=0' : value.split('.')[2] === '1' ? `; Max-Age=${KEPT_MS / 1000}` : ''}${url.protocol === 'https:' ? '; Secure' : ''}`);
  const validSession = async (request) => {
    const found = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{1,16})\\.(\\d{1,16})\\.([01])\\.([a-f0-9]{64})`).exec(request.headers.get('cookie') || '');
    if (!found) return false;
    const [, since, until, kept, signature] = found;
    if (Number(until) <= now() || !sameValue(signature, await sign(`${since}.${until}.${kept}`)) || Number(since) < await signedOutAt()) return false;
    const keep = kept === '1';
    if (Number(until) - now() < (keep ? KEPT_MS : SESSION_MS) - RENEW_MS) renewals.set(request, cookies(await session(since, keep), new URL(request.url)));
    return true;
  };
  return {
    tokenIs,
    newSession: (keep = false) => session(now(), keep),
    async holdsToken(request) {
      if (!secret()) return false;
      const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '')?.[1];
      return bearer ? tokenIs(bearer) : validSession(request);
    },
    /** Signing out with a session ends every session started before now, on any computer. */
    async signOut(request) {
      if (!secret() || !await validSession(request)) return;
      renewals.delete(request);
      if (ctx.store) await ctx.store.put(SIGNED_OUT, { at: now() }); else outHere.set(ctx, { at: now() });
    },
    cookies
  };
}

/** A redirect that sets or ends a session. */
export const withCookies = (location, cookies) => new Response(null, { status: 303, headers: [['location', location], ['cache-control', 'no-store'], ...cookies.map((cookie) => ['set-cookie', cookie])] });

// same-origin, not no-referrer: a form's post from a page that sends no referrer says its origin is null, and is refused.
export const signInHeaders = (nonce) => ({ 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src data:; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });

/** The form that asks for the token. It posts to the teacher's page, which goes back where next says. */
export const signInPage = ({ title, text, message = null, next = null }, nonce) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><script nonce="${nonce}">${THEME_HEAD_SCRIPT}</script><style nonce="${nonce}">${themeCss()}
body{min-height:100vh;display:grid;place-items:center;padding:24px}
form{width:100%;max-width:400px;display:grid;gap:14px;padding:clamp(22px,4vw,30px);border-radius:var(--radius);background:var(--surface);box-shadow:var(--public-shadow)}
.brand{display:flex;align-items:center;gap:10px;color:var(--public-ink);font-weight:600}
h1{font-size:1.5rem;font-weight:400;letter-spacing:-.02em}
p{margin:0;color:var(--public-text);font-size:.9375rem;line-height:1.5}
code{font-size:.875em;overflow-wrap:anywhere}
.err{color:var(--pencil-red)}
.keep{display:flex;gap:10px;align-items:flex-start;cursor:pointer;color:var(--public-text);font-size:.9375rem}
.keep input{width:18px;height:18px;margin:2px 0 0;accent-color:var(--public-ink)}
.keep span{display:grid;gap:2px}
.keep small{color:var(--muted);font-size:.875rem;line-height:1.45}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style></head><body><form method="post" action="/teacher${next ? `?next=${encodeURIComponent(next)}` : ''}"><div class="brand">${markSvg({ size: 26 })}<span>VIABLE Engine</span></div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><label class="sr" for="token">Token</label><input class="v-input" id="token" name="token" type="password" autocomplete="current-password" required autofocus>${message ? `<p class="err" role="alert">${escapeHtml(message)}</p>` : ''}<p class="hint">It’s in <code>.console-token</code> in the folder of a server made with <code>viable-engine start</code>, and it’s <code>VIABLE_ENGINE_TOKEN</code> on one you deployed.</p><label class="keep"><input type="checkbox" name="keep" value="1"><span>Stay signed in on this computer<small>For 30 days after you last use it. Leave it off on a shared computer. Signing out on any computer signs out all of them.</small></span></label><button class="v-btn is-primary" type="submit">Continue</button></form></body></html>`;

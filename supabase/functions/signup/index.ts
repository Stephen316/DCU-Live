// Creates an account only once the DCU mailbox has been proved (phase50_verify_before_account.sql,
// phase53_signup_password_on_confirm.sql, phase54_signup_throttles.sql).
//
//   POST { action: 'request', email }           email a link (a `password` from an older app is ignored)
//   POST { action: 'resend',  email }           the same, for the app's "Send the email again"
//   POST { action: 'confirm', token, password } the link's page: create the account, confirmed
//
// The password is chosen on the link's page, never with the request. Whoever asks for a link
// can't see it, so a stranger who asks for someone else's address can't pick the password the
// account is made with — only the mailbox's owner can.
//
// Nothing reaches auth.users before `confirm`. `request` and `resend` answer the same way for
// every address (a registered one gets an "you already have an account" email instead of a
// link), so the response never says which addresses exist.
//
// Deployed with JWT verification OFF — the caller is a signed-out student, and this code is the
// only gate. Secrets (docs/SIGN_IN.md): RESEND_API_KEY, MAIL_FROM. Optional: VERIFY_URL.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const VERIFY_URL = Deno.env.get('VERIFY_URL')?.trim() || 'https://app.dculive.ie/signup';
const MAIL_FROM = Deno.env.get('MAIL_FROM')?.trim() || '';
const RESEND_KEY = Deno.env.get('RESEND_API_KEY')?.trim() || '';

const LINK_LIFETIME_MS = 60 * 60 * 1000;

/**
 * How many emails one address, and one network, may set off. An address over its limit is
 * sent nothing and answered as usual, so the limit can't be used to tell addresses apart. A
 * network over its limit is told to wait: DCU's Wi-Fi puts many students behind a few
 * addresses, so that limit is kept loose and only stops a script looping through addresses.
 */
const LIMITS = {
  addressPerMinute: { per: '1 minute', max: 1 },
  addressPerDay: { per: '1 day', max: 5 },
  networkPerHour: { per: '1 hour', max: 30 },
} as const;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// MARK: - Rules (the same ones the app and the database hooks apply)

/** Domain compared whole, never by suffix: `dcu.ie.attacker.com` and `notdcu.ie` must fail. */
function isDCUAddress(address: string): boolean {
  const domain = /^[^@\s]+@([^@\s]+)$/.exec(address)?.[1];
  return domain === 'dcu.ie' || domain === 'mail.dcu.ie';
}

async function isAllowed(address: string): Promise<boolean> {
  if (isDCUAddress(address)) return true;
  // A handful of rows, compared here: `ilike` would treat `_` in an address as a wildcard.
  const { data, error } = await db.from('auth_domain_exceptions').select('email');
  if (error) throw error;
  return (data ?? []).some((row: { email: string }) => row.email.toLowerCase() === address);
}

/** 8+ characters with a capital, a lower-case letter and a number, as PasswordValidation. */
function passwordOk(password: string): boolean {
  return password.length >= 8 && password.length <= 72 && /\p{Lu}/u.test(password) && /\p{Ll}/u.test(password) && /\p{N}/u.test(password);
}

// MARK: - Crypto

const encoder = new TextEncoder();

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function sha256(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}

function newToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

// MARK: - Mail

async function sendMail(to: string, subject: string, html: string, text: string): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM, to, subject, html, text }),
  });
  if (!res.ok) throw new Error(`mail provider answered ${res.status}`);
}

function linkMail(link: string) {
  return {
    subject: 'Finish creating your DCU Live account',
    text: `Open this link, choose your password and press "Create my account":\n\n${link}\n\nIt works for one hour. If you didn't ask for this, ignore this email — no account was made.`,
    html: `<p>Open the link, choose your password and press <b>Create my account</b>.</p><p><a href="${link}">Finish creating your DCU Live account</a></p><p style="color:#666">It works for one hour. If you didn't ask for this, ignore this email — no account was made.</p>`,
  };
}

const ALREADY_MAIL = {
  subject: 'You already have a DCU Live account',
  text: 'Someone (hopefully you) tried to create a DCU Live account with this address, but it already has one. Open the app and sign in — or tap "Forgot password?" to reset it. If this wasn\'t you, ignore this email.',
  html: '<p>Someone (hopefully you) tried to create a DCU Live account with this address, but it already has one.</p><p>Open the app and sign in — or tap <b>Forgot password?</b> to reset it.</p><p style="color:#666">If this wasn\'t you, ignore this email.</p>',
};

// MARK: - Limits

/** False once `bucket` has been hit more than `max` times in the current window. */
async function withinLimit(bucket: string, limit: { per: string; max: number }): Promise<boolean> {
  const { data, error } = await db.rpc('signup_throttle_hit', { p_bucket: bucket, p_limit: limit.max, p_window: limit.per });
  if (error) throw error;
  return data === true;
}

/**
 * The caller's address as the platform's proxy reports it, or null where it isn't given.
 * Cloudflare's own header first: it overwrites whatever the caller sent, where the first
 * entry of `x-forwarded-for` can be the caller's invention.
 */
function callerNetwork(req: Request): string | null {
  return req.headers.get('cf-connecting-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
}

// MARK: - Actions

/** Stores (or refreshes) the pending row and returns the link to email. A new link replaces the old. */
async function issueLink(address: string): Promise<string> {
  const token = newToken();
  const { error } = await db.from('pending_signups').upsert({
    email: address,
    token_hash: await sha256(token),
    sent_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + LINK_LIFETIME_MS).toISOString(),
  });
  if (error) throw error;
  // In the fragment, so neither is ever sent to the page's host or written to its logs. The
  // address is only there so a password manager can save the new password against it.
  return `${VERIFY_URL}#t=${token}&e=${encodeURIComponent(address)}`;
}

async function request(address: string, network: string | null): Promise<Response> {
  // Counted before anything else, so a script looping through addresses is stopped whatever
  // the addresses are. Stored only as a hash.
  if (network && !(await withinLimit(`net-hour:${await sha256(network)}`, LIMITS.networkPerHour))) {
    return reply({ error: 'Too many sign-up attempts from this network. Try again in an hour.' }, 429);
  }
  if (!(await isAllowed(address))) return reply({ error: 'Sign up with your DCU address (@dcu.ie or @mail.dcu.ie).' }, 403);

  // The same limits for a registered address as for a new one, and the same answer, so how
  // often an address can be mailed says nothing about whether it has an account. Both
  // buckets are hit every time, so the daily count includes the throttled tries.
  const key = await sha256(address);
  const minuteOk = await withinLimit(`addr-min:${key}`, LIMITS.addressPerMinute);
  const dayOk = await withinLimit(`addr-day:${key}`, LIMITS.addressPerDay);
  if (!minuteOk || !dayOk) return reply({ status: 'sent' });

  const { data: exists, error } = await db.rpc('auth_email_exists', { address });
  if (error) throw error;
  if (exists) {
    await sendMail(address, ALREADY_MAIL.subject, ALREADY_MAIL.html, ALREADY_MAIL.text);
  } else {
    const mail = linkMail(await issueLink(address));
    await sendMail(address, mail.subject, mail.html, mail.text);
  }
  return reply({ status: 'sent' });
}

async function confirm(token: string, password: string): Promise<Response> {
  const { data: row, error: readError } = await db.from('pending_signups').select('email, expires_at').eq('token_hash', await sha256(token)).maybeSingle();
  // A failed read is not an expired link: "try again in a moment" is true, "start over" is not.
  if (readError) throw readError;
  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return reply({ error: "That link has expired or was already used. Go back to the app and create the account again." }, 410);
  }
  // After the link is known to be good, so a bad password never spends it: they fix it and press again.
  if (!passwordOk(password)) {
    return reply({ error: 'Use 8 to 72 characters, with a capital, a lower-case letter and a number.' }, 400);
  }
  // Checked again: the exception list or the rules may have changed in the hour since.
  if (!(await isAllowed(row.email))) return reply({ error: 'Sign up with your DCU address.' }, 403);

  const { error } = await db.auth.admin.createUser({ email: row.email, password, email_confirm: true });
  // "Already registered" means someone else got there first; the pending row is spent either way.
  if (error && !/already|registered|exists/i.test(error.message)) {
    console.error('createUser failed', error.message);
    return reply({ error: "Couldn't create the account. Try the link again in a moment." }, 500);
  }
  await db.from('pending_signups').delete().eq('email', row.email);
  return reply({ status: 'created' });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'POST only.' }, 405);
  if (!RESEND_KEY || !MAIL_FROM) return reply({ error: 'Sign-up is not set up yet.' }, 503);

  let body: { action?: string; email?: string; password?: string; token?: string };
  try {
    body = await req.json();
  } catch {
    return reply({ error: 'Bad request.' }, 400);
  }

  try {
    const address = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    switch (body.action) {
      case 'request':
      case 'resend':
        if (!address) return reply({ error: 'Email is needed.' }, 400);
        return await request(address, callerNetwork(req));
      case 'confirm':
        if (typeof body.token !== 'string' || !/^[0-9a-f]{64}$/.test(body.token)) return reply({ error: 'That link is not valid.' }, 400);
        if (typeof body.password !== 'string') return reply({ error: 'Choose a password.' }, 400);
        return await confirm(body.token, body.password);
      default:
        return reply({ error: 'Unknown action.' }, 400);
    }
  } catch (error) {
    console.error('signup failed', error instanceof Error ? error.message : error);
    return reply({ error: 'Something went wrong. Try again in a moment.' }, 500);
  }
});

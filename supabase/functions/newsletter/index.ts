// MAUV Journal — newsletter edge function (Supabase, Deno).
//
// Routes (all under /functions/v1/newsletter):
//   POST /subscribe     {email, website(honeypot), source}  -> pending + confirmation email
//   GET  /confirm?token=                                   -> confirms, redirects to the site
//   GET  /unsubscribe?token=                               -> redirects to the site's unsubscribe page
//   POST /unsubscribe   {token} or RFC 8058 one-click      -> unsubscribes
//   POST /dispatch      header x-cron-secret               -> emails new posts from blog/feed.json
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets). Nothing is stored in the repo.
//   BREVO_API_KEY or RESEND_API_KEY, EMAIL_PROVIDER = brevo | resend (default brevo)
//   NEWSLETTER_SENDING = off (default) | test | on
//   TEST_ALLOWLIST     = comma-separated emails that may receive mail while in "test"
//   SENDER_EMAIL, SENDER_NAME, REPLY_TO, MAILING_ADDRESS, SITE_URL, ALLOWED_ORIGINS
//   The cron secret lives in public.newsletter_config (key cron_secret); see supabase/migrations.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const SITE_URL = env('SITE_URL', 'https://allanadesmachado.github.io/mauv-landingpage/').replace(/\/?$/, '/');
const FN_URL = env('SUPABASE_URL').replace(/\/$/, '') + '/functions/v1/newsletter';
const SENDING = env('NEWSLETTER_SENDING', 'off').toLowerCase();
const ALLOW = env('TEST_ALLOWLIST').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const PROVIDER = env('EMAIL_PROVIDER', env('RESEND_API_KEY') && !env('BREVO_API_KEY') ? 'resend' : 'brevo').toLowerCase();
const SENDER_EMAIL = env('SENDER_EMAIL', 'mauvtechedesign@gmail.com');
const SENDER_NAME = env('SENDER_NAME', 'MAUV Journal');
const REPLY_TO = env('REPLY_TO', 'mauvtechedesign@gmail.com');
const ADDRESS = env('MAILING_ADDRESS');
const ORIGINS = env('ALLOWED_ORIGINS', 'https://allanadesmachado.github.io').split(',').map((s) => s.trim());

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

// ---------- http helpers ----------
function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  const ok = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    Vary: 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } });
const redirect = (to: string) => new Response(null, { status: 303, headers: { Location: to } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const esc = (s = '') => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- email ----------
function mayReceive(email: string) {
  if (SENDING === 'on') return true;
  if (SENDING === 'test') return ALLOW.includes(email.toLowerCase());
  return false;
}

async function sendEmail(to: string, subject: string, html: string, text: string, token: string): Promise<boolean> {
  if (!mayReceive(to)) { console.log(`[skip:${SENDING}] ${subject} -> ${to.replace(/(.).*@/, '$1***@')}`); return false; }
  const unsubUrl = `${FN_URL}/unsubscribe?token=${token}`;
  const headers = {
    'List-Unsubscribe': `<${unsubUrl}>, <mailto:${REPLY_TO}?subject=unsubscribe>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  let res: Response;
  if (PROVIDER === 'resend') {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${SENDER_NAME} <${SENDER_EMAIL}>`, to: [to], reply_to: REPLY_TO, subject, html, text, headers }),
    });
  } else {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env('BREVO_API_KEY'), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: { name: SENDER_NAME, email: SENDER_EMAIL }, to: [{ email: to }], replyTo: { email: REPLY_TO },
        subject, htmlContent: html, textContent: text, headers }),
    });
  }
  if (!res.ok) console.error(`[${PROVIDER}] ${res.status} ${await res.text()}`);
  return res.ok;
}

function layout(inner: string, token: string, why: string) {
  const unsub = `${SITE_URL}blog/unsubscribe/?token=${token}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#F2EFEA;font-family:Helvetica,Arial,sans-serif;color:#141214">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2EFEA"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#141214;color:#F2EFEA;padding:24px 32px;border-radius:8px 8px 0 0;font-size:22px;font-weight:700;letter-spacing:-1px">MA<span style="font-family:Georgia,serif;font-style:italic;font-weight:400;color:#B48AAE">u</span>V <span style="font-size:11px;letter-spacing:2px;color:#A39D98;font-weight:400;text-transform:uppercase">&nbsp;Journal</span></td></tr>
<tr><td style="background:#ffffff;padding:32px;border-radius:0 0 8px 8px;font-size:16px;line-height:1.6">${inner}</td></tr>
<tr><td style="padding:24px 8px;font-size:12px;line-height:1.6;color:#6B6561">${why}<br>
<a href="${unsub}" style="color:#7A5274">Unsubscribe</a> · <a href="${SITE_URL}privacy/" style="color:#7A5274">Privacy</a><br>
MAUV Tech &amp; Design Studio${ADDRESS ? ' · ' + esc(ADDRESS) : ''}</td></tr>
</table></td></tr></table></body></html>`;
}
const button = (href: string, label: string) =>
  `<a href="${href}" style="display:inline-block;background:#B48AAE;color:#141214;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">${label}</a>`;

async function sendConfirmation(email: string, token: string) {
  const link = `${FN_URL}/confirm?token=${token}`;
  const html = layout(`<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;line-height:1.15;margin:0 0 16px">Confirm your subscription</h1>
<p style="margin:0 0 24px">Click the button to start receiving an email whenever a new article is published on the MAUV Journal.</p>
<p style="margin:0 0 24px">${button(link, 'Yes, subscribe me')}</p>
<p style="margin:0;color:#6B6561;font-size:14px">If you didn't ask for this, ignore this email and you won't hear from us.</p>`,
    token, 'You received this because someone entered this address on our website.');
  const text = `Confirm your subscription to the MAUV Journal:\n${link}\n\nIf you didn't ask for this, ignore this email.`;
  const ok = await sendEmail(email, 'Confirm your MAUV Journal subscription', html, text, token);
  if (ok) await db.from('newsletter_subscribers').update({ confirm_sent_at: new Date().toISOString() }).eq('email', email);
  return ok;
}

// ---------- routes ----------
async function subscribe(req: Request) {
  let body: Record<string, string> = {};
  try { body = await req.json(); } catch { /* empty */ }
  const email = String(body.email ?? '').trim().toLowerCase();
  const done = { message: 'Thanks! Check your inbox for a confirmation link (it can take a few minutes).' };
  if (body.website) return json(req, done); // honeypot: pretend success
  if (!EMAIL.test(email) || email.length > 254) return json(req, { error: 'Please enter a valid email address.' }, 400);

  // crude flood protection
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from('newsletter_subscribers').select('id', { count: 'exact', head: true }).gte('created_at', hourAgo);
  if ((count ?? 0) > 200) return json(req, { error: 'Too many sign-ups right now. Please try again later.' }, 429);

  const { data: existing } = await db.from('newsletter_subscribers').select('*').eq('email', email).maybeSingle();
  if (existing?.status === 'confirmed') return json(req, done); // don't reveal who is subscribed
  if (existing?.confirm_sent_at && Date.now() - Date.parse(existing.confirm_sent_at) < 5 * 60_000) return json(req, done);

  let token: string;
  if (existing) {
    token = crypto.randomUUID();
    await db.from('newsletter_subscribers').update({ status: 'pending', token, created_at: new Date().toISOString(), unsubscribed_at: null, confirm_sent_at: null }).eq('id', existing.id);
  } else {
    const { data, error } = await db.from('newsletter_subscribers').insert({ email, source: String(body.source ?? '').slice(0, 200) || null }).select('token').single();
    if (error) { console.error(error); return json(req, { error: 'Something went wrong. Please try again.' }, 500); }
    token = data.token;
  }
  await sendConfirmation(email, token);
  return json(req, done);
}

async function confirm(url: URL) {
  const token = url.searchParams.get('token') ?? '';
  if (!UUID.test(token)) return redirect(`${SITE_URL}blog/subscribed/?status=invalid`);
  const { data } = await db.from('newsletter_subscribers').select('id,status,created_at').eq('token', token).maybeSingle();
  if (!data || data.status === 'unsubscribed') return redirect(`${SITE_URL}blog/subscribed/?status=invalid`);
  if (data.status === 'pending') {
    if (Date.now() - Date.parse(data.created_at) > 30 * 86400_000) return redirect(`${SITE_URL}blog/subscribed/?status=invalid`);
    await db.from('newsletter_subscribers').update({ status: 'confirmed', confirmed_at: new Date().toISOString() }).eq('id', data.id);
  }
  return redirect(`${SITE_URL}blog/subscribed/?status=confirmed`);
}

async function unsubscribe(req: Request, url: URL) {
  if (req.method === 'GET') return redirect(`${SITE_URL}blog/unsubscribe/?token=${encodeURIComponent(url.searchParams.get('token') ?? '')}`);
  let token = url.searchParams.get('token') ?? ''; // RFC 8058 one-click posts form data to the header URL
  if (!token && (req.headers.get('content-type') ?? '').includes('json')) {
    try { token = String((await req.json()).token ?? ''); } catch { /* empty */ }
  }
  if (!UUID.test(token)) return json(req, { error: 'That link is not valid.' }, 400);
  const { data } = await db.from('newsletter_subscribers').update({ status: 'unsubscribed', unsubscribed_at: new Date().toISOString() })
    .eq('token', token).select('id');
  if (!data?.length) return json(req, { error: 'That link is not valid.' }, 400);
  return json(req, { ok: true });
}

type FeedItem = { id: string; url: string; title: string; summary: string; image?: string; date_published: string };

async function dispatch(req: Request) {
  const secret = env('CRON_SECRET') ||
    (await db.from('newsletter_config').select('value').eq('key', 'cron_secret').maybeSingle()).data?.value;
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  const report: Record<string, unknown> = { sending: SENDING };

  // 1. confirmations that were held back while sending was off
  if (SENDING !== 'off') {
    const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
    const { data: waiting } = await db.from('newsletter_subscribers').select('email,token')
      .eq('status', 'pending').is('confirm_sent_at', null).gte('created_at', weekAgo).limit(100);
    let n = 0;
    for (const s of waiting ?? []) if (await sendConfirmation(s.email, s.token)) n++;
    report.confirmations = n;
  }

  // 2. clean up stale unconfirmed sign-ups (promised in the privacy notice)
  await db.from('newsletter_subscribers').delete().eq('status', 'pending').lt('created_at', new Date(Date.now() - 30 * 86400_000).toISOString());

  // 3. new posts
  const feedRes = await fetch(`${SITE_URL}blog/feed.json?t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } });
  if (!feedRes.ok) return Response.json({ ...report, error: `feed ${feedRes.status}` }, { status: 502 });
  const items: FeedItem[] = (await feedRes.json()).items ?? [];
  const { data: known } = await db.from('newsletter_posts').select('slug');
  const knownSet = new Set((known ?? []).map((r) => r.slug));

  if (knownSet.size === 0) { // first run: everything already online counts as old news
    await db.from('newsletter_posts').insert(items.map((i) => ({ slug: i.id, title: i.title, url: i.url, status: 'baseline' })));
    return Response.json({ ...report, baseline: items.map((i) => i.id) });
  }

  const fresh = items.filter((i) => !knownSet.has(i.id)).reverse(); // oldest first
  const results = [];
  for (const item of fresh) {
    const recent = Date.now() - Date.parse(item.date_published) < 7 * 86400_000;
    if (SENDING === 'off' || !recent) {
      await db.from('newsletter_posts').insert({ slug: item.id, title: item.title, url: item.url, status: 'skipped' });
      results.push({ slug: item.id, status: 'skipped' });
      continue;
    }
    // claim the post first so two runs never email it twice
    const { error: claimErr } = await db.from('newsletter_posts').insert({ slug: item.id, title: item.title, url: item.url, status: 'sending' });
    if (claimErr) { results.push({ slug: item.id, status: 'already-claimed' }); continue; }

    const { data: subs } = await db.from('newsletter_subscribers').select('email,token').eq('status', 'confirmed');
    let sent = 0, failed = 0;
    for (const s of subs ?? []) {
      if (!mayReceive(s.email)) continue;
      const html = layout(`<p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#7A5274">New on the Journal</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;line-height:1.15;margin:0 0 16px">${esc(item.title)}</h1>
<p style="margin:0 0 24px">${esc(item.summary)}</p>
<p style="margin:0">${button(item.url, 'Read the article →')}</p>`,
        s.token, 'You are receiving this because you subscribed to the MAUV Journal and confirmed your email.');
      const text = `New on the MAUV Journal: ${item.title}\n\n${item.summary}\n\nRead it: ${item.url}\n\nUnsubscribe: ${SITE_URL}blog/unsubscribe/?token=${s.token}`;
      (await sendEmail(s.email, item.title, html, text, s.token)) ? sent++ : failed++;
      await new Promise((r) => setTimeout(r, 120)); // stay well under provider rate limits
    }
    await db.from('newsletter_posts').update({ status: 'sent', recipients: sent, failures: failed, sent_at: new Date().toISOString() }).eq('slug', item.id);
    results.push({ slug: item.id, sent, failed });
  }
  return Response.json({ ...report, posts: results });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.split('/').filter(Boolean).pop();
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  try {
    if (route === 'subscribe' && req.method === 'POST') return await subscribe(req);
    if (route === 'confirm' && req.method === 'GET') return await confirm(url);
    if (route === 'unsubscribe') return await unsubscribe(req, url);
    if (route === 'dispatch' && req.method === 'POST') return await dispatch(req);
    return json(req, { error: 'Not found' }, 404);
  } catch (e) {
    console.error(e);
    return json(req, { error: 'Something went wrong. Please try again.' }, 500);
  }
});

// MAUV — blog generator.
// Reads content/posts/*.md (frontmatter + Markdown) and writes static HTML,
// feeds, sitemap and robots.txt for GitHub Pages. No runtime JS needed to read.
//
//   npm install && npm run build
//
// Frontmatter fields:
//   title (required), description (required, 50–160 chars), date (required, YYYY-MM-DD),
//   updated, slug (default: file name), tags: [..], cover, cover_alt, draft: true
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { Marked } from 'marked';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));
const BASE = cfg.basePath;                       // e.g. /mauv-landingpage/
const ORIGIN = cfg.siteUrl.replace(/\/$/, '');   // e.g. https://allanadesmachado.github.io
const abs = (p = '') => ORIGIN + BASE + p.replace(/^\//, '');
const rel = (p = '') => BASE + p.replace(/^\//, '');

const NL = cfg.newsletter !== false; // newsletter form on/off (site.config.json)
const errors = [];
const warnings = [];

// ---------- helpers ----------
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const isoDate = (d) => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10);
const niceDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const write = (file, content) => {
  const out = path.join(root, file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, content);
};
const jsonld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// ---------- markdown ----------
function renderMarkdown(md, file) {
  const used = new Set();
  const toc = [];
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const text = html.replace(/<[^>]+>/g, '');
        let id = slugify(text) || 'section';
        while (used.has(id)) id += '-x';
        used.add(id);
        if (depth === 1) errors.push(`${file}: use "##" for sections; the title is the page's only h1`);
        if (depth === 2) toc.push({ id, text });
        return `<h${depth} id="${id}">${html}</h${depth}>\n`;
      },
      image({ href, title, text }) {
        if (!text) errors.push(`${file}: image ${href} has no alt text`);
        const t = title ? ` title="${esc(title)}"` : '';
        return `<img src="${esc(href)}" alt="${esc(text)}"${t} loading="lazy" decoding="async">`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href) && !href.startsWith(ORIGIN);
        const t = title ? ` title="${esc(title)}"` : '';
        return `<a href="${esc(href)}"${t}${external ? ' rel="noopener" target="_blank"' : ''}>${inner}</a>`;
      },
      table(token) {
        // keep wide tables scrollable on phones
        return `<div class="table-wrap">${marked.Renderer.prototype.table.call(this, token)}</div>`;
      },
    },
  });
  const html = marked.parse(md);
  return { html, toc };
}

// ---------- load posts ----------
const postsDir = path.join(root, 'content/posts');
const posts = fs.readdirSync(postsDir).filter((f) => f.endsWith('.md')).map((f) => {
  const file = `content/posts/${f}`;
  const { data, content } = matter(fs.readFileSync(path.join(postsDir, f), 'utf8'));
  if (data.draft) return null;
  for (const k of ['title', 'description', 'date']) if (!data[k]) errors.push(`${file}: missing "${k}"`);
  const slug = data.slug ? slugify(data.slug) : slugify(f.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, ''));
  const desc = String(data.description || '');
  if (desc && (desc.length < 50 || desc.length > 160)) warnings.push(`${file}: description is ${desc.length} chars (aim for 50–160)`);
  if (data.title && String(data.title).length > 65) warnings.push(`${file}: title is ${String(data.title).length} chars; Google may cut it after ~60`);
  if (data.cover && !data.cover_alt) errors.push(`${file}: "cover" needs "cover_alt"`);
  const { html, toc } = renderMarkdown(content, file);
  const words = content.replace(/[#>*_`\-\[\]\(\)!|]/g, ' ').split(/\s+/).filter(Boolean).length;
  return {
    file, slug, html, toc, words,
    title: String(data.title || ''),
    description: desc,
    date: data.date ? isoDate(data.date) : '',
    updated: data.updated ? isoDate(data.updated) : null,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    cover: data.cover || null,
    coverAlt: data.cover_alt || '',
    minutes: Math.max(1, Math.round(words / 230)),
    url: `blog/${slug}/`,
  };
}).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

const seen = new Set();
for (const p of posts) { if (seen.has(p.slug)) errors.push(`duplicate slug "${p.slug}"`); seen.add(p.slug); }
const today = new Date().toISOString().slice(0, 10);
for (const p of posts) if (p.date > today) warnings.push(`${p.file}: dated in the future (${p.date}); it is still published`);

if (errors.length) {
  console.error('Blog build failed:\n  ' + errors.join('\n  '));
  process.exit(1);
}

// ---------- shared layout ----------
const imgUrl = (src) => (/^https?:/.test(src) ? src : abs(src));
const org = {
  '@type': 'Organization', '@id': abs('#org'), name: cfg.siteName, url: abs(),
  email: cfg.contactEmail, sameAs: [cfg.instagram], logo: abs(cfg.defaultImage),
};

function head({ title, description, url, image, type = 'website', extra = '', noindex = false }) {
  return `<!doctype html>
<html lang="${cfg.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${url}">
  ${noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
  ${cfg.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(cfg.googleSiteVerification)}">` : ''}
  <meta property="og:site_name" content="${esc(cfg.siteName)}">
  <meta property="og:type" content="${type}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${image}">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${image}">
  ${extra}
  <link rel="alternate" type="application/rss+xml" title="${esc(cfg.blogName)}" href="${abs('blog/feed.xml')}">
  <link rel="alternate" type="application/feed+json" title="${esc(cfg.blogName)}" href="${abs('blog/feed.json')}">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23141214'/%3E%3Ctext x='16' y='23' font-family='Georgia,serif' font-style='italic' font-size='22' text-anchor='middle' fill='%23B48AAE'%3Eu%3C/text%3E%3C/svg%3E">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=Instrument+Sans:wdth,wght@75..100,400..700&family=Instrument+Serif:ital@0;1&family=DM+Mono:wght@300;400;500&display=swap">
  <link rel="stylesheet" href="${rel('styles.css')}">
  <link rel="stylesheet" href="${rel('blog.css')}">
</head>
<body class="blog-page">`;
}

const header = (active) => `
  <header class="wrap site-header">
    <a href="${rel()}" class="wm" aria-label="MAUV — home"><span>M</span><span>A</span><span class="u">u</span><span>V</span></a>
    <nav class="mono site-nav" aria-label="Main">
      <a href="${rel('#solucoes')}">Services</a>
      <a href="${rel('blog/')}"${active === 'blog' ? ' aria-current="page"' : ''}>Journal</a>
      ${NL ? '<a href="#newsletter">Newsletter</a>' : ''}
      <a href="${rel('#contato')}">Contact</a>
    </nav>
    <div class="header-actions">
      <a href="mailto:${cfg.contactEmail}" class="btn btn-light">Start a project</a>
    </div>
  </header>`;

const newsletterBlock = (heading = 'Get the next article <i>in your inbox</i>.') => !NL ? '' : `
  <section id="newsletter" class="nl" aria-labelledby="nl-title">
    <div class="wrap nl-inner">
      <div class="nl-copy">
        <span class="mono">Newsletter</span>
        <h2 id="nl-title">${heading}</h2>
        <p>One email when a new article goes live. No spam, no sharing your address, unsubscribe in one click.</p>
      </div>
      <form class="nl-form" data-newsletter action="${cfg.newsletterEndpoint}/subscribe" method="post" novalidate>
        <label for="nl-email" class="sr-only">Email address</label>
        <div class="nl-row">
          <input id="nl-email" type="email" name="email" required autocomplete="email" inputmode="email" placeholder="you@company.com">
          <button type="submit" class="btn btn-dark">Subscribe <span class="arr" aria-hidden="true">→</span></button>
        </div>
        <div class="hp" aria-hidden="true"><label>Leave empty <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="nl-note">We'll send a confirmation link first. By subscribing you agree to our <a href="${rel('privacy/')}">privacy notice</a>.</p>
        <p class="nl-status" role="status" aria-live="polite"></p>
      </form>
    </div>
  </section>`;

const footer = () => `
  <footer class="blog-foot">
    <div class="wrap mono contact-foot">
      <span>${esc(cfg.siteName)}</span>
      <a href="mailto:${cfg.contactEmail}">${cfg.contactEmail}</a>
      <a href="${cfg.instagram}" target="_blank" rel="noopener">Instagram — @mauvstudio_</a>
      <a href="${rel('blog/feed.xml')}">RSS</a>
      ${NL ? `<a href="${rel('privacy/')}">Privacy</a>` : ''}
      <span>© ${new Date().getFullYear()}</span>
    </div>
  </footer>
  ${NL ? `<script>window.MAUV_NEWSLETTER=${JSON.stringify(cfg.newsletterEndpoint)}</script>
  <script src="${rel('newsletter.js')}" defer></script>` : ''}
</body>
</html>
`;

const card = (p) => `
      <li class="post-card">
        <a href="${rel(p.url)}">
          <span class="mono post-meta"><time datetime="${p.date}">${niceDate(p.date)}</time> · ${p.minutes} min read</span>
          <h2>${esc(p.title)}</h2>
          <p>${esc(p.description)}</p>
          <span class="mono post-more">Read article <span aria-hidden="true">→</span></span>
        </a>
      </li>`;

// ---------- blog index ----------
{
  const url = abs('blog/');
  const extra = jsonld({
    '@context': 'https://schema.org',
    '@graph': [
      org,
      { '@type': 'Blog', '@id': url + '#blog', name: cfg.blogName, description: cfg.blogDescription, url, inLanguage: 'en', publisher: { '@id': org['@id'] },
        blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: abs(p.url), datePublished: p.date })) },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: abs() },
        { '@type': 'ListItem', position: 2, name: 'Journal', item: url },
      ] },
    ],
  });
  write('blog/index.html', `${head({ title: `${cfg.blogName} — websites, e-commerce & brand identity`, description: cfg.blogDescription, url, image: abs(cfg.defaultImage), extra })}
  <div class="blog-top">${header('blog')}
    <section class="wrap blog-hero">
      <span class="mono accent"><i class="dot"></i>Journal</span>
      <h1>Notes on building a brand <em>that sells</em>.</h1>
      <p>${esc(cfg.blogDescription)}</p>
    </section>
  </div>
  <main class="wrap blog-list">
    ${posts.length ? `<ol class="post-grid">${posts.map(card).join('')}\n    </ol>` : '<p class="empty">The first article is on its way.</p>'}
  </main>
  ${newsletterBlock()}
  ${footer()}`);
}

// ---------- posts ----------
for (const p of posts) {
  const url = abs(p.url);
  const image = p.cover ? imgUrl(p.cover) : abs(cfg.defaultImage);
  const related = posts.filter((q) => q !== p)
    .map((q) => ({ q, score: q.tags.filter((t) => p.tags.includes(t)).length }))
    .sort((a, b) => b.score - a.score || b.q.date.localeCompare(a.q.date)).slice(0, 2).map((x) => x.q);
  const extra = [
    `<meta property="article:published_time" content="${p.date}">`,
    p.updated ? `<meta property="article:modified_time" content="${p.updated}">` : '',
    ...p.tags.map((t) => `<meta property="article:tag" content="${esc(t)}">`),
    jsonld({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'BlogPosting', '@id': url + '#article', headline: p.title, description: p.description, url, mainEntityOfPage: url,
          image: [image], datePublished: p.date, dateModified: p.updated || p.date, inLanguage: 'en', wordCount: p.words,
          keywords: p.tags.join(', ') || undefined, author: { '@id': org['@id'] }, publisher: { '@id': org['@id'] },
          isPartOf: { '@id': abs('blog/#blog') } },
        org,
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: abs() },
          { '@type': 'ListItem', position: 2, name: 'Journal', item: abs('blog/') },
          { '@type': 'ListItem', position: 3, name: p.title, item: url },
        ] },
      ],
    }),
  ].filter(Boolean).join('\n  ');

  write(`${p.url}index.html`, `${head({ title: `${p.title} | MAUV`, description: p.description, url, image, type: 'article', extra })}
  <div class="blog-top">${header('blog')}
    <header class="wrap article-head">
      <nav class="mono crumbs" aria-label="Breadcrumb"><a href="${rel()}">Home</a> <span aria-hidden="true">/</span> <a href="${rel('blog/')}">Journal</a></nav>
      <h1>${esc(p.title)}</h1>
      <p class="lede">${esc(p.description)}</p>
      <p class="mono post-meta">By MAUV · <time datetime="${p.date}">${niceDate(p.date)}</time>${p.updated ? ` · Updated <time datetime="${p.updated}">${niceDate(p.updated)}</time>` : ''} · ${p.minutes} min read</p>
    </header>
  </div>
  <main class="article-wrap">
    ${p.cover ? `<figure class="wrap article-cover"><img src="${esc(imgUrl(p.cover))}" alt="${esc(p.coverAlt)}" width="1600" height="900" fetchpriority="high"></figure>` : ''}
    <div class="wrap article-grid">
      ${p.toc.length > 2 ? `<aside class="toc" aria-label="On this page"><span class="mono">On this page</span><ol>${p.toc.map((t) => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ol></aside>` : '<div></div>'}
      <article class="prose">
${p.html}
        ${p.tags.length ? `<p class="mono tags">${p.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</p>` : ''}
      </article>
    </div>
    ${related.length ? `<section class="wrap related" aria-labelledby="rel-title"><h2 id="rel-title" class="mono">Keep reading</h2><ol class="post-grid">${related.map(card).join('')}</ol></section>` : ''}
  </main>
  ${newsletterBlock()}
  ${footer()}`);
}

// ---------- utility pages (noindex) ----------
const simplePage = (file, title, bodyHtml) => write(file, `${head({ title: `${title} | MAUV`, description: title, url: abs(file.replace(/index\.html$/, '')), image: abs(cfg.defaultImage), noindex: true })}
  <div class="blog-top">${header()}
    <section class="wrap blog-hero blog-hero--short">${bodyHtml}</section>
  </div>
  ${footer()}`);

simplePage('blog/subscribed/index.html', 'Newsletter', `
      <span class="mono accent"><i class="dot"></i>Newsletter</span>
      <h1 data-state-title>You're <em>in</em>.</h1>
      <p data-state-text>Your subscription is confirmed. You'll get an email when the next article goes live.</p>
      <p><a class="btn btn-accent" href="${rel('blog/')}">Back to the Journal <span class="arr" aria-hidden="true">→</span></a></p>
      <script>
        (function(){var s=new URLSearchParams(location.search).get('status');var t=document.querySelector('[data-state-title]'),x=document.querySelector('[data-state-text]');
        if(s==='invalid'){t.innerHTML='This link has <em>expired</em>.';x.textContent='The confirmation link is no longer valid. Subscribe again and we will send a fresh one.';}
        if(s==='unsubscribed'){t.innerHTML='You are <em>unsubscribed</em>.';x.textContent='You will not receive any more emails from us. Changed your mind? You can subscribe again anytime.';}})();
      </script>`);

simplePage('blog/unsubscribe/index.html', 'Unsubscribe', `
      <span class="mono accent"><i class="dot"></i>Newsletter</span>
      <h1>Unsubscribe from <em>MAUV Journal</em>?</h1>
      <p>Click the button and you will stop receiving new-article emails right away.</p>
      <form class="unsub" data-unsubscribe><button class="btn btn-accent" type="submit">Unsubscribe</button><p class="nl-status" role="status" aria-live="polite"></p></form>`);

write('privacy/index.html', `${head({ title: 'Privacy notice | MAUV', description: 'How MAUV Tech & Design Studio handles the email address you give us for the newsletter, and how to remove it.', url: abs('privacy/'), image: abs(cfg.defaultImage) })}
  <div class="blog-top">${header()}
    <header class="wrap article-head"><h1>Privacy notice</h1><p class="lede">Short version: we keep your email only to send you new articles, and you can remove it at any time.</p></header>
  </div>
  <main class="article-wrap"><div class="wrap article-grid"><div></div><article class="prose">
    <h2 id="who">Who we are</h2>
    <p>${esc(cfg.siteName)} (“MAUV”) runs this website. Contact: <a href="mailto:${cfg.contactEmail}">${cfg.contactEmail}</a>.</p>
    <h2 id="what">What we collect</h2>
    <p>When you subscribe to the newsletter we store your email address, the date you subscribed and confirmed, and a random token used for the confirmation and unsubscribe links. The website sets no advertising cookies.</p>
    <h2 id="why">Why, and on what basis</h2>
    <p>Only to email you when a new article is published. The legal basis is your consent (GDPR art. 6(1)(a) and LGPD art. 7, I), which you give by subscribing and confirming through the link we send (double opt-in).</p>
    <h2 id="where">Where it is stored and who sees it</h2>
    <p>Addresses are stored in a database hosted by Supabase and emails are delivered through a transactional email provider acting on our behalf. We never sell or share your address with anyone else.</p>
    <h2 id="how-long">How long we keep it</h2>
    <p>Until you unsubscribe. Unconfirmed sign-ups are deleted after 30 days. After you unsubscribe we keep only a record that the address opted out, so we never email it again by mistake.</p>
    <h2 id="rights">Your rights</h2>
    <p>Every email has a one-click unsubscribe link. You can also ask us to access, correct or delete your data by writing to <a href="mailto:${cfg.contactEmail}">${cfg.contactEmail}</a>. You may complain to your local data protection authority (for example the Autoriteit Persoonsgegevens in the Netherlands or the ANPD in Brazil).</p>
  </article></div></main>
  ${footer()}`);

// ---------- feeds ----------
const feedPosts = posts.slice(0, 20);
const lastBuild = posts[0] ? new Date(posts[0].date + 'T12:00:00Z').toUTCString() : new Date().toUTCString();
write('blog/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>${esc(cfg.blogName)}</title>
  <link>${abs('blog/')}</link>
  <description>${esc(cfg.blogDescription)}</description>
  <language>en</language>
  <lastBuildDate>${lastBuild}</lastBuildDate>
  <atom:link href="${abs('blog/feed.xml')}" rel="self" type="application/rss+xml"/>
${feedPosts.map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${abs(p.url)}</link>
    <guid isPermaLink="true">${abs(p.url)}</guid>
    <pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate>
    <description>${esc(p.description)}</description>
    <content:encoded><![CDATA[${p.html.replace(/]]>/g, ']]]]><![CDATA[>')}]]></content:encoded>
  </item>`).join('\n')}
</channel>
</rss>
`);

// JSON Feed: also read by the newsletter sender (supabase/functions/newsletter)
write('blog/feed.json', JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1',
  title: cfg.blogName,
  home_page_url: abs('blog/'),
  feed_url: abs('blog/feed.json'),
  description: cfg.blogDescription,
  language: 'en',
  items: feedPosts.map((p) => ({
    id: p.slug,
    url: abs(p.url),
    title: p.title,
    summary: p.description,
    image: p.cover ? imgUrl(p.cover) : undefined,
    date_published: p.date + 'T12:00:00Z',
    date_modified: (p.updated || p.date) + 'T12:00:00Z',
    tags: p.tags,
  })),
}, null, 2) + '\n');

// ---------- sitemap & robots ----------
const urls = [
  { loc: abs(), lastmod: today, priority: '1.0' },
  { loc: abs('blog/'), lastmod: posts[0]?.date || today, priority: '0.8' },
  ...posts.map((p) => ({ loc: abs(p.url), lastmod: p.updated || p.date, priority: '0.7' })),
  ...(NL ? [{ loc: abs('privacy/'), lastmod: today, priority: '0.2' }] : []),
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`);
// Note: crawlers only read robots.txt at the domain root. On a project page
// (user.github.io/repo/) this file takes effect once a custom domain is set.
write('robots.txt', `User-agent: *
Allow: /
Disallow: ${BASE}blog/unsubscribe/
Disallow: ${BASE}blog/subscribed/

Sitemap: ${abs('sitemap.xml')}
`);

console.log(`Built ${posts.length} post(s): ${posts.map((p) => p.slug).join(', ') || '—'}`);
if (warnings.length) console.warn('Warnings:\n  ' + warnings.join('\n  '));

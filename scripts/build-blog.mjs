// MAUV — blog generator (PT + EN).
// Reads content/posts/<lang>/*.md (frontmatter + Markdown) and writes static HTML,
// feeds, sitemap and robots.txt for GitHub Pages. No runtime JS needed to read.
//
//   npm install && npm run build
//
// Languages:  pt -> /blog/    (Brazilian audience)
//             en -> /en/blog/ (US, Canada, Netherlands)
// Frontmatter fields:
//   title (required), description (required, 50–160 chars), date (required, YYYY-MM-DD),
//   updated, slug (default: file name), tags: [..], cover, cover_alt, draft: true,
//   key: shared id that links a post to its version in the other language (hreflang + PT/EN switch)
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

// ---------- per-language strings ----------
const L = {
  en: {
    htmlLang: 'en', ogLocale: 'en_US', hreflang: 'en', dateLocale: 'en-US',
    home: 'en/', blog: 'en/blog/',
    blogName: 'MAUV Journal',
    blogTitle: 'MAUV Journal — websites, e-commerce & brand identity',
    blogDescription: 'Practical notes on websites, online stores and brand identity for small businesses in the US, Canada and the Netherlands, from a remote design and technology studio.',
    heroKicker: 'Journal', heroTitle: 'Notes on building a brand <em>that sells</em>.',
    nav: { services: ['en/#services', 'Services'], blog: 'Journal', contact: ['en/#contact', 'Contact'] },
    cta: 'Start a project', home_: 'Home', by: 'By MAUV', minRead: 'min read', updated: 'Updated',
    readMore: 'Read article', onPage: 'On this page', keepReading: 'Keep reading', empty: 'The first article is on its way.',
    langLabel: 'English version', crumb: 'Breadcrumb', main: 'Main', mailSubject: 'New project',
  },
  pt: {
    htmlLang: 'pt-BR', ogLocale: 'pt_BR', hreflang: 'pt-BR', dateLocale: 'pt-BR',
    home: '', blog: 'blog/',
    blogName: 'Blog MAUV',
    blogTitle: 'Blog MAUV — sites, lojas virtuais e identidade visual',
    blogDescription: 'Conteúdo prático sobre sites, lojas virtuais e identidade visual para pequenas e médias empresas brasileiras que querem vender mais e crescer com a marca certa.',
    heroKicker: 'Blog', heroTitle: 'Ideias para construir uma marca <em>que vende</em>.',
    nav: { services: ['#solucoes', 'Soluções'], blog: 'Blog', contact: ['#contato', 'Contato'] },
    cta: 'Começar um projeto', home_: 'Início', by: 'Por MAUV', minRead: 'min de leitura', updated: 'Atualizado em',
    readMore: 'Ler artigo', onPage: 'Neste artigo', keepReading: 'Continue lendo', empty: 'O primeiro artigo está a caminho.',
    langLabel: 'Versão em português', crumb: 'Navegação', main: 'Principal', mailSubject: 'Novo projeto',
  },
};
const LANGS = ['pt', 'en'];
const other = (lang) => (lang === 'pt' ? 'en' : 'pt');

const errors = [];
const warnings = [];

// ---------- helpers ----------
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const isoDate = (d) => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10);
const niceDate = (d, lang) => new Date(d + 'T12:00:00Z').toLocaleDateString(L[lang].dateLocale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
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
        return `<div class="table-wrap">${marked.Renderer.prototype.table.call(this, token)}</div>`;
      },
    },
  });
  return { html: marked.parse(md), toc };
}

// ---------- load posts ----------
const posts = { pt: [], en: [] };
for (const lang of LANGS) {
  const dir = path.join(root, 'content/posts', lang);
  if (!fs.existsSync(dir)) continue;
  posts[lang] = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const file = `content/posts/${lang}/${f}`;
    const { data, content } = matter(fs.readFileSync(path.join(dir, f), 'utf8'));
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
      lang, file, slug, html, toc, words,
      key: data.key ? String(data.key) : null,
      title: String(data.title || ''),
      description: desc,
      date: data.date ? isoDate(data.date) : '',
      updated: data.updated ? isoDate(data.updated) : null,
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      cover: data.cover || null,
      coverAlt: data.cover_alt || '',
      minutes: Math.max(1, Math.round(words / 230)),
      url: `${L[lang].blog}${slug}/`,
    };
  }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

  const seen = new Set();
  for (const p of posts[lang]) { if (seen.has(p.slug)) errors.push(`duplicate slug "${p.slug}" in ${lang}`); seen.add(p.slug); }
}
const today = new Date().toISOString().slice(0, 10);
for (const lang of LANGS) for (const p of posts[lang]) {
  if (p.date > today) warnings.push(`${p.file}: dated in the future (${p.date}); it is still published`);
  p.twin = p.key ? posts[other(lang)].find((q) => q.key === p.key) || null : null;
}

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

// alternates: { pt: 'blog/x/', en: 'en/blog/y/' } as paths
function head(lang, { title, description, url, image, alternates, type = 'website', extra = '', noindex = false }) {
  const t = L[lang];
  const alt = alternates ? LANGS.map((l) => `<link rel="alternate" hreflang="${L[l].hreflang}" href="${abs(alternates[l])}">`).join('\n  ')
    + `\n  <link rel="alternate" hreflang="x-default" href="${abs(alternates.en)}">` : '';
  return `<!doctype html>
<html lang="${t.htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${url}">
  ${alt}
  ${noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
  ${cfg.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(cfg.googleSiteVerification)}">` : ''}
  <meta property="og:site_name" content="${esc(cfg.siteName)}">
  <meta property="og:type" content="${type}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${image}">
  <meta property="og:locale" content="${t.ogLocale}">
  <meta property="og:locale:alternate" content="${L[other(lang)].ogLocale}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${image}">
  ${extra}
  <link rel="alternate" type="application/rss+xml" title="${esc(t.blogName)}" href="${abs(t.blog + 'feed.xml')}">
  <link rel="alternate" type="application/feed+json" title="${esc(t.blogName)}" href="${abs(t.blog + 'feed.json')}">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23141214'/%3E%3Ctext x='16' y='23' font-family='Georgia,serif' font-style='italic' font-size='22' text-anchor='middle' fill='%23B48AAE'%3Eu%3C/text%3E%3C/svg%3E">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=Instrument+Sans:wdth,wght@75..100,400..700&family=Instrument+Serif:ital@0;1&family=DM+Mono:wght@300;400;500&display=swap">
  <link rel="stylesheet" href="${rel('styles.css')}">
  <link rel="stylesheet" href="${rel('blog.css')}">
</head>
<body class="blog-page">`;
}

const langSwitch = (lang, alternates) => {
  const o = other(lang);
  const link = `<a href="${rel(alternates?.[o] ?? L[o].blog)}" hreflang="${L[o].hreflang}" lang="${L[o].hreflang}" aria-label="${L[o].langLabel}">${o.toUpperCase()}</a>`;
  const cur = `<b aria-current="true">${lang.toUpperCase()}</b>`;
  return `<span class="mono lang">${lang === 'pt' ? `${cur} / ${link}` : `${link} / ${cur}`}</span>`;
};

const header = (lang, alternates) => {
  const t = L[lang];
  return `
  <header class="wrap site-header">
    <a href="${rel(t.home)}" class="wm" aria-label="MAUV — ${t.home_}"><span>M</span><span>A</span><span class="u">u</span><span>V</span></a>
    <nav class="mono site-nav" aria-label="${t.main}">
      <a href="${rel(t.nav.services[0])}">${t.nav.services[1]}</a>
      <a href="${rel(t.blog)}" aria-current="page">${t.nav.blog}</a>
      ${NL && lang === 'en' ? '<a href="#newsletter">Newsletter</a>' : ''}
      <a href="${rel(t.nav.contact[0])}">${t.nav.contact[1]}</a>
    </nav>
    <div class="header-actions">
      ${langSwitch(lang, alternates)}
      <a href="mailto:${cfg.contactEmail}?subject=${encodeURIComponent(t.mailSubject)}" class="btn btn-light">${t.cta}</a>
    </div>
  </header>`;
};

const newsletterBlock = (lang) => !NL || lang !== 'en' ? '' : `
  <section id="newsletter" class="nl" aria-labelledby="nl-title">
    <div class="wrap nl-inner">
      <div class="nl-copy">
        <span class="mono">Newsletter</span>
        <h2 id="nl-title">Get the next article <i>in your inbox</i>.</h2>
        <p>One email when a new article goes live. No spam, no sharing your address, unsubscribe in one click.</p>
      </div>
      <form class="nl-form" data-newsletter action="${cfg.newsletterEndpoint}/subscribe" method="post" novalidate>
        <label for="nl-email" class="sr-only">Email address</label>
        <div class="nl-row">
          <input id="nl-email" type="email" name="email" required autocomplete="email" inputmode="email" placeholder="you@company.com">
          <button type="submit" class="btn btn-dark">Subscribe <span class="arr" aria-hidden="true">→</span></button>
        </div>
        <div class="hp" aria-hidden="true"><label>Leave empty <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="nl-note">We'll send a confirmation link first. By subscribing you agree to our privacy notice.</p>
        <p class="nl-status" role="status" aria-live="polite"></p>
      </form>
    </div>
  </section>`;

const footer = (lang) => `
  <footer class="blog-foot">
    <div class="wrap mono contact-foot">
      <span>${esc(cfg.siteName)}</span>
      <a href="mailto:${cfg.contactEmail}">${cfg.contactEmail}</a>
      <a href="${cfg.instagram}" target="_blank" rel="noopener">Instagram — @mauvstudio_</a>
      <a href="${rel(L[lang].blog + 'feed.xml')}">RSS</a>
      <span>© ${new Date().getFullYear()}</span>
    </div>
  </footer>
  ${NL && lang === 'en' ? `<script>window.MAUV_NEWSLETTER=${JSON.stringify(cfg.newsletterEndpoint)}</script>
  <script src="${rel('newsletter.js')}" defer></script>` : ''}
</body>
</html>
`;

const card = (p) => `
      <li class="post-card">
        <a href="${rel(p.url)}">
          <span class="mono post-meta"><time datetime="${p.date}">${niceDate(p.date, p.lang)}</time> · ${p.minutes} ${L[p.lang].minRead}</span>
          <h2>${esc(p.title)}</h2>
          <p>${esc(p.description)}</p>
          <span class="mono post-more">${L[p.lang].readMore} <span aria-hidden="true">→</span></span>
        </a>
      </li>`;

for (const lang of LANGS) {
  const t = L[lang];
  const list = posts[lang];
  const blogAlternates = { pt: L.pt.blog, en: L.en.blog };

  // ---------- blog index ----------
  {
    const url = abs(t.blog);
    const extra = jsonld({
      '@context': 'https://schema.org',
      '@graph': [
        org,
        { '@type': 'Blog', '@id': url + '#blog', name: t.blogName, description: t.blogDescription, url, inLanguage: t.htmlLang, publisher: { '@id': org['@id'] },
          blogPost: list.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: abs(p.url), datePublished: p.date })) },
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: t.home_, item: abs(t.home) },
          { '@type': 'ListItem', position: 2, name: t.nav.blog, item: url },
        ] },
      ],
    });
    write(`${t.blog}index.html`, `${head(lang, { title: t.blogTitle, description: t.blogDescription, url, image: abs(cfg.defaultImage), alternates: blogAlternates, extra })}
  <div class="blog-top">${header(lang, blogAlternates)}
    <section class="wrap blog-hero">
      <span class="mono accent"><i class="dot"></i>${t.heroKicker}</span>
      <h1>${t.heroTitle}</h1>
      <p>${esc(t.blogDescription)}</p>
    </section>
  </div>
  <main class="wrap blog-list">
    ${list.length ? `<ol class="post-grid">${list.map(card).join('')}\n    </ol>` : `<p class="empty">${t.empty}</p>`}
  </main>
  ${newsletterBlock(lang)}
  ${footer(lang)}`);
  }

  // ---------- posts ----------
  for (const p of list) {
    const url = abs(p.url);
    const image = p.cover ? imgUrl(p.cover) : abs(cfg.defaultImage);
    const alternates = p.twin ? { [lang]: p.url, [other(lang)]: p.twin.url } : null;
    const related = list.filter((q) => q !== p)
      .map((q) => ({ q, score: q.tags.filter((x) => p.tags.includes(x)).length }))
      .sort((a, b) => b.score - a.score || b.q.date.localeCompare(a.q.date)).slice(0, 2).map((x) => x.q);
    const extra = [
      `<meta property="article:published_time" content="${p.date}">`,
      p.updated ? `<meta property="article:modified_time" content="${p.updated}">` : '',
      ...p.tags.map((x) => `<meta property="article:tag" content="${esc(x)}">`),
      jsonld({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'BlogPosting', '@id': url + '#article', headline: p.title, description: p.description, url, mainEntityOfPage: url,
            image: [image], datePublished: p.date, dateModified: p.updated || p.date, inLanguage: t.htmlLang, wordCount: p.words,
            keywords: p.tags.join(', ') || undefined, author: { '@id': org['@id'] }, publisher: { '@id': org['@id'] },
            isPartOf: { '@id': abs(t.blog + '#blog') } },
          org,
          { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: t.home_, item: abs(t.home) },
            { '@type': 'ListItem', position: 2, name: t.nav.blog, item: abs(t.blog) },
            { '@type': 'ListItem', position: 3, name: p.title, item: url },
          ] },
        ],
      }),
    ].filter(Boolean).join('\n  ');

    write(`${p.url}index.html`, `${head(lang, { title: `${p.title} | MAUV`, description: p.description, url, image, type: 'article', alternates, extra })}
  <div class="blog-top">${header(lang, alternates)}
    <header class="wrap article-head">
      <nav class="mono crumbs" aria-label="${t.crumb}"><a href="${rel(t.home)}">${t.home_}</a> <span aria-hidden="true">/</span> <a href="${rel(t.blog)}">${t.nav.blog}</a></nav>
      <h1>${esc(p.title)}</h1>
      <p class="lede">${esc(p.description)}</p>
      <p class="mono post-meta">${t.by} · <time datetime="${p.date}">${niceDate(p.date, lang)}</time>${p.updated ? ` · ${t.updated} <time datetime="${p.updated}">${niceDate(p.updated, lang)}</time>` : ''} · ${p.minutes} ${t.minRead}</p>
    </header>
  </div>
  <main class="article-wrap">
    ${p.cover ? `<figure class="wrap article-cover"><img src="${esc(imgUrl(p.cover))}" alt="${esc(p.coverAlt)}" width="1600" height="900" fetchpriority="high"></figure>` : ''}
    <div class="wrap article-grid">
      ${p.toc.length > 2 ? `<aside class="toc" aria-label="${t.onPage}"><span class="mono">${t.onPage}</span><ol>${p.toc.map((x) => `<li><a href="#${x.id}">${esc(x.text)}</a></li>`).join('')}</ol></aside>` : '<div></div>'}
      <article class="prose">
${p.html}
        ${p.tags.length ? `<p class="mono tags">${p.tags.map((x) => `<span>${esc(x)}</span>`).join('')}</p>` : ''}
      </article>
    </div>
    ${related.length ? `<section class="wrap related" aria-labelledby="rel-title"><h2 id="rel-title" class="mono">${t.keepReading}</h2><ol class="post-grid">${related.map(card).join('')}</ol></section>` : ''}
  </main>
  ${newsletterBlock(lang)}
  ${footer(lang)}`);
  }

  // ---------- feeds ----------
  const feedPosts = list.slice(0, 20);
  const lastBuild = list[0] ? new Date(list[0].date + 'T12:00:00Z').toUTCString() : new Date().toUTCString();
  write(`${t.blog}feed.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>${esc(t.blogName)}</title>
  <link>${abs(t.blog)}</link>
  <description>${esc(t.blogDescription)}</description>
  <language>${t.htmlLang}</language>
  <lastBuildDate>${lastBuild}</lastBuildDate>
  <atom:link href="${abs(t.blog + 'feed.xml')}" rel="self" type="application/rss+xml"/>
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
  // JSON Feed (the newsletter sender reads one of these; see supabase/functions/newsletter)
  write(`${t.blog}feed.json`, JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title: t.blogName,
    home_page_url: abs(t.blog),
    feed_url: abs(t.blog + 'feed.json'),
    description: t.blogDescription,
    language: t.htmlLang,
    items: feedPosts.map((p) => ({
      id: p.slug, url: abs(p.url), title: p.title, summary: p.description,
      image: p.cover ? imgUrl(p.cover) : undefined,
      date_published: p.date + 'T12:00:00Z', date_modified: (p.updated || p.date) + 'T12:00:00Z', tags: p.tags,
    })),
  }, null, 2) + '\n');
}

// ---------- old URLs that moved (the EN Journal was briefly at /blog/<slug>/) ----------
for (const p of posts.en) {
  const legacy = `blog/${p.slug}/`;
  if (posts.pt.some((q) => q.url === legacy)) continue;
  write(`${legacy}index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(p.title)}</title>
<link rel="canonical" href="${abs(p.url)}"><meta name="robots" content="noindex, follow">
<meta http-equiv="refresh" content="0; url=${rel(p.url)}"></head>
<body><p>This article moved to <a href="${rel(p.url)}">${esc(p.title)}</a>.</p></body></html>
`);
}

// ---------- sitemap & robots ----------
const xhtml = (alts) => LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${L[l].hreflang}" href="${abs(alts[l])}"/>`).join('')
  + `<xhtml:link rel="alternate" hreflang="x-default" href="${abs(alts.en)}"/>`;
const entries = [];
const pages = [
  { alts: { pt: '', en: 'en/' }, lastmod: today, priority: '1.0' },
  { alts: { pt: L.pt.blog, en: L.en.blog }, lastmod: [posts.pt[0]?.date, posts.en[0]?.date].filter(Boolean).sort().pop() || today, priority: '0.8' },
];
for (const u of pages) for (const l of LANGS) entries.push(`  <url><loc>${abs(u.alts[l])}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority>${xhtml(u.alts)}</url>`);
for (const l of LANGS) for (const p of posts[l]) {
  const alts = p.twin ? { [l]: p.url, [other(l)]: p.twin.url } : null;
  entries.push(`  <url><loc>${abs(p.url)}</loc><lastmod>${p.updated || p.date}</lastmod><priority>0.7</priority>${alts ? xhtml(alts) : ''}</url>`);
}
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>
`);
// Note: crawlers only read robots.txt at the domain root. On a project page
// (user.github.io/repo/) this file takes effect once a custom domain is set.
write('robots.txt', `User-agent: *
Allow: /

Sitemap: ${abs('sitemap.xml')}
`);

console.log(LANGS.map((l) => `${l}: ${posts[l].map((p) => p.slug).join(', ') || '—'}`).join(' | '));
if (warnings.length) console.warn('Warnings:\n  ' + warnings.join('\n  '));

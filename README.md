# MAUV — Landing page + Journal

Landing page da MAUV Tech & Design Studio. HTML + CSS puro; o blog é gerado em HTML estático.

- `index.html` — página principal
- `styles.css` — estilo (cores e fontes em variáveis no topo)
- `blog.css`, `newsletter.js` — estilo do blog e formulário da newsletter

A seção **Projetos** está comentada no `index.html` até termos cases reais; para reativar, remova o comentário e descomente os links "Projetos" (menu) e "Ver projetos" (hero).

Publicado via GitHub Pages (branch `main`, pasta raiz).

## Blog (MAUV Journal)

**Publicar um post:** crie `content/posts/meu-post.md` e faça commit na `main`.

```md
---
title: "Título (até ~60 caracteres)"
description: "Resumo para o Google, 50 a 160 caracteres."
date: 2027-01-15
tags: [website, pricing]
cover: assets/minha-capa.jpg      # opcional (1600×900); exige cover_alt
cover_alt: "Descrição da imagem"
draft: true                        # remova para publicar
---

Texto em Markdown. Use ## para seções (o título já é o h1).
```

A GitHub Action **Build blog** gera `blog/`, `privacy/`, `sitemap.xml`, `robots.txt` e os feeds (`blog/feed.xml`, `blog/feed.json`) e faz commit. Para testar no computador: `npm install && npm run build`.

SEO incluído: title e description únicos, canonical, Open Graph/Twitter, JSON-LD (BlogPosting, Organization, BreadcrumbList), sitemap, RSS, URLs limpas, sumário com âncoras, alt obrigatório em imagens (o build falha sem ele). Endereço do site e caminho base ficam em `site.config.json` (troque ao usar domínio próprio).

## Newsletter

- Formulário → edge function `newsletter` no Supabase (`supabase/functions/newsletter`), tabelas em `supabase/migrations`.
- Dupla confirmação (double opt-in), descadastro em um clique, aviso de privacidade em `/privacy/`.
- A cada 30 min o banco chama `/dispatch`, que lê `blog/feed.json` e envia os posts novos para quem confirmou. Cada post é enviado uma vez só.
- Segredos ficam só no Supabase (Edge Functions → Secrets): `BREVO_API_KEY`, `NEWSLETTER_SENDING` (`off` padrão, `test` ou `on`), `TEST_ALLOWLIST`, `MAILING_ADDRESS`.

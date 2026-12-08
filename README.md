# MAUV — Landing page + Journal

Landing page da MAUV Tech & Design Studio. HTML + CSS puro; o blog é gerado em HTML estático.

- `index.html` — página principal
- `styles.css` — estilo (cores e fontes em variáveis no topo)
- `blog.css`, `newsletter.js` — estilo do blog e formulário da newsletter

A seção **Projetos** está comentada no `index.html` até termos cases reais; para reativar, remova o comentário e descomente os links "Projetos" (menu) e "Ver projetos" (hero).

Publicado via GitHub Pages (branch `main`, pasta raiz).

## Idiomas

- Português (Brasil): `/` e `/blog/`
- Inglês (EUA, Canadá, Holanda): `/en/` e `/en/blog/`

O seletor PT / EN no topo leva para a mesma página no outro idioma. As páginas iniciais (`index.html` e `en/index.html`) são escritas à mão, cada uma com texto próprio para o seu público (não é tradução literal).

## Blog

**Publicar um post:** crie `content/posts/pt/meu-post.md` (ou `content/posts/en/...`) e faça commit na `main`.

```md
---
title: "Título (até ~60 caracteres)"
description: "Resumo para o Google, 50 a 160 caracteres."
date: 2027-01-15
tags: [site, preço]
key: preco-de-site        # mesmo valor na versão do outro idioma (liga as duas no seletor e no hreflang)
cover: assets/minha-capa.jpg      # opcional (1600×900); exige cover_alt
cover_alt: "Descrição da imagem"
draft: true                        # remova para publicar
---

Texto em Markdown. Use ## para seções (o título já é o h1).
```

A GitHub Action **Build blog** gera `blog/`, `en/blog/`, `sitemap.xml`, `robots.txt` e os feeds e faz commit. Para testar no computador: `npm install && npm run build`.

SEO incluído: title e description únicos, canonical, hreflang (pt-BR, en, x-default) nas páginas e no sitemap, Open Graph/Twitter, JSON-LD (BlogPosting, Organization, BreadcrumbList), RSS por idioma, URLs limpas, sumário com âncoras, alt obrigatório em imagens. Endereço do site e caminho base ficam em `site.config.json` (troque ao usar domínio próprio).

## Newsletter (desligada)

O formulário está fora do site (`"newsletter": false` em `site.config.json`). O código continua pronto. Ao religar: ajuste `SITE_URL`/feed na edge function para o feed do idioma desejado (`en/blog/feed.json` ou `blog/feed.json`) e recrie as páginas de confirmação e o aviso de privacidade (estão no histórico do PR 1).


- Formulário → edge function `newsletter` no Supabase (`supabase/functions/newsletter`), tabelas em `supabase/migrations`.
- Dupla confirmação (double opt-in), descadastro em um clique, aviso de privacidade em `/privacy/`.
- A cada 30 min o banco chama `/dispatch`, que lê `blog/feed.json` e envia os posts novos para quem confirmou. Cada post é enviado uma vez só.
- Segredos ficam só no Supabase (Edge Functions → Secrets): `BREVO_API_KEY`, `NEWSLETTER_SENDING` (`off` padrão, `test` ou `on`), `TEST_ALLOWLIST`, `MAILING_ADDRESS`.

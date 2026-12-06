/**
 * Post-build: give every route a real HTML file so GitHub Pages serves 200
 * (not the 404.html SPA fallback, which Google treats as "not found").
 *
 * - /articles/<slug>/ and /<legal-slug>/ get route-specific <title>,
 *   description, canonical, og tags and crawlable static content inside #root
 *   (React replaces it on mount; the .prerender fade-in style lives in index.html).
 * - Old WordPress URLs (/time-management/<slug>/) redirect to the new ones.
 * - sitemap.xml is generated from the same data, so it can't drift.
 *
 * Content comes straight from src/data/*.ts (loaded through Vite), so there is
 * one source of truth for the app and the static pages.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const SITE = 'https://connecting-dots.coach';

const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { articles } = await vite.ssrLoadModule('/src/data/articles.ts');
const { legalPages } = await vite.ssrLoadModule('/src/data/legalPages.ts');
await vite.close();

const indexHtml = readFileSync(resolve(dist, 'index.html'), 'utf-8');

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Mirrors the block rules of renderContent in ArticlePage/LegalPage.
const inline = (t) =>
  esc(t)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
const md = (text) =>
  text
    .split('\n\n')
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      if (b === '---') return '<hr>';
      const h = b.match(/^(#{2,4}) (.+)$/);
      if (h) return `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`;
      if (b.startsWith('- ')) {
        const items = b.split('\n').filter((l) => l.startsWith('- ')).map((l) => `<li>${inline(l.slice(2))}</li>`);
        return `<ul>${items.join('')}</ul>`;
      }
      return `<p>${inline(b)}</p>`;
    })
    .join('\n        ');

const MAIN_STYLE = 'max-width:44rem;margin:0 auto;padding:4rem 1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:inherit';

function page({ path, title, description, body, type = 'article' }) {
  const url = `${SITE}/${path}/`;
  const fullTitle = `${title} | Connecting Dots`;
  let html = indexHtml;
  const swap = (re, val, label) => {
    if (!re.test(html)) throw new Error(`${label} not found in dist/index.html`);
    html = html.replace(re, val);
  };
  swap(/<title>[^<]*<\/title>/, `<title>${esc(fullTitle)}</title>`, 'title');
  swap(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${esc(description)}"`, 'description');
  swap(/<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${url}"`, 'canonical');
  swap(/<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${url}"`, 'og:url');
  swap(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${esc(fullTitle)}"`, 'og:title');
  swap(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${esc(description)}"`, 'og:description');
  swap(/<meta property="og:type" content="[^"]*"/, `<meta property="og:type" content="${type}"`, 'og:type');
  swap(
    /<div id="root">[\s\S]*?<\/main>\s*<\/div>/,
    `<div id="root">\n      <main class="prerender" style="${MAIN_STYLE}">\n        ${body}\n        <p><a href="/">Connecting Dots — Coaching &amp; Mentoring by Ioana Ognibeni</a></p>\n      </main>\n    </div>`,
    'root',
  );
  mkdirSync(resolve(dist, path), { recursive: true });
  writeFileSync(resolve(dist, path, 'index.html'), html);
  return url;
}

function redirect(from, to) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<title>Moved</title>
<link rel="canonical" href="${to}">
<meta http-equiv="refresh" content="0; url=${to}">
</head><body><p>This page has moved: <a href="${to}">${to}</a></p></body></html>
`;
  mkdirSync(resolve(dist, from), { recursive: true });
  writeFileSync(resolve(dist, from, 'index.html'), html);
}

const urls = [`${SITE}/`];
for (const a of articles) {
  urls.push(page({ path: `articles/${a.slug}`, title: a.title, description: a.excerpt, body: `<h1>${esc(a.title)}</h1>\n        ${md(a.content)}` }));
  redirect(`time-management/${a.slug}`, `${SITE}/articles/${a.slug}/`);
}
for (const p of legalPages) {
  urls.push(page({ path: p.slug, title: p.title, description: p.description, body: `<h1>${esc(p.title)}</h1>\n        ${md(p.content)}`, type: 'website' }));
}

const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  resolve(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${today}</lastmod>\n  </url>`)
    .join('\n')}\n</urlset>\n`,
);

console.log(`Static pages: ${articles.length} articles, ${legalPages.length} legal, ${articles.length} WP redirects, sitemap with ${urls.length} URLs`);

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  OG_IMAGE_URL,
  PAGE_META,
  SITE_NAME,
  WEBSITE_JSON_LD,
} from '../src/seo/metadata.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(CLIENT_DIR, 'dist');
const SSR_DIR = path.join(CLIENT_DIR, 'dist-ssr');

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildHeadTags(meta, { includeJsonLd = false } = {}) {
  const title = escapeAttr(meta.title);
  const desc = escapeAttr(meta.description);
  const canonical = escapeAttr(meta.canonical);
  const robots = escapeAttr(meta.robots);
  const ogImg = escapeAttr(OG_IMAGE_URL);
  const siteName = escapeAttr(SITE_NAME);

  const lines = [
    `<title>${title}</title>`,
    `<meta name="description" content="${desc}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${siteName}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${ogImg}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Hidden WUBian - Anonymous 1-to-1 Campus Text Chat" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${desc}" />`,
    `<meta name="twitter:image" content="${ogImg}" />`,
  ];

  if (includeJsonLd) {
    lines.push(`<script type="application/ld+json">${JSON.stringify(WEBSITE_JSON_LD)}</script>`);
  }

  return lines.join('\n    ');
}

async function run() {
  const templatePath = path.join(DIST_DIR, 'index.html');
  const template = fs.readFileSync(templatePath, 'utf8');

  const ssrEntryPath = path.join(SSR_DIR, 'entry-prerender.js');
  const { renderRoute } = await import(pathToFileURL(ssrEntryPath).href);

  // 1. Prerender public SEO pages to real static HTML (readable without JS)
  const publicRoutes = [
    { url: '/', outFile: path.join(DIST_DIR, 'index.html'), includeJsonLd: true },
    { url: '/about', outFile: path.join(DIST_DIR, 'about', 'index.html'), includeJsonLd: true },
    { url: '/faq', outFile: path.join(DIST_DIR, 'faq', 'index.html'), includeJsonLd: false },
    { url: '/rules', outFile: path.join(DIST_DIR, 'rules', 'index.html'), includeJsonLd: false },
    { url: '/privacy', outFile: path.join(DIST_DIR, 'privacy', 'index.html'), includeJsonLd: false },
  ];

  for (const route of publicRoutes) {
    const meta = PAGE_META[route.url];
    const headTags = buildHeadTags(meta, { includeJsonLd: route.includeJsonLd });
    const appHtml = renderRoute(route.url);

    const html = template
      .replace('<!--app-head-->', headTags)
      .replace('<!--app-html-->', appHtml);

    fs.mkdirSync(path.dirname(route.outFile), { recursive: true });
    fs.writeFileSync(route.outFile, html, 'utf8');
    console.log(`[PRERENDER] Built ${path.relative(DIST_DIR, route.outFile)} (${route.url})`);
  }

  // 2. Emit noindex SPA shells directly for every private/interactive route so Vercel serves them reliably with 200 OK
  const appShellMeta = {
    title: 'Hidden WUBian',
    description: 'Anonymous 1-to-1 campus chat.',
    canonical: 'https://hiddenwubian.vercel.app/',
    robots: 'noindex, nofollow',
  };
  const noindexShellHtml = template
    .replace('<!--app-head-->', buildHeadTags(appShellMeta, { includeJsonLd: false }))
    .replace('<!--app-html-->', '');

  const privateShellFiles = [
    path.join(DIST_DIR, 'app.html'),
    path.join(DIST_DIR, 'gate', 'index.html'),
    path.join(DIST_DIR, 'chat', 'index.html'),
    path.join(DIST_DIR, 'friends', 'index.html'),
    path.join(DIST_DIR, 'archive', 'index.html'),
    path.join(DIST_DIR, 'archive', 'dashboard', 'index.html'),
  ];

  for (const filePath of privateShellFiles) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, noindexShellHtml, 'utf8');
  }
  console.log('[PRERENDER] Built noindex shells for /gate, /chat, /friends, /archive, /archive/dashboard');

  // 3. Prerender our custom interactive 404 error page into dist/404.html (Vercel serves with true HTTP 404!)
  const notFoundMeta = {
    title: 'Page Not Found - Hidden WUBian',
    description: 'This page could not be found on Hidden WUBian.',
    canonical: 'https://hiddenwubian.vercel.app/',
    robots: 'noindex, nofollow',
  };
  const notFoundHtml = template
    .replace('<!--app-head-->', buildHeadTags(notFoundMeta, { includeJsonLd: false }))
    .replace('<!--app-html-->', renderRoute('/not-found-404'));
  fs.writeFileSync(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf8');
  console.log('[PRERENDER] Built custom 404.html');

  // 4. Clean up temporary SSR bundle
  fs.rmSync(SSR_DIR, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('[PRERENDER] Failed:', err);
  process.exit(1);
});

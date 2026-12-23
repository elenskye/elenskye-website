import { access, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { listFiles } from './lib/files.mjs';
import { absoluteSitePath, pathDifferences } from './lib/html.mjs';
import { readWanderWorks, wanderPaths } from './lib/wander-works.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const errors = [];

const zhSearch = await readFile(join(dist, 'search/index.html'), 'utf8');
const enSearch = await readFile(join(dist, 'en/search/index.html'), 'utf8');
const zhHome = await readFile(join(dist, 'index.html'), 'utf8');
const enHome = await readFile(join(dist, 'en/index.html'), 'utf8');
const zhFeed = await readFile(join(dist, 'rss.xml'), 'utf8');
const enFeed = await readFile(join(dist, 'en/rss.xml'), 'utf8');
const robots = await readFile(join(dist, 'robots.txt'), 'utf8');

for (const [label, html, lang, feed] of [
  ['Chinese search', zhSearch, 'zh-CN', '/rss.xml'],
  ['English search', enSearch, 'en', '/en/rss.xml'],
]) {
  if (!html.includes(`<html lang="${lang}">`)) errors.push(`${label}: wrong document language`);
  if (!html.includes('data-search-root')) errors.push(`${label}: missing search interface`);
  if (!html.includes('data-search-documents')) errors.push(`${label}: missing local fallback index`);
  if (!html.includes('data-pagefind-ready="true"')) errors.push(`${label}: production Pagefind flag is not enabled`);
  if (!html.includes('data-pagefind-ignore')) errors.push(`${label}: search interface must be excluded from its own index`);
  if (!html.includes('src="/scripts/site-search.js"')) errors.push(`${label}: missing unbundled search controller`);
  if (html.includes('__VITE_PRELOAD__')) errors.push(`${label}: contains a broken build-time Pagefind preload placeholder`);
  if (!html.includes(`type="application/rss+xml"`) || !html.includes(`href="${feed}"`)) {
    errors.push(`${label}: missing localized RSS discovery metadata`);
  }
}

const fallbackDocuments = (label, html) => {
  const match = html.match(/<script[^>]*data-search-documents[^>]*>([\s\S]*?)<\/script>/);
  if (!match) {
    errors.push(`${label}: local fallback payload is missing`);
    return [];
  }
  try {
    return JSON.parse(match[1]);
  } catch {
    errors.push(`${label}: local fallback payload is invalid JSON`);
    return [];
  }
};

// 每种语言的索引和 RSS 只收、也要收全这种语言该有的详情页，不重复。一篇都没有时都该是空的。
const works = await readWanderWorks(root);
const fragments = await listFiles(join(dist, 'pagefind/fragment'), { optional: true });
let detailCount = 0;
for (const [label, html, feed, locale, language] of [
  ['Chinese', zhSearch, zhFeed, 'zh', 'zh-cn'],
  ['English', enSearch, enFeed, 'en', 'en'],
]) {
  const expected = wanderPaths(works, locale);
  detailCount += expected.length;
  const compare = (name, paths) => {
    for (const difference of pathDifferences(expected, paths)) errors.push(`${label} ${name}: ${difference}`);
  };

  compare('fallback search', fallbackDocuments(label, html).map((document) => document.url));
  compare(
    'RSS',
    [...feed.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => absoluteSitePath(/<link>([^<]*)<\/link>/.exec(item)?.[1]))
  );
  // 片段是 gzip，里面是一段标识加 JSON。
  compare(
    'Pagefind',
    await Promise.all(
      fragments
        .filter((file) => basename(file).startsWith(`${language}_`))
        .map(async (file) => {
          const text = gunzipSync(await readFile(file)).toString();
          return JSON.parse(text.slice(text.indexOf('{'))).url;
        })
    )
  );

  if (expected.length === 0) continue;
  const index = JSON.parse(await readFile(join(dist, 'pagefind/pagefind-entry.json'), 'utf8')).languages[language];
  if (!(await listFiles(join(dist, 'pagefind/index'), { optional: true })).some((file) => basename(file).startsWith(`${language}_`))) {
    errors.push(`${label}: missing Pagefind index shards`);
  }
  // Pagefind 没有中文词干，中文的 wasm 是 null，运行时用 unknown 那份。
  for (const file of [`pagefind.${index?.hash}.pf_meta`, `wasm.${index?.wasm ?? 'unknown'}.pagefind`]) {
    await access(join(dist, 'pagefind', file)).catch(() => errors.push(`${label}: missing pagefind/${file}`));
  }
}

for (const [label, html, feed] of [
  ['Chinese footer', zhHome, '/rss.xml'],
  ['English footer', enHome, '/en/rss.xml'],
]) {
  if (!html.includes(`class="footer-rss-link" href="${feed}"`) || !html.includes('>RSS Feed</span>')) {
    errors.push(`${label}: missing RSS Feed button beneath the footer heading`);
  }
  const footerNavigation = html.match(/<nav class="footer-columns"[\s\S]*?<\/nav>/)?.[0] ?? '';
  if (footerNavigation.includes(`href="${feed}"`)) {
    errors.push(`${label}: RSS link still appears in the footer navigation columns`);
  }
}

if (!zhFeed.includes('<language>zh-CN</language>')) errors.push('Chinese RSS: missing zh-CN policy');
if (!enFeed.includes('<language>en</language>')) errors.push('English RSS: missing en policy');

if (!robots.includes('Sitemap: https://elenskye.com/sitemap.xml')) errors.push('robots: missing sitemap discovery');

const searchController = await readFile(join(dist, 'scripts/site-search.js'), 'utf8');
if (!/\bimport\(\s*['"`]\/pagefind\/pagefind\.js/.test(searchController)) {
  errors.push('Search controller: missing browser-time Pagefind import');
}
if (!searchController.includes('data-search-documents')) {
  errors.push('Search controller: missing development/failure fallback');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  const itemCount = (xml) => (xml.match(/<item>/g) ?? []).length;
  console.log(`Discovery QA passed: ${detailCount} Wander-only search pages, ${itemCount(zhFeed)} Chinese RSS items, ${itemCount(enFeed)} English RSS items`);
}

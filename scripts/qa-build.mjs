import { access, readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { watermarkImage } from '../src/vendor/vermilion/watermark/watermark.mjs';
import { listArtworkFiles } from './lib/artwork-refs.mjs';
import { hasRule } from './lib/css.mjs';
import { listFiles, posixRelative } from './lib/files.mjs';
import { absoluteSitePath, pathDifferences, sitePath, tags } from './lib/html.mjs';
import { readWanderWorks, wanderPaths } from './lib/wander-works.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');

const required = [
  'index.html',
  'en/index.html',
  'career/index.html',
  'en/career/index.html',
  'now/index.html',
  'en/now/index.html',
  'about/index.html',
  'en/about/index.html',
  'search/index.html',
  'en/search/index.html',
  '404.html',
  'robots.txt',
  'sitemap.xml',
  'rss.xml',
  'en/rss.xml',
  'pagefind/pagefind.js',
  'scripts/site-search.js',
  'favicon.svg',
  'love-shuyu/index.html',
];

for (const path of required) await access(join(dist, path));

// Pages that ship in the build but are not production content pages. They carry
// no description/canonical/OG metadata and no unique h1 by design, and they are
// deliberately absent from the sitemap, so they must not affect release metadata
// checks or URL counts.
//   - design-preview: the owner's local visual lab, gitignored.
//   - love-shuyu: the Phase 18 hidden page. noindex, nofollow, no in-site entry
//     point, excluded from sitemap, RSS and Pagefind by design. It has its own
//     checks near the end of this file.
const localOnlyHtml = new Set(['design-preview/index.html', 'love-shuyu/index.html']);
const distFiles = await listFiles(dist);
const errors = [];

// 页面路径 → HTML，路径相对 dist。
const pages = new Map();
for (const file of distFiles) {
  const label = posixRelative(dist, file);
  if (label.endsWith('.html') && !localOnlyHtml.has(label)) pages.set(label, await readFile(file, 'utf8'));
}
const pagePath = (label) => `/${label.replace(/(^|\/)index\.html$/, '$1')}`;

const works = await readWanderWorks(root);
const wanderPages = [...wanderPaths(works, 'zh'), ...wanderPaths(works, 'en')];

// 只针对部分页面的检查都从这里挑页面，并说明该有几页。路径写法一错就会
// 一页都挑不中、又照样通过（发生过），所以数目不对就算失败。
const pagesMatching = (check, pattern, count) => {
  const matched = [...pages].filter(([label]) => pattern.test(label));
  if (matched.length !== count) errors.push(`dist: the ${check} check found ${matched.length} pages, expected ${count}`);
  return matched;
};

const wanderPage = /^(en\/)?wander\/[^/]+\/index\.html$/;
for (const path of wanderPages) {
  if (!pages.has(`${path.slice(1)}index.html`)) errors.push(`dist: missing Wander page ${path}`);
}

const checkPng = async (relativePath, expectedWidth, expectedHeight, maxBytes) => {
  const data = await readFile(join(dist, relativePath));
  const isPng =
    data.length >= 24 &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!isPng) {
    errors.push(`${relativePath}: expected a valid PNG`);
    return;
  }
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (width !== expectedWidth || height !== expectedHeight) {
    errors.push(
      `${relativePath}: expected ${expectedWidth}x${expectedHeight}, found ${width}x${height}`
    );
  }
  if (data.length > maxBytes) {
    errors.push(`${relativePath}: expected at most ${maxBytes} bytes, found ${data.length}`);
  }
};

// The default share image is synced from visual-atelier (src/vendor/vermilion/)
// and bundled with a hashed name, so find it through the home page's og:image.
const homeHtml = pages.get('index.html');
const defaultOgPath = homeHtml.match(/<meta property="og:image" content="https:\/\/elenskye\.com\/([^"]+)"/)?.[1];
if (!defaultOgPath?.startsWith('_astro/og-default.')) {
  errors.push(`index.html: og:image should be the synced default share image, found ${defaultOgPath}`);
} else {
  await checkPng(defaultOgPath, 1200, 630, 300_000);
}

// Every Wander page shares its own card, generated from its title at build
// time (src/pages/og/), never the default image, a cover or another page's card.
for (const [label, html] of pagesMatching('share card', wanderPage, wanderPages.length)) {
  const locale = label.startsWith('en/') ? 'en' : 'zh';
  const slug = label.split('/').at(-2);
  const cardPath = html.match(/<meta property="og:image" content="https:\/\/elenskye\.com\/([^"]+)"/)?.[1];
  if (cardPath?.replace(/-[0-9a-f]{8}\.png$/, '') !== `og/${locale}/${slug}`) {
    errors.push(`${label}: og:image should be the page's generated card, found ${cardPath}`);
    continue;
  }
  await checkPng(cardPath, 1200, 630, 300_000);
  if (!html.includes('<meta property="og:image:width" content="1200"') || !html.includes('<meta property="og:image:height" content="630"')) {
    errors.push(`${label}: og:image should declare its size`);
  }
}

// Artwork ships watermarked while the library keeps the clean original
// (scripts/watermark.mjs). A single image may ship unmarked, the build log says
// why; none marked although some qualify means the step did not run. Every other
// library image (covers, body images, third-party photos) must reach dist/ untouched.
const artworkFiles = await listArtworkFiles(root);
let markedArtwork = 0;
for (const rel of artworkFiles) {
  const [original, shipped] = await Promise.all([readFile(join(root, 'public', rel)), readFile(join(dist, rel))]);
  if (!original.equals(shipped)) markedArtwork += 1;
  else console.warn(`Build QA note: ${rel} shipped without a watermark`);
  if (shipped.length > 1.5 * 1024 * 1024) errors.push(`${rel}: over 1.5 MB after the watermark`);
}
if (markedArtwork === 0) {
  // 太小、动图、格式不支持的本来就不加，由水印模块自己说了算。
  const template = JSON.parse(await readFile(join(root, 'src/vendor/vermilion/watermark/template.json'), 'utf8'));
  for (const rel of artworkFiles) {
    // 出错和「本来就不加」不是一回事：全部出错时原图就裸着上线了。
    const result = await watermarkImage(template, join(root, 'public', rel)).catch((error) => ({ error }));
    if (result.data || result.error) {
      errors.push(`no artwork was watermarked: ${result.error?.message ?? 'did scripts/watermark.mjs run?'}`);
      break;
    }
  }
}
for (const file of await listFiles(join(root, 'public/assets/images'), { optional: true })) {
  const rel = posixRelative(join(root, 'public'), file);
  if (artworkFiles.includes(rel) || basename(rel).startsWith('.')) continue;
  const [original, shipped] = await Promise.all([readFile(file), readFile(join(dist, rel))]);
  if (!original.equals(shipped)) errors.push(`${rel}: not artwork, but it differs from the library file`);
}

// 线上区分大小写，本机文件系统不一定，所以按文件清单比对。
const distPaths = new Set(distFiles.map((file) => `/${posixRelative(dist, file)}`));

for (const [label, html] of pages) {
  const requiredMeta = [
    /<meta name="description" content="[^"]+"/,
    /<link rel="canonical" href="https:\/\/elenskye\.com\/[^"]*"/,
    /<meta property="og:title" content="[^"]+"/,
    /<meta property="og:description" content="[^"]+"/,
    /<meta property="og:image" content="https:\/\/elenskye\.com\/[^"]+"/,
    /<meta property="og:image:alt" content="[^"]+"/,
    /<meta name="twitter:card" content="summary_large_image"/,
    /<meta name="twitter:image:alt" content="[^"]+"/,
  ];
  for (const pattern of requiredMeta) {
    if (!pattern.test(html)) errors.push(`${label}: missing metadata ${pattern}`);
  }
  if ((html.match(/<h1(?:\s|>)/g) ?? []).length !== 1) errors.push(`${label}: expected exactly one h1`);

  for (const { name, attributes } of tags(html)) {
    if (name === 'img' && !('alt' in attributes)) errors.push(`${label}: image without alt attribute`);
    for (const reference of [attributes.href, attributes.src]) {
      const path = reference && sitePath(reference, pagePath(label));
      if (path === '/404/' && label === '404.html') continue; // 它声明的规范网址没有对应目录。
      if (path && !distPaths.has(path) && !distPaths.has(path.replace(/\/?$/, '/index.html'))) {
        errors.push(`${label}: missing local target ${path}`);
      }
    }
  }
}

for (const [label, html] of pagesMatching('404', /^404\.html$/, 1)) {
  if (!/<meta name="robots" content="noindex, nofollow"/.test(html)) errors.push(`${label}: missing noindex`);
  // The 404 illustration and the article end mark are synced from
  // visual-atelier (src/vendor/vermilion/) and inlined as SVG.
  if (!html.includes('<div class="va-draw-v2 va-not-found is-playing"')) {
    errors.push(`${label}: missing the approved 404 illustration`);
  }
}

// Every article with a body ends with exactly one end mark; English stubs
// that only link to the Chinese original have none.
for (const [label, html] of pagesMatching('end mark', wanderPage, wanderPages.length)) {
  const marks = (html.match(/<div class="va-end-mark"/g) ?? []).length;
  const expected = html.includes('class="wander-article-body prose"') ? 1 : 0;
  if (marks !== expected) errors.push(`${label}: expected ${expected} article end mark(s), found ${marks}`);
}

for (const [label, html] of pagesMatching('empty state', /^(en\/)?(search\/)?index\.html$/, 4)) {
  if (!/<svg class="va-graphic (?:va-on-surface )?status-illustration status-illustration--empty"/.test(html)) {
    errors.push(`${label}: missing the approved empty-state illustration`);
  }
}

// The Phase 16 performance fixes are intentional release invariants: fonts are
// non-blocking and swap to the selected families, and the one-column wall leaves
// the masonry row sizing behind. (Card images are checked in qa-wander.mjs.)
if (
  !/<link rel="stylesheet" href="\/_astro\/fonts\.[^"]+\.css" media="print" onload="this\.media='all'">/.test(
    homeHtml
  )
) {
  errors.push('index.html: font stylesheet must load without blocking first paint');
}

const cssFiles = distFiles.filter((file) => file.endsWith('.css'));
const css = (await Promise.all(cssFiles.map((file) => readFile(file, 'utf8')))).join('\n');
const fontCssFiles = cssFiles.filter((file) => /[/\\]fonts\.[^.]+\.css$/.test(file));
if (fontCssFiles.length !== 1) {
  errors.push(`dist/_astro: expected one sliced font stylesheet, found ${fontCssFiles.length}`);
} else {
  const fontCss = await readFile(fontCssFiles[0], 'utf8');
  if (!fontCss.includes('font-display:swap') || fontCss.includes('font-display:optional')) {
    errors.push('dist/_astro: self-hosted fonts must use font-display: swap');
  }
  if (!fontCss.includes('font-family:Work Sans') || fontCss.includes('font-family:Inter')) {
    errors.push('dist/_astro: English sans must contain Work Sans and no longer ship Inter');
  }
}
const sans = { 'font-family': 'var(--font-sans)' };
if (!hasRule(css, '.site-header', sans) || !hasRule(css, '.site-footer', sans)) {
  errors.push('dist/_astro: missing explicit page-chrome font scopes');
}
if (
  !/:root\{[^}]*--font-sans:"Work Sans",\s*"Noto Sans SC"/.test(css) ||
  !/:root\{[^}]*--font-serif:"Source Serif 4",\s*"Noto Serif SC"/.test(css) ||
  /html\[lang=en\]\{[^}]*--font-(?:sans|serif)/.test(css)
) {
  errors.push('dist/_astro: Latin font companions must apply from :root in both locales');
}
if (!hasRule(css, '.footer-social', { display: 'flex', gap: '0' })) {
  errors.push('dist/_astro: footer social entries must keep their compact layout');
}
if (!hasRule(css, '.wander-wall', { 'grid-auto-rows': 'auto' })) {
  errors.push('dist/_astro: one-column Wander wall must reset masonry row sizing');
}

// `mask` is a shorthand: it resets mask-composite to `add`. The CSS minifier
// merges duplicated `mask` / `-webkit-mask` declarations and hoists the separate
// composite above the merged shorthand, which silently turns every `exclude`
// into `add` in the production build only (the dev server serves CSS verbatim,
// so the bug is invisible locally). It cost one deploy cycle on the
// /love-shuyu/ photo strip: the 1px ring became a full-bleed wash over 42
// photos. Always write mask-image / mask-clip / mask-composite longhands.
const hiddenHtml = await readFile(join(dist, 'love-shuyu/index.html'), 'utf8');
const inlineStyles = [...hiddenHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|\sstyle=(?:"([^"]*)"|'([^']*)')/g)]
  .map((match) => match[1] ?? match[2] ?? match[3])
  .join('\n');
if (/(?:^|[;{\s])(?:-webkit-)?mask\s*:/.test(`${css}\n${inlineStyles}`)) {
  errors.push(
    'dist: use mask-image / mask-clip / mask-composite longhands — the `mask` shorthand resets mask-composite and the minifier reorders it',
  );
}

// --- /love-shuyu/ -----------------------------------------------------------
// 报错只写位置，不带页面文字。
const robots = hiddenHtml.match(/<meta\b[^>]*\bname="robots"[^>]*>/)?.[0] ?? '';
for (const flag of ['noindex', 'nofollow']) {
  if (!robots.includes(flag)) errors.push(`love-shuyu/index.html: robots must say ${flag}`);
}

// 描边靠两层相减，四边渐隐靠两层相交，少了合成方式就是满屏色雾。只看这页真的加载了的样式。
const hiddenSheets = [...hiddenHtml.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(
  ([tag]) => /\bhref="\/([^"?]+)/.exec(tag)?.[1] ?? ''
);
const hiddenCss = [
  inlineStyles,
  ...(await Promise.all(hiddenSheets.map((path) => readFile(join(dist, path), 'utf8')))),
].join('\n');
for (const [selector, standard, prefixed] of [
  ['#memory-stream', /^intersect\b/, /^source-in\b/],
  ['#memory-stream::before', /^exclude\b/, /^xor\b/],
]) {
  if (!hasRule(hiddenCss, selector, { 'mask-composite': standard, '-webkit-mask-composite': prefixed })) {
    errors.push(`love-shuyu/index.html: ${selector} lost its mask-composite`);
  }
}

// 没有任何入口或索引提到这一页。Pagefind 的片段是 gzip。
for (const file of distFiles) {
  const label = posixRelative(dist, file);
  let text;
  if (pages.has(label)) text = pages.get(label);
  else if (/\.(xml|txt)$/.test(label) && !label.startsWith('love-shuyu/')) text = await readFile(file, 'utf8');
  else if (label.endsWith('.pf_fragment')) text = gunzipSync(await readFile(file)).toString();
  if (text?.includes('love-shuyu')) errors.push(`${label}: must not mention the hidden page`);
}

// 未处理的原始素材不发布。空目录也不行，所以查目录名，不查文件。
for (const path of await readdir(dist, { recursive: true })) {
  if (basename(path) === '_incoming') errors.push(`${path}: raw material must stay out of the build`);
}

const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8');
const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => absoluteSitePath(match[1]));
const contentPaths = [...pages.keys()].filter((label) => label !== '404.html').map(pagePath);
for (const difference of pathDifferences(contentPaths, sitemapPaths)) errors.push(`sitemap.xml: ${difference}`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Build QA passed: ${pages.size} HTML pages, ${sitemapPaths.length} sitemap URLs, local targets resolved`);
}

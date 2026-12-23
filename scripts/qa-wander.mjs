import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import taxonomy from '../src/data/wander-taxonomy.json' with { type: 'json' };
import { toPublicAssetUrl } from '../src/lib/assets.js';
import { WANDER_WALL_LIMIT, isWanderCardVisible } from '../src/lib/wander-filter.js';
import { resolveGalleryImages } from '../src/lib/gallery.js';
import { normalizeTaxonomyValue, normalizeTaxonomyValues } from '../src/lib/wander-taxonomy.js';
import { bodyImages } from './lib/content-images.mjs';
import { hasRule } from './lib/css.mjs';
import { listFiles } from './lib/files.mjs';
import { elements, hasClass, tags } from './lib/html.mjs';
import { readWanderWorks } from './lib/wander-works.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const astroCache = join(root, '.astro');

const state = (overrides = {}) => ({
  topic: null,
  categories: new Set(),
  expanded: false,
  ...overrides,
});

const fixtures = Array.from({ length: 55 }, (_, index) => ({
  topics: index === 54 ? ['older-match'] : [index % 2 === 0 ? 'even' : 'odd'],
  category: index % 3 === 0 ? 'notes' : 'project',
  overflow: index >= WANDER_WALL_LIMIT,
}));

assert.equal(
  fixtures.filter((card) => isWanderCardVisible(card, state())).length,
  WANDER_WALL_LIMIT,
  'the unfiltered wall must stop at 50 cards'
);
assert.equal(
  fixtures.filter((card) => isWanderCardVisible(card, state({ expanded: true }))).length,
  fixtures.length,
  'expand-all must reveal every card'
);
assert.equal(
  fixtures.filter((card) => isWanderCardVisible(card, state({ topic: 'older-match' }))).length,
  1,
  'active filters must search beyond the initial 50 cards'
);
assert.equal(
  fixtures.filter((card) =>
    isWanderCardVisible(card, state({ topic: 'even', categories: new Set(['notes']) }))
  ).length,
  9,
  'Topic and Category filters must combine with AND logic'
);
assert.equal(
  fixtures.filter((card) =>
    isWanderCardVisible(card, state({ topic: 'older-match', categories: new Set(['notes']) }))
  ).length,
  1,
  'a matching Topic and Category combination must remain visible'
);
assert.equal(
  fixtures.filter((card) =>
    isWanderCardVisible(card, state({ topic: 'older-match', categories: new Set(['gallery']) }))
  ).length,
  0,
  'a non-matching combination must produce an empty result'
);

const builtFiles = await listFiles(dist);
const generatedFiles = [...builtFiles, ...(await listFiles(astroCache))];
const conflictCopies = generatedFiles.filter((file) => / \d+\.[^.]+$/.test(basename(file)));
assert.deepEqual(conflictCopies, [], 'generated output must not contain local conflict-copy filenames');

const cssFiles = builtFiles.filter((file) => file.endsWith('.css'));
const builtCss = (await Promise.all(cssFiles.map((file) => readFile(file, 'utf8')))).join('\n');
for (const [selector, expected, message] of [
  ['.wander-card[hidden]', { display: 'none!important' }, 'hidden Wander cards must stay out of layout'],
  [
    '.gallery-lightbox-inner',
    { 'grid-template-columns': 'minmax(0,1fr)', width: '100%', height: '100%', overflow: 'hidden' },
    'expanded image must use one viewport-sized column',
  ],
  [
    '.gallery-lightbox-media img',
    { width: '100%', height: '100%', 'min-width': '0', 'min-height': '0', 'object-fit': 'contain', 'object-position': /^center/ },
    'expanded images must fill the bounded viewport canvas and contain their full aspect ratio',
  ],
  ['.gallery-frame', { height: 'clamp(360px,65svh,720px)' }, 'gallery frame height must remain stable when image orientation changes'],
  ['.gallery-zoom', { border: '0', background: 'var(--color-page)' }, 'inline gallery frame must blend into the page without a border'],
  ['.gallery-lightbox', { background: 'var(--color-page)' }, 'expanded gallery background must use the page colour'],
  [
    '.gallery-lightbox-media',
    { border: '0', background: 'var(--color-page)' },
    'expanded gallery media region must be borderless and page-coloured',
  ],
  ['.gallery-motion-frame', { position: 'fixed', 'pointer-events': 'none' }, 'gallery must include a non-layout-shifting motion layer'],
  ['.about-desc', { 'font-family': 'var(--font-serif)' }, 'About timeline descriptions must use the long-form serif stack'],
  [
    '.gallery-preview--prev img',
    { 'mask-image': /^linear-gradient.*#000 42%/ },
    'previous-image control must fade toward the outer edge',
  ],
  [
    '.topic-chip',
    { 'margin-inline': '-6px', padding: '0 6px', 'min-width': undefined },
    'Topic chips must keep equal visual gaps without hidden minimum widths',
  ],
  ['.topic-arrow::before', { width: '30px', height: '30px' }, 'Topic arrows must retain their original 30px visual circle'],
]) {
  assert.ok(hasRule(builtCss, selector, expected), message);
}

/** 页面实际会执行的脚本：内联的，加上外链的和它们静态引入的分块。 */
async function pageScripts(html) {
  const loaded = new Map();
  const load = async (path) => {
    if (loaded.has(path)) return;
    const code = await readFile(join(dist, path), 'utf8');
    loaded.set(path, code);
    for (const [, chunk] of code.matchAll(/\b(?:from|import)\s*["'`](\.[^"'`]+)["'`]/g)) {
      await load(posix.join(posix.dirname(path), chunk));
    }
  };
  const inline = [];
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\bsrc="(\/[^"]+)"/.exec(attributes)?.[1];
    if (src) await load(src);
    else inline.push(body);
  }
  return [...inline, ...loaded.values()].join('\n');
}

const works = await readWanderWorks(root);
for (const [slug, { zh, en }] of works) {
  for (const { file, data } of [zh, en].filter(Boolean)) {
    assert.ok(!('date' in data), `${file}: Wander metadata must not store a full date`);
    if (data.month) assert.match(String(data.month), /^\d{4}-(0[1-9]|1[0-2])$/, `${file}: month must be YYYY-MM`);
    else console.warn(`Wander QA note: src/content/wander/${file} 没填月份，页面不显示日期`);
  }
  if (zh?.data.month && en?.data.month) assert.equal(zh.data.month, en.data.month, `${slug}: Chinese and English twins must share a month`);
}

// --- Home pages -------------------------------------------------------------
const currentCategories = taxonomy.categories.map((term) => term.slug);
const currentTopics = taxonomy.topics.map((term) => term.slug);

for (const [relativePath, locale] of [['index.html', 'zh'], ['en/index.html', 'en']]) {
  const html = await readFile(join(dist, relativePath), 'utf8');
  const cards = elements(html, 'a').filter((link) => hasClass(link, 'wander-card'));
  assert.equal(cards.length, works.size, `${relativePath}: the wall must show one card per work`);
  // 一篇作品都没有时只有空状态，没有筛选控件和脚本。
  if (works.size === 0) continue;

  assert.deepEqual(
    tags(html).flatMap(({ attributes }) => attributes['data-topic'] ?? []),
    currentTopics,
    `${relativePath}: Topic controls must match the taxonomy`
  );
  assert.deepEqual(
    tags(html).flatMap(({ name, attributes }) => (name === 'input' && attributes.type === 'checkbox' ? attributes.value : [])),
    currentCategories,
    `${relativePath}: Category checkboxes must match the taxonomy`
  );
  assert.match(html, /aria-controls="wander-category-panel-(zh|en)"/, `${relativePath}: missing dropdown relationship`);
  // 用脚本和页面约定的钩子认筛选逻辑；grid-row-end 是单栏时要撤掉的瀑布流跨行。
  const scripts = await pageScripts(html);
  for (const hook of ['data-topic-track', 'data-filter-empty', 'grid-row-end']) {
    assert.ok(scripts.includes(hook), `${relativePath}: Wander filter logic is not loaded (${hook})`);
  }

  for (const [slug, work] of works) {
    const { data, body } = work[locale] ?? work.zh ?? work.en;
    const href = locale === 'zh' && work.zh ? `/wander/${slug}/` : `/en/wander/${slug}/`;
    const card = cards.find((item) => item.attributes.href === href);
    assert.ok(card, `${relativePath}: ${slug} has no card`);
    // 分类、话题都可以不填，也可以是词表里已经删掉的。
    assert.deepEqual(
      [card.attributes['data-category'], card.attributes['data-topics']],
      [
        normalizeTaxonomyValue(data.category, currentCategories),
        normalizeTaxonomyValues(data.topics ?? [], currentTopics).join(','),
      ],
      `${relativePath}: ${slug} carries the wrong filter data`
    );
    const cover =
      data.thumbnailRef || data.gallery?.find((row) => row.imageRef)?.imageRef || (await bodyImages(body)).sources[0];
    assert.equal(
      tags(card.html).find(({ name }) => name === 'img')?.attributes.src,
      toPublicAssetUrl(cover),
      `${relativePath}: ${slug} shows the wrong cover`
    );
  }
  // 只有第一张封面抢先加载，其余等滚动到再说。
  cards
    .flatMap((card) => tags(card.html).filter(({ name }) => name === 'img'))
    .forEach(({ attributes }, index) => {
      assert.deepEqual(
        [attributes.loading, attributes.fetchpriority === 'high'],
        [index === 0 ? 'eager' : 'lazy', index === 0],
        `${relativePath}: the first Wander image, and only it, must be eager and high priority`
      );
    });
}

// --- Gallery ---------------------------------------------------------------
// getGalleryImages has to survive half-filled rows, because a thrown error here freezes the whole content collection.
assert.deepEqual(resolveGalleryImages([], 'fallback'), [], 'empty gallery must yield no images');

assert.deepEqual(
  resolveGalleryImages([{ imageRef: 'public/assets/images/a.jpg', alt: 'A' }], 'fallback'),
  [{ src: '/assets/images/a.jpg', alt: 'A', caption: undefined }],
  'single image: imageRef must resolve to a public URL'
);

assert.deepEqual(
  resolveGalleryImages(
    [
      { imageRef: 'public/assets/images/a.jpg', alt: 'A' },
      { imageRef: 'public/assets/images/b.jpg', alt: '', caption: 'B caption' },
    ],
    'fallback'
  ),
  [
    { src: '/assets/images/a.jpg', alt: 'A', caption: undefined },
    { src: '/assets/images/b.jpg', alt: 'fallback', caption: 'B caption' },
  ],
  'multi image: in order, blank alt falls back to the title'
);

assert.deepEqual(
  resolveGalleryImages([{ alt: 'orphan' }, { imageRef: '' }], 'fallback'),
  [],
  'rows with no usable image path must be dropped, not rendered broken'
);

// --- Detail pages -----------------------------------------------------------
const monthLabels = {
  zh: (year, month) => `${year}年${month}月`,
  en: (year, month) =>
    new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      Date.UTC(year, month - 1)
    ),
};
const languageSwitch = (path) => `<a class="icon-toggle" href="${path}"`;
let galleryPageCount = 0;

for (const [slug, work] of works) {
  const paths = { zh: `/wander/${slug}/`, en: `/en/wander/${slug}/` };

  for (const locale of work.zh ? ['zh', 'en'] : ['en']) {
    const label = `${slug} ${locale}`;
    const html = await readFile(join(dist, paths[locale], 'index.html'), 'utf8');
    const entry = (work[locale] ?? work.zh).data;

    // 依次是分类、话题、语言，填了月份的最后多一个日期。
    const meta = elements(html, 'div').find((block) => hasClass(block, 'wander-article-meta'));
    const labels = elements(meta.html, 'span').map((span) => span.html.replace(/<[^>]*>/g, ''));
    const terms = [
      normalizeTaxonomyValue(entry.category, currentCategories),
      ...normalizeTaxonomyValues(entry.topics ?? [], currentTopics),
    ].filter(Boolean);
    assert.equal(labels.length, terms.length + (entry.month ? 2 : 1), `${label}: labels must match the content`);
    if (entry.month) {
      const month = monthLabels[locale](...entry.month.split('-').map(Number));
      assert.equal(labels.at(-1), month, `${label}: missing year-month date label`);
    }
    assert.doesNotMatch(
      html,
      /property="article:published_time"/,
      `${label}: month-only works must not invent a full publication date`
    );

    // 只看译本声明；RSS 也用 rel="alternate"，和有没有译本无关。
    const alternates = tags(html).flatMap(({ name, attributes: { rel, hreflang, href } }) =>
      name === 'link' && rel === 'alternate' && hreflang ? `${hreflang} ${href}` : []
    );
    const translated = [['zh-CN', paths.zh], ['en', paths.en], ['x-default', paths.zh]];
    assert.deepEqual(
      alternates.sort(),
      work.zh ? translated.map(([language, path]) => `${language} https://elenskye.com${path}`).sort() : [],
      `${label}: hreflang alternates must match the translations that exist`
    );
    const counterpart = locale === 'zh' ? paths.en : work.zh ? paths.zh : '/';
    assert.ok(html.includes(languageSwitch(counterpart)), `${label}: language switch must lead to ${counterpart}`);

    const isStub = !work[locale];
    const original = elements(html, 'div').find((block) => hasClass(block, 'wander-article-original'));
    assert.equal(Boolean(original), isStub, `${label}: only untranslated works are stubs`);
    assert.equal(html.includes('class="wander-article-body prose"'), !isStub, `${label}: full text must match the content files`);
    // 只在说明框里找：页头的语言切换也指向中文原文。
    if (isStub) {
      const links = elements(original.html, 'a').map((link) => link.attributes.href);
      assert.ok(links.includes(paths.zh), `${label}: English stub does not link to Chinese original`);
    }

    // Every gallery image referenced by real content must be on the page and in
    // the build, in both locales — a broken path here would ship as a silently
    // missing photo.
    const expectedImages = resolveGalleryImages(entry.gallery, slug).map((image) => image.src);
    const gallery = elements(html, 'section').find((section) => 'data-gallery' in section.attributes);
    assert.equal(Boolean(gallery), expectedImages.length > 0, `${label}: gallery must match the content`);
    if (!gallery) continue;
    galleryPageCount += 1;

    // Only the slide images; the lightbox's own <img> starts empty by design.
    const slides = elements(gallery.html, 'figure')
      .filter((figure) => 'data-gallery-slide' in figure.attributes)
      .map((figure) => tags(figure.html).find(({ name }) => name === 'img')?.attributes ?? {});
    assert.deepEqual(slides.map(({ src }) => src), expectedImages, `${label}: gallery images differ from the content`);
    for (const { src, alt } of slides) {
      assert.ok(alt?.trim(), `${label}: gallery image has no alt text`);
      // Throws ENOENT if the build never emitted the file.
      await readFile(join(dist, src));
    }

    const valuesOf = (attribute) => tags(gallery.html).flatMap(({ attributes }) => attributes[attribute] ?? []);
    assert.deepEqual(valuesOf('data-gallery-animation'), ['slide'], `${label}: gallery is missing slide animation semantics`);
    assert.deepEqual(valuesOf('data-gallery-lightbox-mode'), ['single'], `${label}: expanded view must show one image only`);
    for (const part of ['data-gallery-lightbox', 'data-gallery-lightbox-image', 'data-gallery-close']) {
      assert.equal(valuesOf(part).length, 1, `${label}: expanded view is missing ${part}`);
    }
    assert.equal(valuesOf('data-gallery-zoom').length, slides.length, `${label}: every gallery image needs its zoom button`);
    // 单图没有上一张、下一张；多图也只有页面态这一对，放大态不能切换。
    const sides = slides.length > 1 ? ['-1', '1'] : [];
    assert.deepEqual(valuesOf('data-gallery-step'), sides, `${label}: switching controls must match the number of images`);
    assert.deepEqual(valuesOf('data-gallery-preview-offset'), sides, `${label}: side previews must match the number of images`);
    const scripts = await pageScripts(html);
    for (const hook of ['data-gallery-slide', 'gallery-motion-frame']) {
      assert.ok(scripts.includes(hook), `${label}: gallery script is not loaded (${hook})`);
    }
  }
}

for (const metadataFile of ['rss.xml', 'en/rss.xml', 'sitemap.xml']) {
  const xml = await readFile(join(dist, metadataFile), 'utf8');
  assert.doesNotMatch(
    xml,
    /<(?:pubDate|lastmod)>/,
    `${metadataFile}: month-only works must not emit day-precision metadata`
  );
}

console.log(
  `Wander QA passed: filter logic, 50-card limit, ` +
    `${[...works.values()].filter((work) => work.en).length} full English works, ` +
    `${[...works.values()].filter((work) => !work.en).length} English stubs, ` +
    `${galleryPageCount} gallery pages, and clean build output`
);

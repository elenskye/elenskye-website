import type { CollectionEntry } from 'astro:content';
import { wanderCategories, wanderTopics, type Locale, type WanderCategorySlug } from '../data/site';
import { toPublicAssetUrl } from './assets.js';
import { resolveGalleryImages } from './gallery.js';
import { getTaxonomyLabel, normalizeTaxonomyValue, normalizeTaxonomyValues } from './wander-taxonomy.js';
import { stripContentIcons } from './content-icons.mjs';

type WanderEntry = CollectionEntry<'wander'>;

export interface WanderCard {
  slug: string;
  title: string;
  summary: string;
  category: WanderCategorySlug;
  categoryLabel?: string;
  topics: string[];
  topicLabels: string[];
  languageLabel: string;
  dateLabel?: string;
  href: string;
  thumbnail?: string;
}

const currentCategorySlugs = wanderCategories.map((category) => category.slug);
const currentTopicSlugs = wanderTopics.map((topic) => topic.slug);

/** 一篇作品现行的分类和话题：退役的 slug 去掉，话题去重。 */
export function getWanderTerms(entry: WanderEntry, locale: Locale) {
  const category = normalizeTaxonomyValue(entry.data.category, currentCategorySlugs);
  const topics = normalizeTaxonomyValues(entry.data.topics, currentTopicSlugs);
  return {
    category,
    categoryLabel: getTaxonomyLabel(wanderCategories, category, locale),
    topics,
    topicLabels: topics.flatMap((topic) => getTaxonomyLabel(wanderTopics, topic, locale) ?? []),
  };
}

// 中文作品出现在英文页时用译名和译文摘要。编辑器清空字段会留下空字符串，
// 所以这里用 || 而不是 ??。
const isShownInTranslation = (entry: WanderEntry, locale: Locale) => locale === 'en' && entry.data.language === 'zh';

export function getWanderTitle(entry: WanderEntry, locale: Locale) {
  return (isShownInTranslation(entry, locale) && entry.data.englishTitle) || entry.data.title;
}

/** 手写的摘要，可能带 `:name:` 图标写法；放进纯文本的地方要先过 `stripContentIcons`。 */
export function getWanderSummary(entry: WanderEntry, locale: Locale) {
  return (isShownInTranslation(entry, locale) && entry.data.englishSummary) || entry.data.summary || '';
}

export const languageLabels = {
  zh: {
    zh: '中文',
    en: '英文',
  },
  en: {
    zh: 'Chinese',
    en: 'English',
  },
} as const;

// Plain-text excerpt from the start of a markdown body: strips markdown /
// markdoc syntax so cards can show the opening words of the piece itself.
export function makeExcerpt(body: string | undefined, language: 'zh' | 'en', maxChars = 66) {
  if (!body) return '';
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\{%[\s\S]*?%\}/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    // Drop whole blockquote lines so cards start at the piece's own voice.
    .replace(/^\s{0,3}>.*$/gm, ' ')
    .replace(/^\s{0,3}([-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s{0,3}-{3,}\s*$/gm, ' ')
    .replace(/\*\*|__|~~|\*|`/g, '')
    // `:name:` content-icon shortcodes have no plain-text form.
    .replace(/:[a-z][a-z0-9-]*:/g, (code) => stripContentIcons(code) || ' ')
    .replace(/\\\s*$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return chars.slice(0, maxChars).join('').trimEnd() + (language === 'zh' ? '……' : '…');
}

// 正文第一张图，作者没指定封面时拿来当卡片封面。从渲染结果里取而不解析
// Markdown 原文：代码里写的图片语法不算，sharedImage 标签认到什么程度也以
// remark-markdoc-table.mjs 为准。
function getFirstImage(entry: WanderEntry): string | undefined {
  const html = entry.rendered?.html.replace(/<!--[\s\S]*?-->/g, '') ?? '';
  return /<img\b[^>]*?\ssrc="([^"]+)"/.exec(html)?.[1].replaceAll('&#x26;', '&');
}

export interface GalleryImage {
  src: string;
  alt: string;
  caption?: string;
}

/**
 * Resolve a work's gallery into renderable images.
 * The tolerance rules live in `gallery.js`, which the QA scripts import too.
 */
export function getGalleryImages(entry: WanderEntry, fallbackAlt: string): GalleryImage[] {
  return resolveGalleryImages(entry.data.gallery, fallbackAlt);
}

export function formatWanderMonth(month: string | undefined, locale: Locale) {
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return undefined;
  const [year, monthNumber] = month.split('-').map(Number);
  if (locale === 'zh') return `${year}年${monthNumber}月`;
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

export function compareWanderMonths(a: string | undefined, b: string | undefined) {
  return (b ?? '').localeCompare(a ?? '');
}

// Derive a clean slug from the source filename, dropping the `.zh`/`.en`
// language suffix. A `.zh` file and a `.en` file with the same base name are
// two language versions of ONE work: they share a slug, count once, and each
// language page shows its own version.
export function getWanderSlug(entry: WanderEntry) {
  const base = entry.filePath?.split('/').pop() ?? entry.id;
  return base.replace(/\.md$/, '').replace(/\.(zh|en)$/, '');
}

// Chinese pieces live at the root; English versions and English stubs for
// Chinese-only pieces live under /en.
export function getWanderDetailPath(entry: WanderEntry) {
  const prefix = entry.data.language === 'en' ? '/en/wander/' : '/wander/';
  return `${prefix}${getWanderSlug(entry)}/`;
}

export interface WanderWork {
  slug: string;
  zh?: WanderEntry;
  en?: WanderEntry;
}

export function groupWanderWorks(entries: WanderEntry[]): WanderWork[] {
  const works = new Map<string, WanderWork>();
  for (const entry of entries) {
    const slug = getWanderSlug(entry);
    const work = works.get(slug) ?? { slug };
    work[entry.data.language] = entry;
    works.set(slug, work);
  }
  return [...works.values()];
}

// The wall shows one card per work. Each language page prefers its own
// version; a Chinese-only work appears on the English wall with its
// translated title/summary, linking to the English stub page (never straight
// to the Chinese piece).
export function toWanderCards(entries: WanderEntry[], locale: Locale): WanderCard[] {
  return groupWanderWorks(entries)
    .map((work) => {
      const preferred = locale === 'zh' ? (work.zh ?? work.en) : (work.en ?? work.zh);
      return preferred ? { work, entry: preferred } : undefined;
    })
    .filter((item): item is { work: WanderWork; entry: WanderEntry } => Boolean(item))
    .sort((a, b) => {
      return compareWanderMonths(a.entry.data.month, b.entry.data.month);
    })
    .map(({ work, entry }) => {
      const isStub = isShownInTranslation(entry, locale);
      // Every card auto-excerpts the opening of its own body, in its own
      // language; a hand-written `summary` is only a fallback for pieces
      // without body content. The one case with no body to excerpt is a
      // Chinese-only work shown on the English wall (a stub card) — that
      // uses the translated `englishSummary` written on the Chinese entry.
      const summary =
        (!isStub && makeExcerpt(entry.body, entry.data.language)) || stripContentIcons(getWanderSummary(entry, locale));

      return {
        slug: work.slug,
        title: getWanderTitle(entry, locale),
        summary,
        ...getWanderTerms(entry, locale),
        languageLabel: languageLabels[locale][entry.data.language],
        dateLabel: formatWanderMonth(entry.data.month, locale),
        href: isStub ? `/en/wander/${work.slug}/` : getWanderDetailPath(entry),
        // Explicit thumbnail wins, then a gallery's opening image (a gallery
        // work usually has no image in its body at all), then the first image
        // found in the piece's own body.
        thumbnail: toPublicAssetUrl(
          entry.data.thumbnailRef || entry.data.gallery.find((item) => item.imageRef)?.imageRef || getFirstImage(entry)
        ),
      };
    });
}

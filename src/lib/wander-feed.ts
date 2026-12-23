import type { CollectionEntry } from 'astro:content';
import type { RSSFeedItem } from '@astrojs/rss';
import type { Locale } from '../data/site';
import { stripContentIcons } from './content-icons.mjs';
import { getWanderSummary, getWanderTerms, getWanderTitle, makeExcerpt, type WanderWork } from './wander';

function toFeedItem(entry: CollectionEntry<'wander'>, locale: Locale, link: string): RSSFeedItem {
  const { categoryLabel, topicLabels } = getWanderTerms(entry, locale);
  // 英文源里的中文作品没有英文正文可摘，只用译文摘要。
  const excerpt = entry.data.language === locale ? makeExcerpt(entry.body, locale, 180) : '';
  return {
    title: getWanderTitle(entry, locale),
    description: excerpt || stripContentIcons(getWanderSummary(entry, locale)),
    link,
    categories: [...(categoryLabel ? [categoryLabel] : []), ...topicLabels],
  };
}

export function toChineseFeedItem(work: WanderWork): RSSFeedItem | undefined {
  return work.zh && toFeedItem(work.zh, 'zh', `/wander/${work.slug}/`);
}

export function toEnglishFeedItem(work: WanderWork): RSSFeedItem | undefined {
  const entry = work.en ?? work.zh;
  return entry && toFeedItem(entry, 'en', `/en/wander/${work.slug}/`);
}

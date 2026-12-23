import { getCollection } from 'astro:content';
import type { Locale } from '../data/site';
import { stripContentIcons } from './content-icons.mjs';
import { groupWanderWorks, makeExcerpt, toWanderCards } from './wander';

export interface SearchDocument {
  url: string;
  title: string;
  excerpt: string;
  text: string;
}

export async function getSearchDocuments(locale: Locale): Promise<SearchDocument[]> {
  // 只收本语言真有详情页的作品：只有英文的作品没有中文页，Pagefind 的中文索引里也没有它。
  const entries = await getCollection('wander', (entry) => locale === 'en' || entry.data.language === 'zh');
  const works = new Map(groupWanderWorks(entries).map((work) => [work.slug, work]));

  return toWanderCards(entries, locale).map((card) => {
    // 英文页上的中文作品没有本语言正文，只有译文摘要（已经在 card.summary 里）。
    const entry = works.get(card.slug)?.[locale];
    const body = entry?.body;
    const writtenSummary = body && stripContentIcons(entry.data.summary ?? '');

    return {
      url: card.href,
      title: card.title,
      excerpt: makeExcerpt(body, locale, 180) || card.summary,
      text: [card.title, card.summary, writtenSummary, card.categoryLabel, ...card.topicLabels, makeExcerpt(body, locale, 20_000)]
        .filter(Boolean)
        .join(' '),
    };
  });
}

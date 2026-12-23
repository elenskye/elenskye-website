import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { listFiles } from './files.mjs';

/** 作品 slug → { zh?, en? }，每份是 { file, data, body }。一篇都没有时 Git 里也没有这个目录。 */
export async function readWanderWorks(root) {
  const works = new Map();
  for (const path of await listFiles(join(root, 'src/content/wander'), { optional: true })) {
    const [file, slug, locale] = /^(.*)\.(zh|en)\.md$/.exec(basename(path)) ?? [];
    if (!file) continue;
    const { frontmatter: data, content: body } = parseFrontmatter(await readFile(path, 'utf8'));
    works.set(slug, { ...works.get(slug), [locale]: { file, data, body } });
  }
  return works;
}

/** 一种语言应有的详情页网址。只有中文的作品也有英文占位页，反过来没有。 */
export const wanderPaths = (works, locale) =>
  [...works].flatMap(([slug, work]) => (locale === 'en' ? `/en/wander/${slug}/` : work.zh ? `/wander/${slug}/` : []));

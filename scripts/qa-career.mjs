import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { toPublicAssetUrl } from '../src/lib/assets.js';
import { normalizeCareerSections } from '../src/lib/career-sections.js';
import { hasRule } from './lib/css.mjs';
import { listFiles } from './lib/files.mjs';
import { decodeHtml, tags } from './lib/html.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');

assert.deepEqual(normalizeCareerSections(undefined), [], 'missing sections must be safe');
assert.deepEqual(
  normalizeCareerSections([
    {
      title: ' Work Experience ',
      content: {
        discriminant: 'simple',
        value: [
          { heading: 'Focus', items: 'Delivery and research' },
          { heading: '', items: 'half-filled row' },
        ],
      },
    },
    {
      title: 'Projects',
      content: {
        discriminant: 'detailed',
        value: [
          {
            period: '2026',
            role: 'Lead',
            org: 'Team',
            bullets: [' Built a thing ', '', null],
          },
          {
            period: '',
            role: 'Undated role',
            org: '',
            bullets: [],
          },
          {},
        ],
      },
    },
    { title: '', content: { discriminant: 'simple', value: [] } },
    { title: 'Unknown', content: { discriminant: 'retired', value: [] } },
  ]),
  [
    {
      title: 'Work Experience',
      mode: 'simple',
      items: [{ heading: 'Focus', items: 'Delivery and research' }],
    },
    {
      title: 'Projects',
      mode: 'detailed',
      entries: [
        {
          period: '2026',
          role: 'Lead',
          org: 'Team',
          bullets: ['Built a thing'],
        },
        {
          period: '',
          role: 'Undated role',
          org: '',
          bullets: [],
        },
      ],
    },
  ],
  'both Career modes and half-filled rows must normalize safely'
);

const normalizeWhitespace = (value) => value.replace(/\s+/g, ' ').trim();

const siteCopy = await readFile(join(root, 'src/data/site.ts'), 'utf8');

for (const [relativePath, contentPath] of [
  ['career/index.html', 'src/content/career/zh.md'],
  ['en/career/index.html', 'src/content/career/en.md'],
]) {
  const { frontmatter: data } = parseFrontmatter(await readFile(join(root, contentPath), 'utf8'));
  const expectedSections = normalizeCareerSections(data.sections);
  const html = await readFile(join(dist, relativePath), 'utf8');
  const renderedTitles = [...html.matchAll(/<section class="cv-section" aria-label="([^"]*)">/g)].map((match) =>
    normalizeWhitespace(decodeHtml(match[1]))
  );
  assert.deepEqual(
    renderedTitles,
    expectedSections.map((section) => normalizeWhitespace(section.title)),
    `${relativePath}: rendered Career modules differ from the editable content`
  );

  const simpleCount = [...html.matchAll(/class="cv-skills"/g)].length;
  assert.equal(
    simpleCount,
    expectedSections.filter((section) => section.mode === 'simple').length,
    `${relativePath}: simple Career module count differs from content`
  );
  // 没写时间的条目要带单栏标记，否则左边空出一列。
  const entryClasses = [...html.matchAll(/class="cv-entry( cv-entry--undated)?"/g)].map((match) => Boolean(match[1]));
  assert.deepEqual(
    entryClasses,
    expectedSections.flatMap((section) => (section.entries ?? []).map((entry) => !entry.period)),
    `${relativePath}: detailed Career entries, or their undated layout markers, differ from content`
  );

  const descriptions = [
    html.match(/<meta name="description" content="([^"]*)"/)?.[1],
    html.match(/<meta property="og:description" content="([^"]*)"/)?.[1],
    html.match(/<meta name="twitter:description" content="([^"]*)"/)?.[1],
    html.match(/<p class="page-intro">([\s\S]*?)<\/p>/)?.[1],
  ].map((value) => normalizeWhitespace(decodeHtml(value || '')));
  let summary = normalizeWhitespace(data.summary ?? '');
  if (!summary) {
    console.warn(`Career QA note: ${contentPath} 没写摘要，页面用默认导语`);
    summary = descriptions[0];
    assert.ok(summary && siteCopy.includes(summary), `${relativePath}: without a summary the page must use the default copy`);
  }
  assert.deepEqual(
    descriptions,
    [summary, summary, summary, summary],
    `${relativePath}: Career summary is not shared by the page and metadata`
  );

  const resumes = (data.resumeDownloads ?? [])
    .filter((item) => item.label?.trim() && item.fileRef)
    .map((item) => toPublicAssetUrl(item.fileRef));
  if (resumes.length === 0) console.warn(`Career QA note: ${contentPath} 没放简历，页面没有下载按钮`);
  assert.deepEqual(
    tags(html.match(/<div class="cv-actions">[\s\S]*?<\/div>/)?.[0] ?? '').flatMap(({ attributes }) => ('download' in attributes ? attributes.href : [])),
    resumes,
    `${relativePath}: resume downloads differ from the content of this language`
  );
}

const cssFiles = (await listFiles(join(dist, '_astro'))).filter((file) => file.endsWith('.css'));
const css = (await Promise.all(cssFiles.map((file) => readFile(file, 'utf8')))).join('\n');
assert.ok(
  hasRule(css, '.cv-entry--undated', { 'grid-template-columns': /^minmax\(0,\s*1fr\)$/ }),
  'undated detailed Career entries need a single-column CSS rule'
);

console.log('Career QA passed: editable summary, fully dynamic modules, both content modes, undated layout, and tolerant rows');

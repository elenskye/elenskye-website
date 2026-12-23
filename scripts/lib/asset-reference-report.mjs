import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { bodyImages } from './content-images.mjs';
import { listFiles, posixRelative } from './files.mjs';
import { sitePath } from './html.mjs';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

const registryRoots = [
  { kind: 'image', directory: join(projectRoot, 'src/data/assets/images') },
  { kind: 'document', directory: join(projectRoot, 'src/data/assets/documents') },
];
const contentRoot = join(projectRoot, 'src/content/');
const scanRoots = [join(projectRoot, 'src'), join(projectRoot, 'public')];
const rootFiles = ['astro.config.mjs', 'vercel.json'].map((file) => join(projectRoot, file));
const textExtensions = new Set([
  '.astro',
  '.css',
  '.html',
  '.js',
  '.json',
  '.md',
  '.mdx',
  '.mjs',
  '.svg',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
]);

function physicalAssetFile(record) {
  const stored = record.asset?.value?.file;
  if (!stored) return undefined;
  if (stored.startsWith('public/')) return resolve(projectRoot, stored);
  if (stored.startsWith('/')) return join(projectRoot, 'public', stored.slice(1));
  return undefined;
}

export async function loadAssetRecords() {
  const records = [];
  for (const registry of registryRoots) {
    for (const filepath of await listFiles(registry.directory, { optional: true })) {
      if (extname(filepath) !== '.json') continue;
      const data = JSON.parse(await readFile(filepath, 'utf8'));
      records.push({
        kind: registry.kind,
        slug: data.title || basename(filepath, '.json'),
        filepath,
        physicalFile: physicalAssetFile(data),
      });
    }
  }
  return records;
}

async function searchableFiles() {
  const nested = await Promise.all(scanRoots.map((directory) => listFiles(directory, { optional: true })));
  const files = [...nested.flat(), ...rootFiles.filter(existsSync)].filter((file) =>
    textExtensions.has(extname(file).toLowerCase())
  );
  return Promise.all(
    files.map(async (file) => {
      const text = await readFile(file, 'utf8');
      const isContent = file.startsWith(contentRoot) && extname(file) === '.md';
      return {
        file,
        lines: text.split(/\r?\n/),
        images: isContent
          ? (await bodyImages(parseFrontmatter(text).content)).sources.map((source) => sitePath(source))
          : [],
      };
    })
  );
}

function imageRole(line) {
  return /^\s*thumbnail(?:Ref)?\s*:/.test(line) ? 'Cover' : 'Body';
}

export async function createReferenceReports(records) {
  const files = await searchableFiles();

  return records.map((record) => {
    const publicPath = record.physicalFile && posixRelative(join(projectRoot, 'public'), record.physicalFile);
    // 路径按整行文字找，宁可多报；sharedImage 标签里没有路径，看它渲染成哪张图。
    const url = publicPath && !publicPath.startsWith('..') ? `/${publicPath}` : undefined;
    const citations = new Map();

    for (const { file, lines, images } of url ? files : []) {
      if (file === record.filepath) continue;
      const path = posixRelative(projectRoot, file);
      const roles = lines.filter((line) => line.includes(url)).map(imageRole);
      if (images.includes(url)) roles.push('Body');
      for (const found of roles) {
        const role = record.kind === 'image' ? found : undefined;
        citations.set(`${path}:${role ?? ''}`, { path, role });
      }
    }

    return {
      kind: record.kind,
      slug: record.slug,
      log: posixRelative(projectRoot, record.filepath),
      act: record.physicalFile ? posixRelative(projectRoot, record.physicalFile) : '(missing)',
      citations: [...citations.values()].sort((a, b) => {
        const byPath = a.path.localeCompare(b.path, 'en');
        if (byPath !== 0) return byPath;
        return (a.role ?? '').localeCompare(b.role ?? '', 'en');
      }),
    };
  });
}

export function formatReferenceReport(report) {
  const lines = [
    `[${report.kind}] ${report.slug}`,
    `Log: ${report.log}`,
    `Act: ${report.act}`,
    'Citation:',
  ];
  if (report.citations.length === 0) {
    lines.push('- None');
  } else {
    for (const citation of report.citations) {
      lines.push(`- ${citation.path}${citation.role ? ` -- ${citation.role}` : ''}`);
    }
  }
  return lines.join('\n');
}

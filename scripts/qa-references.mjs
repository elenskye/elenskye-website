import { access, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { bodyImages } from './lib/content-images.mjs';
import { listFiles } from './lib/files.mjs';
import { sitePath } from './lib/html.mjs';

// Content refers only to files of the library (public/assets/images, public/assets/documents; registered,
// see audit-assets.mjs): covers, gallery images, body images, résumés and About pictures.
const root = fileURLToPath(new URL('../', import.meta.url));
const contentDirectory = join(root, 'src/content');
const errors = [];

async function assertLibraryFile(source, value, folder) {
  if (!value) return; // 半填的行
  if (!value.startsWith(`public/${folder}/`)) {
    errors.push(`${relative(root, source)}: ${value} is not in public/${folder}/`);
    return;
  }
  try {
    await access(join(root, value));
  } catch {
    errors.push(`${relative(root, source)}: missing referenced file ${value}`);
  }
}

for (const file of await listFiles(contentDirectory)) {
  if (extname(file) !== '.md') continue;
  const { frontmatter, content } = parseFrontmatter(await readFile(file, 'utf8'));
  const { sources, unregistered } = await bodyImages(content);
  for (const source of sources.filter((value) => !sitePath(value))) {
    console.warn(`Reference QA note: ${relative(root, file)} 用了站外图片，对方删掉就看不到了：${source}`);
  }
  for (const value of [
    frontmatter.thumbnailRef,
    ...(frontmatter.gallery ?? []).map((row) => row.imageRef),
    ...sources.flatMap((source) => sitePath(source) ?? []).map((path) => `public${path}`),
  ]) {
    await assertLibraryFile(file, value, 'assets/images');
  }
  for (const download of frontmatter.resumeDownloads ?? []) {
    await assertLibraryFile(file, download.fileRef, 'assets/documents');
  }
  for (const name of unregistered) {
    errors.push(`${relative(root, file)}: shared image "${name}" is not registered`);
  }
}

const aboutImagesPath = join(root, 'src/data/about-images.json');
const aboutImages = JSON.parse(await readFile(aboutImagesPath, 'utf8'));
for (const value of [...(aboutImages.portraitRefs ?? []), ...(aboutImages.artworkRefs ?? [])]) {
  await assertLibraryFile(aboutImagesPath, value, 'assets/images');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Reference QA passed: content refers only to library files, and they all exist');
}

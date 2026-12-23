// 把 /love-shuyu/ 的原始照片压成网页用的 JPEG（只在本地跑，靠 macOS 自带的 sips 与 qlmanage）。
//
//   node scripts/love-shuyu-photos.mjs nodes [原图目录]     时间线节点照片，文件名以两位节点 ID 开头（03-xx.heic）
//   node scripts/love-shuyu-photos.mjs memories <原图目录>  照片流，按文件名排序编号，张数要和页面用的一致
//
// nodes 不写目录时读 design/incoming/love-shuyu/photos/。不裁切，原图不动；
// 全部压好、查过才覆盖 public 里的文件，中途失败什么都不改；从不自动删除旧文件。

import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const fromRoot = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

// scripts/audit-assets.mjs 的图片上限是 1.5 MB，留 5% 余量。
const targetBytes = Math.floor(1.5 * 1024 * 1024 * 0.95);
const accepted = new Set(['.heic', '.heif', '.jpg', '.jpeg', '.png', '.webp']);

const steps = (longEdges, qualities) =>
  longEdges.flatMap((longEdge) => qualities.map((quality) => ({ longEdge, quality })));

const modes = {
  nodes: {
    source: 'design/incoming/love-shuyu/photos/',
    output: 'public/love-shuyu/photos/',
    steps: steps([2560, 2048, 1600, 1280, 1024], [82, 74, 66, 58, 50]),
    id: (name) => basename(name, extname(name)).split(/[-_ ]/)[0],
  },
  memories: {
    output: 'public/love-shuyu/memories/',
    steps: [
      { longEdge: 1280, quality: 76 },
      { longEdge: 1280, quality: 68 },
      { longEdge: 1100, quality: 64 },
      { longEdge: 960, quality: 60 },
    ],
    id: (_, index) => String(index + 1).padStart(2, '0'),
  },
};

const fail = (message) => {
  throw new Error(message);
};

const inspect = async (path) => {
  const { stdout } = await run('sips', ['-g', 'format', '-g', 'pixelWidth', '-g', 'pixelHeight', path]);
  const value = (name) => stdout.match(new RegExp(`${name}:\\s*(\\S+)`))?.[1] ?? '';
  return { format: value('format'), width: Number(value('pixelWidth')), height: Number(value('pixelHeight')) };
};

const encode = async (source, destination, candidates) => {
  for (const { longEdge, quality } of candidates) {
    await run('sips', [
      '-s', 'format', 'jpeg',
      '-s', 'formatOptions', String(quality),
      '--resampleHeightWidthMax', String(longEdge),
      source,
      '--out', destination,
    ]);
    const { size } = await stat(destination);
    if (size > targetBytes) continue;

    const { format, width, height } = await inspect(destination);
    if (format !== 'jpeg' || !(width > 0 && height > 0) || Math.max(width, height) > longEdge) {
      fail(`${basename(source)}：压出来的文件不对（${format} ${width}×${height}）。`);
    }
    return { width, height, size, quality };
  }
  return fail(`${basename(source)}：压到最低档仍超过 1.5 MB，请先手工缩小原图。`);
};

const main = async () => {
  const [name, directory] = process.argv.slice(2);
  const mode = modes[name];
  if (!mode || !(directory || mode.source)) {
    fail('用法：node scripts/love-shuyu-photos.mjs nodes [原图目录] | memories <原图目录>');
  }

  const sourceDir = directory ? resolve(directory) : fromRoot(mode.source);
  const outputDir = fromRoot(mode.output);
  const jobs = (await readdir(sourceDir))
    .filter((file) => !file.startsWith('.') && accepted.has(extname(file).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))
    .map((file, index) => ({ file, id: mode.id(file, index) }));

  if (jobs.length === 0) fail(`${sourceDir} 里没有可处理的照片。`);
  const badName = jobs.find(({ id }) => !/^\d{2}$/.test(id));
  if (badName) fail(`${badName.file}：文件名必须以两位节点 ID 开头，例如 03.jpeg。`);
  if (new Set(jobs.map(({ id }) => id)).size !== jobs.length) fail('有两张照片用了同一个节点 ID。');
  if (name === 'memories') {
    const current = (await readdir(outputDir)).filter((file) => file.endsWith('.jpg')).length;
    if (jobs.length !== current) {
      fail(`页面固定用 ${current} 张，这里有 ${jobs.length} 张；要换张数，先改 MemoryStream.astro。`);
    }
  }

  const work = await mkdtemp(join(tmpdir(), 'love-shuyu-photos-'));
  try {
    // sips 会把部分 iPhone HDR 照片直接解成黑图，先由 Quick Look 生成方向和色调都对的 PNG。
    const longest = Math.max(...mode.steps.map(({ longEdge }) => longEdge));
    await run(
      'qlmanage',
      ['-t', '-s', String(longest), '-o', work, ...jobs.map(({ file }) => join(sourceDir, file))],
      { maxBuffer: 16 * 1024 * 1024 },
    );

    for (const { file, id } of jobs) {
      const { width, height, size, quality } = await encode(join(work, `${file}.png`), join(work, `${id}.jpg`), mode.steps);
      console.log(`${id}.jpg  ←  ${file}  ${width}×${height}  ${Math.round(size / 1024)} KB  Q${quality}`);
    }
    for (const { id } of jobs) await copyFile(join(work, `${id}.jpg`), join(outputDir, `${id}.jpg`));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  console.log(`\n${jobs.length} 张已写入 ${mode.output}`);
};

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

/** 目录下（含子目录）的全部文件。缺目录默认报错，optional 时当作空目录。 */
export async function listFiles(directory, { optional = false } = {}) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true }).catch((error) => {
    if (optional && error.code === 'ENOENT') return [];
    throw error;
  });
  return entries.filter((entry) => !entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name));
}

/** 相对路径，一律用正斜杠。不要用 slice 自己截：目录带不带结尾斜杠会差一个字符。 */
export const posixRelative = (from, file) => relative(from, file).split(sep).join('/');

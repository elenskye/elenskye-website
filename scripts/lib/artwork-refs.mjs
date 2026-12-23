import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readWanderWorks } from './wander-works.mjs';

/**
 * The images that get the artwork watermark: the `gallery` rows of Wander works
 * and the About page's artwork slot. Covers, body images, portraits and
 * third-party photos are left alone.
 *
 * Returns paths relative to public/ (and therefore to dist/). Tolerates
 * half-filled rows the same way the content schema does.
 */
export async function listArtworkFiles(root) {
  const about = JSON.parse(await readFile(join(root, 'src/data/about-images.json'), 'utf8'));
  const refs = new Set(about.artworkRefs);
  for (const work of (await readWanderWorks(root)).values()) {
    for (const { data } of Object.values(work)) {
      for (const row of data.gallery ?? []) refs.add(row.imageRef);
    }
  }
  return [...refs]
    .filter((ref) => ref?.startsWith('public/'))
    .map((ref) => ref.slice('public/'.length))
    .sort();
}

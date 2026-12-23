// 用纯 JS：QA 脚本由 Node 直接加载。`wander.ts` 在 Node 里跑不起来，它的导入
// 不带扩展名，要靠 Vite 解析。
import { toPublicAssetUrl } from './assets.js';

/**
 * Resolve a work's `gallery` frontmatter into renderable images.
 *
 * Rows are tolerated in whatever half-filled state they were saved in: a
 * row without an `imageRef` is dropped rather than rendered as a broken
 * image.
 *
 * `alt` falls back to the work's own title so a gallery is never unlabelled;
 * authors are still asked for a real description when editing.
 */
export function resolveGalleryImages(gallery, fallbackAlt) {
  return (gallery ?? []).flatMap((item) => {
    const src = toPublicAssetUrl(item.imageRef);
    if (!src) return [];
    return [{ src, alt: item.alt?.trim() || fallbackAlt, caption: item.caption?.trim() || undefined }];
  });
}

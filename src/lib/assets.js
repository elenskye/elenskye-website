// 用纯 JS：Markdown 插件和 QA 脚本由 Node 直接加载，不经过 Vite。

/**
 * 资源库引用（`public/…`）→ 浏览器用的 URL。
 *
 * @param {string | undefined} path
 * @returns {string | undefined}
 */
export function toPublicAssetUrl(path) {
  if (!path) return undefined;
  if (path.startsWith('public/')) return `/${path.slice('public/'.length)}`;
  return path;
}

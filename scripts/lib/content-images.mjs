import { unified } from '@astrojs/markdown-remark';
import siteConfig from '../../astro.config.mjs';
import remarkMarkdocTable from '../../src/lib/remark-markdoc-table.mjs';
import { tags } from './html.mjs';

/**
 * 正文渲染出来的图片网址（按出现顺序），和没有登记的 sharedImage 名字。
 * 用网站自己的 Markdown 设置跑一遍再看结果，不另外猜哪种写法算图片。
 */
export async function bodyImages(body) {
  const unregistered = [];
  const { remarkPlugins, ...options } = siteConfig.markdown.processor.options;
  const renderer = await unified({
    ...options,
    remarkPlugins: remarkPlugins.map((plugin) =>
      plugin === remarkMarkdocTable ? [plugin, { onMissingImage: (name) => unregistered.push(name) }] : plugin
    ),
  }).createRenderer({ syntaxHighlight: false });
  // Astro 读内容时会去掉正文首尾空白，开头缩进的图片因此不是代码块。
  const { code } = await renderer.render(body.trim());
  const sources = tags(code).flatMap(({ name, attributes }) => (name === 'img' && attributes.src ? [attributes.src] : []));
  return { sources, unregistered };
}

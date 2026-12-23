const ORIGIN = 'https://elenskye.com';
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

export const decodeHtml = (value) =>
  value.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|quot|apos|lt|gt));/gi, (_, hexadecimal, decimal, name) =>
    name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(hexadecimal ? parseInt(hexadecimal, 16) : Number(decimal))
  );

/**
 * 页面里真实存在的标签：[{ name, attributes }]，属性值已解码，没写值的是空字符串。
 * 注释、脚本和样式的内容不算；代码示例里的标签是转义过的，本来就不会匹配。
 */
export function tags(html) {
  const markup = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/gi, '$1');
  return [...markup.matchAll(/<([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi)].map(([, name, source]) => ({
    name: name.toLowerCase(),
    attributes: Object.fromEntries(
      [...source.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map(
        ([, key, double, single, bare]) => [key.toLowerCase(), decodeHtml(double ?? single ?? bare ?? '')]
      )
    ),
  }));
}

/** 某种元素的整段 HTML 和它自己的属性。不处理同名元素互相嵌套。 */
export const elements = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}\\b[\\s\\S]*?</${name}>`, 'g'))].map(([block]) => ({
    html: block,
    attributes: tags(block)[0].attributes,
  }));

export const hasClass = ({ attributes }, name) => (attributes.class ?? '').split(/\s+/).includes(name);

/** 同站网址的路径，已解码，不带查询和锚点；站外的返回 undefined。page 是写着它的页面。 */
export function sitePath(reference, page = '/') {
  if (!URL.canParse(reference, ORIGIN + page)) return undefined;
  const url = new URL(reference, ORIGIN + page);
  return url.origin === ORIGIN ? decodeURIComponent(url.pathname) : undefined;
}

/** sitemap、RSS 里必须写完整网址；不是的话返回的说明文字对不上任何路径。 */
export const absoluteSitePath = (url) => (url?.startsWith(`${ORIGIN}/`) ? sitePath(url) : `(not a full site URL) ${url ?? ''}`);

/** 两组路径哪里对不上：少了的、多出来的、重复的。完全一致时是空数组。 */
export const pathDifferences = (expected, actual) => [
  ...expected.filter((path) => !actual.includes(path)).map((path) => `missing ${path}`),
  ...actual.filter((path) => !expected.includes(path)).map((path) => `unexpected ${path}`),
  ...actual.filter((path, index) => actual.indexOf(path) !== index).map((path) => `repeated ${path}`),
];

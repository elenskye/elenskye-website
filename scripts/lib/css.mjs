const plain = (selector) => selector.trim().replace(/::(?=before|after)/, ':');

/**
 * 有没有给 selector 写过 expected（{ 属性: 值或正则 }，undefined 表示没写过）。
 * 压缩器会合并选择器、拆开或调换声明，所以把同一层（同一个 @media 或最外层）里的声明合起来看。
 * 只查规则还在：不管其他选择器或媒体查询会不会盖过它。
 */
export function hasRule(css, selector, expected) {
  const layers = {};
  const open = [];
  for (const [, text, brace] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)([{}])/g)) {
    if (brace === '{') {
      open.push(text.split(';').at(-1));
      continue;
    }
    const selectors = open.pop() ?? '';
    if (!selectors.split(',').some((item) => plain(item) === plain(selector))) continue;
    for (const item of text.split(';')) {
      const [property] = item.split(':', 1);
      (layers[open.join('{')] ??= {})[property.trim()] = item.slice(property.length + 1).trim();
    }
  }
  return Object.values(layers).some((declarations) =>
    Object.entries(expected).every(([property, value]) =>
      value instanceof RegExp ? value.test(declarations[property] ?? '') : declarations[property] === value
    )
  );
}

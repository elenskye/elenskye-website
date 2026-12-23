export const requireElement = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
};

const REDUCE_MOTION = '(prefers-reduced-motion: reduce)';
export const reduceMotion = window.matchMedia(REDUCE_MOTION);

/**
 * 偏好在会话中途改变时回调。监听必须挂在单独一份 MediaQueryList 上：
 * Chrome 里 `.matches` 一旦先被读到新值，同一个对象就不再派发 change，
 * 而渲染循环每帧都在读上面那份。
 */
export const onReduceMotionChange = (callback: () => void) =>
  window.matchMedia(REDUCE_MOTION).addEventListener('change', callback);

export const TAU = Math.PI * 2;

/** 北京时间偏移；本页所有时间判断都不跟随设备时区。 */
export const BEIJING_OFFSET_MS = 8 * 3_600_000;

export const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

/** 确定性伪随机，保证每次刷新银河形状一致。 */
export const mulberry32 = (seed: number) => () => {
  let value = (seed += 0x6d2b79f5);
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
};

import { clamp } from './dom';

/**
 * 墙钟驱动的补间，返回取消函数；取消后不再有任何回调。
 *
 * 换幕、解锁、移焦都挂在收尾回调上，而后台标签页会把 rAF 完全停掉、
 * 定时器照常派发，所以另挂一个 duration + 320ms 的兜底，到点直接落到终帧。
 */
export const startTween = (durationMs: number, onFrame: (t: number) => void, onDone: () => void) => {
  const startedAt = performance.now();
  let frame = 0;

  const cancel = () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(guard);
  };

  const finish = () => {
    cancel();
    onFrame(1);
    onDone();
  };

  const step = (now: number) => {
    const t = clamp((now - startedAt) / durationMs, 0, 1);
    if (t >= 1) {
      finish();
      return;
    }
    // 先排下一帧再回调：回调里可能取消这一轮。
    frame = window.requestAnimationFrame(step);
    onFrame(t);
  };

  const guard = window.setTimeout(finish, durationMs + 320);
  frame = window.requestAnimationFrame(step);
  return cancel;
};

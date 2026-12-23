// 主界面 ↔ 祝福页的两段转场。**去程与回程是完全不同的两套语言，不许互相借用。**
//
// 去程「星门穿梭」：相机朝星门推进，银河自己的粒子被拉成青绿与暖金的光条
// 从两侧掠过，最后收束进一道暖金光流，祝福页在光流里出现。三层缺一不可——
//   1. WebGL：推进与光条（galaxy.setWarp）
//   2. #gate-flash：暖金光流，遮住换页那一帧
//   3. #face-front / #face-back：在光流最盛时交换
//
// 回程「信纸分解」：整张信纸碎成青绿与暖金的微粒，随后卷成暗中心的圆筒隧道
//（dissolve.ts）；镜头沿隧道穿到最盛时换回正面，粒子**交棒给银河自己的开场
// 聚拢**——落点因此是主界面
// 最开始的状态（滚动回顶、第一幕重新入场），而不是离开时停的地方。
// 回程全程不动相机，**也不带任何加色发光**：光条与暖金光流是去程的语言，
// 回程只有细尘（`#gate-flash` 在这一段自始至终不参与）。
//
// 祝福页内部自己的两幕（灯 → 信）在 wish.ts。
//
// 换面的次序固定：先启用目标面并移交焦点，再用 inert 隔离旧面；
// 反过来做，焦点会先掉回 body。
//
// 页面所有可视层本来就是 fixed（只有一个 spacer 在驱动滚动），因此换页
// 不需要截图，也不需要劫持滚动容器。

import { createLetterDissolve } from './dissolve';
import { clamp, reduceMotion, requireElement } from './dom';
import { startTween } from './tween';

// 进入：0 → WARP_IN_MS 推进，光流在 FLASH_PEAK 达到最盛并在此换页，
// 再用 REVEAL_MS 从光流中落出祝福页。
const WARP_IN_MS = 1150;
const FLASH_PEAK_MS = 1250;
const REVEAL_MS = 700;
// 返回是完全另一套语言：信纸碎成粒子 → 粒子卷成银河隧道 → 沿暗中心穿梭，
// 前 2.6 秒让纸屑完整卷成隧道，后 2.4 秒与银河的原生聚拢逐帧同速；
// 隧道粒子收束到银河投影的同时，WebGL 粒子在下方接管。
const DISSOLVE_MS = 2600;
const HANDOFF_MS = 2400;

export interface PostcardController {
  close: () => void;
  /** 窗口尺寸变了；要在银河的投影更新之后调用。 */
  resize: () => void;
}

export const createPostcard = (options: {
  /** 转场开始（用户已点下，画面还没变）。音乐在这里开始交叉淡入淡出。 */
  onTransitionStart: (target: 'wish' | 'sky') => void;
  /** 光流最盛、正面已经换成背面之后。 */
  onOpened: () => void;
  /** 正面已经换回、背面不再可见之后。 */
  onClosed: () => void;
  /** 驱动 WebGL 的穿越进度。 */
  setWarp: (progress: number) => void;
  /** 星门当前的屏幕坐标，用来定暖金光流的圆心。 */
  gatePoint: () => { x: number; y: number };
  /** 主界面银河曲线的屏幕投影，回程纸尘最终聚合到这里。 */
  galaxyPoint: (s: number) => { x: number; y: number; onScreen: boolean };
  /** 回程：把主界面复位到最开始（滚动回顶、锁住滚动等待开场）。 */
  resetToStart: () => void;
  /** 回程：让银河重播开场聚拢，resolve 时表示已收拢完成。 */
  replayIntro: () => Promise<void>;
  /** 回程：开场聚拢播完，可以解锁滚动了。 */
  onIntroDone: () => void;
}): PostcardController => {
  const root = document.documentElement;
  const front = requireElement<HTMLDivElement>('face-front');
  const back = requireElement<HTMLDivElement>('face-back');
  const flash = requireElement<HTMLDivElement>('gate-flash');
  const dust = requireElement<HTMLCanvasElement>('letter-dust');
  const dissolve = createLetterDissolve({ targetPoint: options.galaxyPoint });
  const trigger = requireElement<HTMLButtonElement>('wish-button');
  // 回程落在页面开头，焦点也该回到那里。绝不能留在祝福页的按钮上：
  // 那棵子树换回正面后是 aria-hidden 的，焦点留在里面读屏会彻底迷路。
  const actOne = requireElement<HTMLElement>('act-one');
  const overlays = [
    trigger,
    ...['timeline-nodes', 'node-panel', 'music-hint'].map((id) => requireElement(id)),
  ];
  // 祝福页落定后焦点交给第一幕的拉绳：回主界面的入口在第二幕，此刻还不存在。
  const lanternPull = requireElement<HTMLButtonElement>('lantern-pull');

  let open = false;
  let busy = false;
  /** 去程途中按了退出：先记下，到换面或落定这两个安全点再处理。 */
  let exitRequested = false;

  /** 把光流的圆心钉在星门此刻的屏幕位置上，转场中途不再移动。 */
  const anchorFlash = () => {
    const { x, y } = options.gatePoint();
    const { innerWidth: width, innerHeight: height } = window;
    // 键盘可以在星门还没滚进来时触发；那时从画面中心涨，不从屏幕外。
    const visible = x >= 0 && x <= width && y >= 0 && y <= height;
    flash.style.setProperty('--flash-x', `${visible ? x : width * 0.5}px`);
    flash.style.setProperty('--flash-y', `${visible ? y : height * 0.5}px`);
  };

  /** 主界面的 DOM 覆盖层退场或回来。透明的按钮仍在 Tab 序列里，必须一起隔离。 */
  const setWarping = (warping: boolean) => {
    if (warping && overlays.some((element) => element.contains(document.activeElement))) {
      actOne.focus({ preventScroll: true });
    }
    root.classList.toggle('is-warping', warping);
    for (const element of overlays) element.inert = warping;
  };

  /** 正面换背面。光流最盛的那一帧执行，用户看不到这次硬切。 */
  const showBack = () => {
    front.classList.add('is-gone');
    back.classList.add('is-present');
    back.setAttribute('aria-hidden', 'false');
    back.inert = false;
    lanternPull.focus();
    front.inert = true;
  };

  const showFront = () => {
    front.classList.remove('is-gone');
    front.inert = false;
    actOne.focus({ preventScroll: true });
    back.classList.remove('is-present');
    back.setAttribute('aria-hidden', 'true');
    back.inert = true;
  };

  /** 主界面已经露出来：解除转场占用，开场聚拢播完才解锁滚动，与首次进站一致。 */
  const settleOnFront = (introDone: Promise<void>) => {
    setWarping(false);
    busy = false;
    void introDone.then(() => options.onIntroDone());
  };

  /** 光流最盛时发现已经要求退出：不换面，让光流直接退成主界面的开场。 */
  const abortOpen = () => {
    open = false;
    options.onTransitionStart('sky');
    root.classList.remove('is-flipped');
    options.setWarp(0);
    options.resetToStart();
    actOne.focus({ preventScroll: true });
    const introDone = options.replayIntro();
    fadeFlash(() => settleOnFront(introDone));
  };

  /** 光流从最盛处退去。 */
  const fadeFlash = (onDone: () => void) => {
    startTween(
      REVEAL_MS,
      (t) => {
        flash.style.opacity = String(1 - t);
        flash.style.setProperty('--flash-scale', String(2.64 + t * 1.2));
      },
      onDone,
    );
  };

  const doOpen = () => {
    if (open || busy) return;
    open = true;
    exitRequested = false;
    // 锁在根元素上：body 不是滚动容器，锁 body 不起作用。
    root.classList.add('is-flipped');
    options.onTransitionStart('wish');

    if (reduceMotion.matches) {
      // 减弱动效：不推进、不闪光，直接换页。
      showBack();
      options.onOpened();
      return;
    }

    busy = true;
    anchorFlash();
    // 倒计时、节点、星先退场，否则它们会跟着相机乱飞。
    setWarping(true);

    startTween(
      FLASH_PEAK_MS,
      (t) => {
        options.setWarp(clamp(t * (FLASH_PEAK_MS / WARP_IN_MS), 0, 1));
        // 光流走到 42% 才起，前段留给纯粹的推进。
        flash.style.opacity = String(Math.pow(clamp((t - 0.42) / 0.58, 0, 1), 1.6));
        flash.style.setProperty('--flash-scale', String(0.04 + t * t * 2.6));
      },
      () => {
        if (exitRequested) {
          abortOpen();
          return;
        }
        showBack();
        options.onOpened();
        // 换页已完成，光流退去的同时祝福页从里面落出来。
        fadeFlash(() => {
          busy = false;
          // 相机与粒子退回常态：正面此刻已被盖住，退回过程不可见。
          options.setWarp(0);
          setWarping(false);
          if (exitRequested) doClose();
        });
      },
    );
  };

  const doClose = () => {
    if (!open) return;
    if (busy) {
      exitRequested = true;
      return;
    }
    open = false;
    options.onTransitionStart('sky');

    if (reduceMotion.matches) {
      root.classList.remove('is-flipped');
      showFront();
      options.resetToStart();
      options.onClosed();
      return;
    }

    busy = true;
    // 正面的倒计时与节点先压住；换面后只露 WebGL 银河，等纸尘大半收束到带上
    // 才让 DOM 淡入，否则数字会穿过仍呈放射状的隧道，交棒立刻断成两层。
    setWarping(true);
    // 先把主页面相机与曲线投影归位；银河的真正聚拢等到换面那一刻再起。
    options.resetToStart();

    back.classList.add('is-dissolving');
    back.style.setProperty('--dissolve-ms', `${DISSOLVE_MS}ms`);
    dissolve.seed();
    dust.style.opacity = '1';

    startTween(
      DISSOLVE_MS,
      (t) => dissolve.render(t * 0.66),
      () => {
        // 隧道最盛时换回正面。暗中心与四周粒子仍盖在上面，看不出这次硬切。
        root.classList.remove('is-flipped');
        showFront();
        back.classList.remove('is-dissolving');
        options.onClosed();
        // 此刻才让主银河从混沌位聚拢；它与纸尘的收束段拥有相同的 2.4 秒墙钟。
        const introDone = options.replayIntro();

        startTween(
          HANDOFF_MS,
          (t) => {
            // 前 18% 保持隧道完全不透明，等下方银河有足够粒子后才开始交棒。
            dissolve.render(0.66 + t * 0.34);
            const fade = clamp((t - 0.18) / 0.82, 0, 1);
            dust.style.opacity = String(1 - fade * fade * (3 - 2 * fade));
            // 先让画面淡入，按钮等转场结束再一起放开。
            if (t >= 0.72) root.classList.remove('is-warping');
          },
          () => {
            dust.style.opacity = '0';
            dissolve.clear();
            settleOnFront(introDone);
          },
        );
      },
    );
  };

  trigger.addEventListener('click', doOpen);
  // 信末那枚银河印记由 wish.ts 持有，它会回调 close()；这里不重复绑定。
  // Escape 是任何时候都留着的退路：祝福页第一幕本身没有回主界面的入口。
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') doClose();
  });

  return { close: doClose, resize: dissolve.resize };
};

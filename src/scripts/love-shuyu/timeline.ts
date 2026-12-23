// 第二幕：沿银河带排布的 11 个节点。
//
// 节点是真实 <button>（键盘、aria、展开层都靠它），但位置完全由 band.ts 的曲线
// 经相机投影得出——曲线是唯一真相源，DOM 只跟随，不另算一套坐标。

import {
  CAMERA_FOV,
  CAMERA_LEAD_Y,
  CAMERA_TRAVEL,
  FINAL_STAR_S,
  bandPoint,
  nodeS,
} from './band';
import { clamp, reduceMotion, requireElement } from './dom';
import type { GalaxyController, ScreenMask } from './galaxy';
import { formatRange, formatStart, type TimelineNode } from '../../data/love-shuyu-timeline';
import { startTween } from './tween';

type MilestoneKind = 'first' | 'confession' | 'distance';

/** 只标记站主指定的三个视觉里程碑，不改变时间线内容数据。 */
const milestoneByStart: Partial<Record<string, MilestoneKind>> = {
  '2025-08-10': 'first',
  '2025-10-03': 'confession',
  '2026-04-27': 'distance',
};

/** 自绘四芒星，避免直接使用会随字体变化的 ✦ 字符。 */
const starShape = (className = 'node-star-shape') => `
  <svg class="${className}" viewBox="0 0 24 24" focusable="false" aria-hidden="true">
    <path d="M12 0C13.1 7.7 16.3 10.9 24 12C16.3 13.1 13.1 16.3 12 24C10.9 16.3 7.7 13.1 0 12C7.7 10.9 10.9 7.7 12 0Z" />
  </svg>`;

const nodeStarMarkup = (milestone?: MilestoneKind) => {
  let decoration = '';
  if (milestone === 'first') {
    decoration = `
      <span class="milestone-spark milestone-spark-a"></span>
      <span class="milestone-spark milestone-spark-b"></span>`;
  } else if (milestone === 'confession') {
    decoration = starShape('milestone-twin');
  } else if (milestone === 'distance') {
    decoration = `
      <span class="milestone-orbit">
        <span class="milestone-orbit-dot milestone-orbit-dot-a"></span>
        <span class="milestone-orbit-dot milestone-orbit-dot-b"></span>
      </span>`;
  }

  return `<span class="node-star-mark" aria-hidden="true">
    ${starShape()}${decoration}
    ${milestone ? '<span class="milestone-echo"></span>' : ''}
  </span>`;
};

export interface TimelineController {
  /** 每帧同步节点位置与点亮状态。 */
  update: () => void;
  /** 当前需要让银河压暗的区域：展开的卡片。 */
  masks: () => ScreenMask[];
  closePanel: () => void;
  /** 视口变了，重定卡片用桌面还是手机版式。 */
  relayout: () => void;
}

export const createTimeline = (
  galaxy: GalaxyController,
  nodes: TimelineNode[],
): TimelineController => {
  const layer = requireElement<HTMLDivElement>('timeline-nodes');
  const panel = requireElement<HTMLDivElement>('node-panel');
  const panelDate = requireElement<HTMLParagraphElement>('node-panel-date');
  const panelPlace = requireElement<HTMLSpanElement>('node-panel-place');
  const panelPhoto = requireElement<HTMLImageElement>('node-panel-photo');
  const panelBody = requireElement<HTMLParagraphElement>('node-panel-body');
  const panelClose = requireElement<HTMLButtonElement>('node-panel-close');
  const star = requireElement<HTMLButtonElement>('wish-button');

  const fitsStackedPanel = () =>
    window.innerHeight > window.innerWidth * 1.1 || window.innerWidth < 720;
  let useStackedPanel = fitsStackedPanel();
  const applyPanelLayout = () => {
    panel.classList.toggle('is-mobile-panel', useStackedPanel);
    panel.classList.toggle('is-desktop-panel', !useStackedPanel);
  };
  applyPanelLayout();
  const panelSurface = panelClose.parentElement as HTMLElement;

  let openIndex = -1;
  let panelHideTimer = 0;
  let launchTimer = 0;
  /** 开卡前的一串等待（定位、量高、让位）进行中时，用它一次撤掉帧、定时器与监听。 */
  let cancelOpening: (() => void) | null = null;
  /** 卡片展开时的滚动位置。停在这里的 scroll 事件是我们自己滚出来的，不算用户在滚。 */
  let openedAtY = 0;
  /** 键盘聚焦触发的平滑滚动的目标；没有在滚时为 null。 */
  let focusScrollTop: number | null = null;

  // 必须与 CSS 的 --t-close 逐个对上，否则退场动画会被提前截断。
  // 里程碑节点整体放慢约 15%（方案 D）。
  const closeMs = (milestone: boolean) => {
    if (useStackedPanel) return milestone ? 530 : 460;
    return milestone ? 550 : 480;
  };

  interface NodeView {
    button: HTMLButtonElement;
    s: number;
    lit: boolean;
    milestone: boolean;
  }

  const views: NodeView[] = nodes.map((node, index) => {
    const milestone = milestoneByStart[node.start];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `node${milestone ? ` is-milestone milestone-${milestone}` : ''}`;
    button.id = `node-${node.id}`;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'node-panel');
    button.innerHTML = `${nodeStarMarkup(milestone)}<span class="node-date">${formatStart(node.start)}</span>`;
    button.addEventListener('click', (event) => activate(index, event.detail === 0));
    // 键盘走到画面外的节点时，把它滚到画面中央，否则焦点落在看不见的地方。
    button.addEventListener('focus', () => {
      if (!views[index].lit) scrollToFocused(views[index].s);
    });
    if (milestone) {
      button.addEventListener('animationend', (event) => {
        if ((event.target as HTMLElement).classList.contains('milestone-echo')) {
          button.classList.remove('is-heart-echo');
        }
      });
    }
    layer.append(button);
    return { button, s: nodeS(index, nodes.length), lit: false, milestone: Boolean(milestone) };
  });

  // 星门只认键盘焦点：鼠标点下也会聚焦，那时滚动会把它从指针底下挪走。
  star.addEventListener('focus', () => {
    if (star.matches(':focus-visible') && !star.classList.contains('is-lit')) scrollToFocused(FINAL_STAR_S);
  });

  let previousPulseS = -1;

  /** 心跳波越过里程碑时只留一圈短余辉；波被节流跳跃时不补播。 */
  const syncMilestoneEchoes = () => {
    const pulseS = galaxy.pulseS();
    if (reduceMotion.matches || pulseS < 0) {
      previousPulseS = -1;
      return;
    }

    const fromS = previousPulseS < 0 ? 0 : previousPulseS;
    const advanced = pulseS - fromS;
    if (advanced >= 0 && advanced < 0.18) {
      for (const view of views) {
        if (!view.milestone || view.s <= fromS || view.s > pulseS) continue;
        view.button.classList.remove('is-heart-echo');
        // 连续两轮之间即使上一次动画因标签页隐藏而未派发 animationend，也能重播。
        void view.button.offsetWidth;
        view.button.classList.add('is-heart-echo');
      }
    }
    previousPulseS = pulseS;
  };

  /** 让曲线上的 s 停在视口中央所需的滚动位置。 */
  const scrollTopFor = (s: number) => {
    const worldY = bandPoint(s, galaxy.band()).y;
    const progress = clamp((CAMERA_LEAD_Y - worldY) / CAMERA_TRAVEL, 0, 1);
    const max = document.documentElement.scrollHeight - window.innerHeight;
    return progress * max;
  };

  const scrollToFocused = (s: number) => {
    focusScrollTop = scrollTopFor(s);
    window.scrollTo({ top: focusScrollTop, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  };

  /**
   * 整张卡比屏幕还高时才让卡面内部滚动。只加不减，到下次开卡再清：
   * 滚动条占掉的宽度会改变照片高度，逐帧来回判会在临界处闪。
   */
  const capPanelHeight = () => {
    if (panelSurface.scrollHeight > window.innerHeight - 34) panel.classList.add('is-tall');
  };

  const placePanel = (index: number) => {
    const projected = galaxy.project(views[index].s);
    const width = window.innerWidth;
    const height = window.innerHeight;
    const gap = 24;
    panel.style.removeProperty('width');

    let boxLeft = 0;
    let boxTop = 0;

    if (useStackedPanel) {
      // 竖屏：卡片横向铺满安全区，纵向贴着节点。
      // 居中用显式 left 算，不用 translateX(-50%)——transform 要留给收回星点的动效。
      if (panel.dataset.side !== 'below') panel.dataset.side = 'below';
      capPanelHeight();
      boxLeft = Math.round((width - panel.offsetWidth) * 0.5);
      boxTop = clamp(projected.y + 28, 16, Math.max(16, height - panel.offsetHeight - 16));
      panel.style.left = `${boxLeft}px`;
      panel.style.top = `${boxTop}px`;
    } else {
      // 桌面：按完整按钮（含日期）的边界选边，而不是只看星星中心。
      // 优先使用银河另一侧的留白；空间不足时换边或收窄卡片，始终保留 gap。
      const nodeRect = views[index].button.getBoundingClientRect();
      const leftSpace = nodeRect.left - gap - 16;
      const rightSpace = width - 16 - nodeRect.right - gap;
      const preferredSide = projected.x > width * 0.5 ? 'left' : 'right';
      const preferredSpace = preferredSide === 'left' ? leftSpace : rightSpace;
      const otherSpace = preferredSide === 'left' ? rightSpace : leftSpace;
      const side = preferredSpace >= 240 || preferredSpace >= otherSpace
        ? preferredSide
        : preferredSide === 'left' ? 'right' : 'left';
      const available = Math.max(220, side === 'left' ? leftSpace : rightSpace);
      const panelWidth = Math.min(340, available);
      panel.style.width = `${panelWidth}px`;
      capPanelHeight();
      if (panel.dataset.side !== side) panel.dataset.side = side;
      const left = side === 'left'
        ? nodeRect.left - panelWidth - gap
        : nodeRect.right + gap;
      const top = clamp(projected.y - panel.offsetHeight * 0.5, 16, Math.max(16, height - panel.offsetHeight - 16));
      boxLeft = left;
      boxTop = top;
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.setProperty('--panel-bridge', `${gap}px`);
      panel.style.setProperty('--panel-anchor-y', `${clamp(projected.y - top, 12, panel.offsetHeight - 12)}px`);
    }

    // 「从星点长出、被星点收回」全靠这个变换原点：把它钉在节点星的中心上，
    // 之后卡片只要缩放就会自然朝节点收拢，不需要另算位移向量。
    // 原点允许落在卡片盒子之外，这正是桌面端侧挂时需要的。
    // 必须用刚写下的布局坐标算，不能用 getBoundingClientRect——后者含动画中的
    // 缩放，逐帧回读会让原点自己追着自己跑。
    panel.style.transformOrigin =
      `${(projected.x - boxLeft).toFixed(1)}px ${(projected.y - boxTop).toFixed(1)}px`;
  };

  const finishPanelClose = () => {
    panel.hidden = true;
    panel.classList.remove('is-open', 'is-closing', 'is-measuring');
    galaxy.refresh();
  };

  /**
   * 世界单位 → 屏幕像素的纵向比例。相机 z 恒为 0，视距就是节点自身的 |z|；
   * 有了它才能把「卡片还差多少像素才放得下」换算成要滚多远。
   */
  const pixelsPerWorldY = (s: number) => {
    const distance = Math.max(1, Math.abs(bandPoint(s, galaxy.band()).z));
    return window.innerHeight / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360) * distance);
  };

  /**
   * 缓动的程序化滚动。不用 `behavior: 'smooth'`：它没有结束事件，
   * 而这里必须等滚动真正停下、节点投影稳定之后才能定位并播放入场动画。
   */
  const scrollByPixels = (delta: number, done: () => void) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const from = window.scrollY;
    const to = clamp(from + delta, 0, Math.max(0, max));
    const distance = to - from;
    if (Math.abs(distance) < 1 || reduceMotion.matches) {
      if (Math.abs(distance) >= 1) window.scrollTo({ top: to, behavior: 'auto' });
      done();
      return;
    }

    // 让位滚动要「适当」：短距离干脆，长距离也压在 620ms 内，不能让人等卡片。
    const duration = clamp(240 + Math.abs(distance) * 1.15, 240, 620);
    cancelOpening = startTween(
      duration,
      (t) => window.scrollTo({ top: from + distance * (1 - Math.pow(1 - t, 3)), behavior: 'auto' }),
      () => {
        // scroll 事件比 rAF 晚一拍派发，投影靠它更新；多等一帧再定位才准。
        cancelOpening = startTween(1, () => {}, done);
      },
    );
  };

  /**
   * 竖屏卡片挂在节点下方，空间不足时会盖住节点本身。
   * 这里先量出卡片实际高度，算出「还差多少像素」，再把页面下滚同样多，
   * 让节点上移、把下方空间让出来；滚完才播放入场动效。
   */
  const makeRoomFor = (index: number, done: () => void) => {
    const projected = galaxy.project(views[index].s);
    const gap = 28;
    const margin = 16;
    const overflow = projected.y + gap + panel.offsetHeight + margin - window.innerHeight;
    if (overflow <= 0) {
      done();
      return;
    }

    // 节点自己也不能被顶出画面：至少留 92px 的顶部余量。
    const lift = Math.min(overflow, Math.max(0, projected.y - 92));
    if (lift < 1) {
      done();
      return;
    }

    // 节点在屏幕上上移 lift 像素 ⇔ 相机下移同样多的世界单位 ⇔ 滚动条前进这些像素。
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const scrollDelta = (lift / pixelsPerWorldY(views[index].s) / CAMERA_TRAVEL) * max;
    scrollByPixels(scrollDelta, done);
  };

  /** 照片没解码完就量高度会量到 0，卡片会被放在错的位置。等一小会儿，超时就按现状量。 */
  const whenPhotoSettled = (done: () => void) => {
    if (panelPhoto.complete && panelPhoto.naturalHeight > 0) {
      done();
      return;
    }
    const waiting = new AbortController();
    // 图片迟迟不来时不能把卡片一直吊着。
    const timer = window.setTimeout(() => finish(), 220);
    const cancel = () => {
      waiting.abort();
      window.clearTimeout(timer);
    };
    const finish = () => {
      cancel();
      done();
    };
    panelPhoto.addEventListener('load', finish, { signal: waiting.signal });
    panelPhoto.addEventListener('error', finish, { signal: waiting.signal });
    cancelOpening = cancel;
  };

  const clearLaunch = () => {
    window.clearTimeout(launchTimer);
    for (const view of views) view.button.classList.remove('is-detail-launch');
  };

  const playPanelOpen = (index: number) => {
    cancelOpening = null;
    openedAtY = window.scrollY;
    panel.classList.remove('is-measuring');
    // 先让卡片有尺寸再定位，否则 getBoundingClientRect 拿到 0。
    placePanel(index);
    // 强制提交初始态，下一帧才能真正播放入场动画。
    void panel.offsetWidth;
    panel.classList.add('is-open');
    views[index].button.setAttribute('aria-expanded', 'true');
    views[index].button.classList.add('is-open');
    clearLaunch();
    void views[index].button.offsetWidth;
    views[index].button.classList.add('is-detail-launch');
    launchTimer = window.setTimeout(clearLaunch, 560);
    openIndex = index;
    galaxy.refresh();
  };

  // 照片比等待上限更晚到时会把卡片撑高；没有渲染循环替它纠正，这里补一次。
  panelPhoto.addEventListener('load', () => {
    if (openIndex < 0) return;
    placePanel(openIndex);
    galaxy.refresh();
  });

  const openPanel = (index: number) => {
    cancelOpening?.();
    cancelOpening = null;
    window.clearTimeout(panelHideTimer);
    // 切换节点或在退场中重新打开时，先完整提交一次隐藏态，确保每次都从动画首帧开始。
    panel.hidden = true;
    panel.classList.remove('is-open', 'is-closing', 'is-measuring', 'is-tall');
    void panel.offsetWidth;
    const node = nodes[index];
    panel.dataset.nodeId = node.id;
    panelDate.textContent = formatRange(node);
    panelPlace.textContent = node.place;
    panelPhoto.src = node.photo;
    panelPhoto.alt = node.alt;
    panelBody.textContent = node.body;
    // 方案 D：里程碑节点的卡片整体放慢并多一层暖金余晖，由 CSS 变量接管。
    panel.classList.toggle('is-milestone-panel', views[index].milestone);
    panel.hidden = false;

    if (!useStackedPanel && !reduceMotion.matches) {
      playPanelOpen(index);
      return;
    }

    // 竖屏：先隐身量高度并让位滚动，再播放动效。减弱动效不让位，但没有帧循环
    // 替它纠正位置，所以桌面也要等照片有了高度再定位。
    panel.classList.add('is-measuring');
    panel.style.top = '0px';
    whenPhotoSettled(() => {
      if (reduceMotion.matches) playPanelOpen(index);
      else makeRoomFor(index, () => playPanelOpen(index));
    });
  };

  const closePanel = (immediate = false) => {
    // 定位、量高或让位途中被打断：作废这一轮，把还没现身的卡片直接收掉。
    cancelOpening?.();
    cancelOpening = null;
    if (openIndex < 0) {
      if (!panel.hidden && panel.classList.contains('is-measuring')) finishPanelClose();
      return;
    }
    const milestone = views[openIndex].milestone;
    views[openIndex].button.setAttribute('aria-expanded', 'false');
    views[openIndex].button.classList.remove('is-open');
    panel.classList.remove('is-open');
    openIndex = -1;
    window.clearTimeout(panelHideTimer);
    if (immediate || reduceMotion.matches) {
      finishPanelClose();
      return;
    }
    panel.classList.add('is-closing');
    panelHideTimer = window.setTimeout(finishPanelClose, closeMs(milestone));
  };

  const toggle = (index: number) => {
    if (openIndex === index) {
      closePanel();
      return;
    }
    if (openIndex >= 0 || !panel.hidden) closePanel(true);
    openPanel(index);
  };

  /** 亮着的节点直接开卡；键盘落在暗处的节点、或聚焦滚动还没停时，先滚到位再开。 */
  const activate = (index: number, fromKeyboard: boolean) => {
    const { s, lit } = views[index];
    const stillScrolling = focusScrollTop !== null;
    focusScrollTop = null;
    if (openIndex === index || (!stillScrolling && (lit || !fromKeyboard))) {
      toggle(index);
      return;
    }
    closePanel(true);
    scrollByPixels(scrollTopFor(s) - window.scrollY, () => toggle(index));
  };

  panelClose.addEventListener('click', () => {
    const previous = openIndex;
    closePanel();
    if (previous >= 0) views[previous].button.focus();
  });

  document.addEventListener('pointerdown', (event) => {
    if ((openIndex < 0 && !cancelOpening) || !(event.target instanceof Element)) return;
    if (event.target.closest('#node-panel, .node')) return;
    closePanel();
  });

  window.addEventListener('scroll', () => {
    if (focusScrollTop !== null && Math.abs(window.scrollY - focusScrollTop) <= 1) focusScrollTop = null;
    if (openIndex >= 0 && Math.abs(window.scrollY - openedAtY) > 1) closePanel();
  }, { passive: true });

  // 卡片还没现身时，用户自己动手滚就是不要了；补间写的 scroll 事件分不出来源，只认手势。
  const onUserScroll = () => {
    focusScrollTop = null;
    if (cancelOpening) closePanel();
  };
  window.addEventListener('wheel', onUserScroll, { passive: true });
  window.addEventListener('touchmove', onUserScroll, { passive: true });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const previous = openIndex;
    closePanel();
    if (previous >= 0) views[previous].button.focus();
  });

  const update = () => {
    syncMilestoneEchoes();

    const height = window.innerHeight;
    // 点亮带：靠近视口中央的节点才亮起并可读。
    const litRadius = height * 0.42;

    const width = window.innerWidth;
    // 兜底夹紧：极端视口比例下仍可能有节点贴边，标签被切掉。
    // 正常情况下不触发，节点位置仍严格由曲线决定。
    const edge = 76;

    for (const view of views) {
      const projected = galaxy.project(view.s);
      const x = clamp(projected.x, edge, Math.max(edge, width - edge));
      view.button.style.transform = `translate3d(${x}px, ${projected.y}px, 0) translate(-50%, -50%)`;
      const lit = projected.onScreen && Math.abs(projected.y - height * 0.5) < litRadius;
      if (lit !== view.lit) {
        view.lit = lit;
        view.button.classList.toggle('is-lit', lit);
      }
      // 画面外的节点用透明度隐藏，不能用 visibility:hidden——那会把它们移出
      // Tab 序列并让 focus() 失效，键盘用户就再也到不了这些节点。
      view.button.classList.toggle('is-offscreen', !projected.onScreen);
    }

    const starProjection = galaxy.project(FINAL_STAR_S);
    const starX = clamp(starProjection.x, edge, Math.max(edge, width - edge));
    star.style.transform = `translate3d(${starX}px, ${starProjection.y}px, 0) translate(-50%, -50%)`;
    star.classList.toggle('is-offscreen', !starProjection.onScreen);
    star.classList.toggle('is-lit', starProjection.onScreen && Math.abs(starProjection.y - height * 0.5) < litRadius);

    if (openIndex >= 0) placePanel(openIndex);
  };

  const masks = (): ScreenMask[] => {
    // 收起动画尚未结束时继续保留局部压暗，避免卡片淡出途中背景突然跳亮。
    // 量高度阶段卡片还没定位，此时压暗会在错误的位置留一块暗斑。
    if (panel.hidden || panel.classList.contains('is-measuring')) return [];
    const rect = panel.getBoundingClientRect();
    return [
      {
        left: rect.left - 24,
        top: rect.top - 24,
        width: rect.width + 48,
        height: rect.height + 48,
        strength: 0.82,
      },
    ];
  };

  const relayout = () => {
    if (fitsStackedPanel() === useStackedPanel) return;
    // 两套版式的入场动画不同，展开着换会重播一遍，先收掉。
    closePanel(true);
    useStackedPanel = !useStackedPanel;
    applyPanelLayout();
  };

  return { update, masks, closePanel, relayout };
};

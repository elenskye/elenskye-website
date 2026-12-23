// 主页面的相机与投影。纯数学，不需要 WebGL：渲染器起不来时节点照样靠它定位。

import { PerspectiveCamera, Vector3 } from 'three';

import { CAMERA_FOV, FINAL_STAR_S, bandForViewport, bandPoint, cameraYAt } from './band';

/** 穿越峰值时相机走完到星门距离的比例。留出余量，相机不穿过星门。 */
const GATE_REACH = 0.9;

export const createSkyCamera = () => {
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 200);
  const projection = new Vector3();
  let band = bandForViewport();
  let gate = bandPoint(FINAL_STAR_S, band);

  /** 按当前窗口重定长宽比与曲线档位，和同尺寸冷启动一致。 */
  const resize = () => {
    band = bandForViewport();
    gate = bandPoint(FINAL_STAR_S, band);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
  };

  const place = (scroll: number, warp = 0, drift = { x: 0, y: 0 }) => {
    let x = drift.x;
    let y = cameraYAt(scroll) + drift.y;
    let z = 0;
    if (warp > 0) {
      // 三次缓入：起步几乎不动，末段最快，读作朝星门加速推进。
      const reach = warp * warp * warp * GATE_REACH;
      x += (gate.x - x) * reach;
      y += (gate.y - y) * reach;
      z += (gate.z - z) * reach;
    }

    camera.position.set(x, y, z);
    // 视线始终平行于 -Z：穿越是纯推进，不带转向，否则画面会甩。
    camera.lookAt(x, y, z - 1);
    camera.updateMatrixWorld();
  };

  const project = (s: number) => {
    const point = bandPoint(s, band);
    projection.set(point.x, point.y, point.z).project(camera);
    return {
      x: (projection.x * 0.5 + 0.5) * window.innerWidth,
      y: (-projection.y * 0.5 + 0.5) * window.innerHeight,
      onScreen: Math.abs(projection.x) <= 1.35 && Math.abs(projection.y) <= 1.35,
    };
  };

  return { camera, resize, place, project, band: () => band, gate: () => gate };
};

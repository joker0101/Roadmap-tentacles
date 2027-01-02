import { logEvent } from '../app-log';
import { AmbientLight, Color, DirectionalLight, GridHelper, HemisphereLight, type Material, type Mesh, type Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { countTriangles, disposeModel, loadModel, normalizeModel } from './load-model';

function lights(scene: Scene) {
  scene.add(new HemisphereLight('#dbe7ff', '#39455f', 1.0), new AmbientLight('#ffffff', 0.25));
  const key = new DirectionalLight('#ffffff', 1.7); key.position.set(3, 5, 4);
  const back = new DirectionalLight('#9db7ff', 0.7); back.position.set(-4, 2, -3);
  scene.add(key, back);
}
function frame(camera: PerspectiveCamera, size: Vector3) {
  const radius = size.length() / 2;
  const half = Math.min(camera.fov, 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) * 180 / Math.PI) * Math.PI / 360;
  const target = new Vector3(0, size.y / 2, 0);
  camera.position.copy(target).add(new Vector3(0.85, 0.5, 1).normalize().multiplyScalar(radius / Math.sin(half) * 1.12));
  camera.lookAt(target);
  return target;
}

export interface Viewer { triangles: number; reset(): void; wireframe(on: boolean): void; grid(on: boolean): void; background(color: string): void; dispose(): void }

export async function createViewer(host: HTMLElement, name: string, buffer: ArrayBuffer): Promise<Viewer> {
  const model = await loadModel(name, buffer).catch((e: unknown) => { logEvent('error', '3d', 'model-load', e); throw e; });
  let renderer: WebGLRenderer;
  let size: Vector3;
  try { size = normalizeModel(model); renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { disposeModel(model); throw e instanceof Error && /размер/.test(e.message) ? e : new Error('Браузер не смог включить 3D (WebGL). Обновите браузер или включите аппаратное ускорение.'); }
  const scene = new Scene();
  scene.background = new Color('#101a2b');
  lights(scene);
  const floor = new GridHelper(8, 32, '#54658a', '#2b3853');
  scene.add(floor, model);
  const camera = new PerspectiveCamera(42, 1, 0.01, 200);
  host.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  let raf = 0, lost = false, until = 0, dirty = true;
  // Порог смещения камеры (доля размера модели): меньше — кадр не перерисовываем.
  const threshold = size.length() * 1e-5;
  const lastPos = new Vector3();
  // Адаптивный pixelRatio: стоимость кадра (CPU-сторона render, EMA); при медленных кадрах DPR ниже, при быстрых — до максимума.
  const maxPr = Math.min(window.devicePixelRatio || 1, 2);
  let pr = maxPr, cost = 0, frames = 0, box = { w: 0, h: 0 };
  renderer.setPixelRatio(pr);
  const adapt = () => {
    const next = cost > 20 && pr > 0.75 ? Math.max(0.75, pr - 0.25) : cost < 8 && pr < maxPr ? Math.min(maxPr, pr + 0.25) : pr;
    if (next === pr) return;
    pr = next; renderer.setPixelRatio(pr);
    if (box.w && box.h) renderer.setSize(box.w, box.h, false);
    dirty = true;
  };
  // Кадры рисуются только во время движения и не рисуются в скрытой вкладке.
  const tick = () => {
    raf = 0;
    if (document.hidden || lost) return;
    const moving = controls.update();
    const moved = camera.position.distanceTo(lastPos) > threshold;
    if (dirty || moved) {
      const t0 = performance.now();
      renderer.render(scene, camera);
      cost = cost ? cost * 0.9 + (performance.now() - t0) * 0.1 : performance.now() - t0;
      lastPos.copy(camera.position); dirty = false;
      host.dataset.renders = String(Number(host.dataset.renders ?? 0) + 1); // счётчик кадров для проверок: в простое не растёт
      if (++frames % 30 === 0) adapt();
    }
    if (moving || performance.now() < until) raf = requestAnimationFrame(tick);
  };
  const draw = () => { dirty = true; until = performance.now() + 250; if (!raf && !document.hidden && !lost) raf = requestAnimationFrame(tick); };
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    box = { w, h };
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
  };
  const reset = () => { controls.target.copy(frame(camera, size)); controls.update(); draw(); };
  const onLost = (e: Event) => { e.preventDefault(); lost = true; };
  const onRestored = () => { lost = false; draw(); };
  const observer = new ResizeObserver(resize);
  controls.addEventListener('change', draw);
  document.addEventListener('visibilitychange', draw);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  resize(); reset(); observer.observe(host);
  return {
    triangles: countTriangles(model),
    reset,
    wireframe: (on) => { model.traverse((o: Object3D) => { for (const m of ([] as Material[]).concat((o as Mesh).material ?? [])) if ('wireframe' in m) (m as Material & { wireframe: boolean }).wireframe = on; }); draw(); },
    grid: (on) => { floor.visible = on; draw(); },
    background: (color) => { scene.background = new Color(color); draw(); },
    dispose: () => {
      cancelAnimationFrame(raf); observer.disconnect(); controls.dispose();
      document.removeEventListener('visibilitychange', draw);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      disposeModel(model); floor.geometry.dispose(); (floor.material as Material).dispose();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}

/** Миниатюра модели: рисуется один раз на скрытом холсте и хранится зашифрованной внутри узла. */
export async function modelThumbnail(name: string, buffer: ArrayBuffer): Promise<string> {
  const model = await loadModel(name, buffer);
  const canvas = document.createElement('canvas');
  let renderer: WebGLRenderer | null = null;
  try {
    const size = normalizeModel(model);
    renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(192, 192, false);
    const scene = new Scene();
    scene.background = new Color('#16233a'); lights(scene); scene.add(model);
    const camera = new PerspectiveCamera(42, 1, 0.01, 200);
    frame(camera, size);
    renderer.render(scene, camera);
    return canvas.toDataURL('image/webp', 0.8);
  } finally { disposeModel(model); renderer?.dispose(); renderer?.forceContextLoss(); }
}

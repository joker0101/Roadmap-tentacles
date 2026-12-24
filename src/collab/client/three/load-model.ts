import { Box3, type BufferGeometry, Color, Group, LoadingManager, type Material, Mesh, MeshStandardMaterial, type Object3D, type Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { modelFormat } from '../../model-format';

const EMPTY_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const plain = () => new MeshStandardMaterial({ color: new Color('#aebbd0'), roughness: 0.65, metalness: 0.08, side: 2 });

/** Разбирает модель из памяти. Ничего не скачивает: внешние ссылки внутри файла заменяются пустой картинкой. */
export async function loadModel(name: string, buffer: ArrayBuffer): Promise<Object3D> {
  const format = modelFormat(name);
  if (!format) throw new Error('Этот формат не поддерживается. Подойдут GLB, GLTF, OBJ, STL и FBX.');
  if (!buffer.byteLength) throw new Error('Файл пустой.');
  const manager = new LoadingManager();
  let external = false;
  manager.setURLModifier((url) => { if (/^(data|blob):/.test(url)) return url; external = true; return EMPTY_PIXEL; });
  let object: Object3D;
  try {
    if (format === 'glb' || format === 'gltf') {
      if (format === 'gltf') {
        const json = JSON.parse(new TextDecoder().decode(buffer)) as { buffers?: { uri?: string }[] };
        if (json.buffers?.some((b) => b.uri && !b.uri.startsWith('data:'))) { external = true; throw new Error('external'); }
      }
      object = (await new GLTFLoader(manager).parseAsync(buffer, '')).scene;
    } else if (format === 'obj') object = new OBJLoader(manager).parse(new TextDecoder().decode(buffer));
    else if (format === 'stl') { const geometry = new STLLoader(manager).parse(buffer); object = new Mesh(geometry, plain()); }
    else object = new FBXLoader(manager).parse(buffer, '');
  } catch (e) {
    if (external && format === 'gltf') throw new Error('Этот GLTF хранит геометрию в отдельном файле .bin. Сохраните модель как GLB — всё будет в одном файле.');
    throw new Error(`Не удалось прочитать модель ${format.toUpperCase()}. Возможно, файл повреждён.`, { cause: e });
  }
  let meshes = 0;
  object.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    // В STL нормали часто нулевые: такая модель была бы чёрной.
    if (format === 'stl' || !mesh.geometry.getAttribute('normal')) mesh.geometry.computeVertexNormals();
    if (format === 'obj') mesh.material = plain();
  });
  if (!meshes) throw new Error('В файле нет геометрии, показывать нечего.');
  const root = new Group();
  root.add(object);
  return root;
}
/** Ставит модель на сетку в центр сцены и приводит к одному размеру (наибольшая сторона = 2). */
export function normalizeModel(object: Object3D) {
  object.updateMatrixWorld(true);
  const box = new Box3().setFromObject(object);
  const size = box.getSize(new Vector3()), largest = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(largest) || largest <= 0) throw new Error('У модели нулевой размер.');
  const scale = 2 / largest, center = box.getCenter(new Vector3());
  object.scale.multiplyScalar(scale);
  object.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  object.updateMatrixWorld(true);
  return new Vector3(size.x * scale, size.y * scale, size.z * scale);
}
export function countTriangles(object: Object3D) {
  let n = 0;
  object.traverse((o) => { const g = (o as Mesh).geometry as BufferGeometry | undefined; if ((o as Mesh).isMesh && g) n += (g.index ? g.index.count : g.getAttribute('position').count) / 3; });
  return Math.round(n);
}
export function disposeModel(object: Object3D) {
  object.traverse((o) => {
    const mesh = o as Mesh;
    mesh.geometry?.dispose();
    for (const material of ([] as Material[]).concat(mesh.material ?? [])) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
      material.dispose();
    }
  });
}

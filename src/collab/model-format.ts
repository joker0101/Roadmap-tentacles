const FORMATS = ['glb', 'gltf', 'obj', 'stl', 'fbx'] as const;
export type ModelFormat = (typeof FORMATS)[number];
export function modelFormat(name: string): ModelFormat | null {
  const ext = name.toLowerCase().split('.').pop();
  return FORMATS.find((f) => f === ext) ?? null;
}

// Маленькие 3D-модели для проверок: один и тот же тетраэдр в разных форматах.
const V = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
const F = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
const text = (s) => new TextEncoder().encode(s);

export const obj = () => text(`${V.map((v) => `v ${v.join(' ')}`).join('\n')}\n${F.map((f) => `f ${f.map((i) => i + 1).join(' ')}`).join('\n')}\n`);
export function stl() {
  const out = new DataView(new ArrayBuffer(84 + 50 * F.length));
  out.setUint32(80, F.length, true);
  F.forEach((f, i) => f.forEach((v, k) => V[v].forEach((n, c) => out.setFloat32(84 + i * 50 + 12 + k * 12 + c * 4, n, true))));
  return new Uint8Array(out.buffer);
}
function gltfParts() {
  const positions = new Float32Array(V.flat()), index = new Uint16Array(F.flat());
  const bin = new Uint8Array(positions.byteLength + index.byteLength);
  bin.set(new Uint8Array(positions.buffer)); bin.set(new Uint8Array(index.buffer), positions.byteLength);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }, { buffer: 0, byteOffset: positions.byteLength, byteLength: index.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }, { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' }],
  };
  return { json, bin };
}
export function gltf() {
  const { json, bin } = gltfParts();
  json.buffers[0].uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
  return text(JSON.stringify(json));
}
export function gltfExternal() { const { json } = gltfParts(); json.buffers[0].uri = 'model.bin'; return text(JSON.stringify(json)); }
export function glb() {
  const { json, bin } = gltfParts();
  let head = JSON.stringify(json); while (head.length % 4) head += ' ';
  const j = text(head), size = 12 + 8 + j.length + 8 + bin.length, out = new Uint8Array(size), view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, size, true);
  view.setUint32(12, j.length, true); view.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  view.setUint32(20 + j.length, bin.length, true); view.setUint32(24 + j.length, 0x004e4942, true); out.set(bin, 28 + j.length);
  return out;
}
export const fbx = () => text(`; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
}
GlobalSettings:  {
	Version: 1000
	Properties70:  {
		P: "UnitScaleFactor", "double", "Number", "",1
	}
}
Objects:  {
	Geometry: 100, "Geometry::Tetra", "Mesh" {
		Vertices: *12 {
			a: ${V.flat().join(',')}
		}
		PolygonVertexIndex: *12 {
			a: ${F.map(([a, b, c]) => [a, b, -c - 1]).flat().join(',')}
		}
		GeometryVersion: 124
	}
	Model: 200, "Model::Tetra", "Mesh" {
		Version: 232
		Shading: T
		Culling: "CullingOff"
	}
}
Connections:  {
	;Model::Tetra, Model::RootNode
	C: "OO",200,0
	;Geometry::Tetra, Model::Tetra
	C: "OO",100,200
}
`);

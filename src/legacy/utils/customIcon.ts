import { CustomIconStroke } from '../types/mindmap';

export function customStrokePath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x} ${y} L ${x + .01} ${y + .01}`;
  }
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q ${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = points[points.length - 1];
  d += ` T ${last[0]} ${last[1]}`;
  return d;
}

export function cloneCustomStrokes(strokes: CustomIconStroke[]) {
  return strokes.map((stroke) => ({ ...stroke, points: stroke.points.map((p) => [p[0], p[1]] as [number, number]) }));
}

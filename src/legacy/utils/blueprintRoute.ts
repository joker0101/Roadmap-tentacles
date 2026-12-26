// 8.09 П6: чертёж — ортогональные ветки H-V-H (для вертикальных раскладок V-H-V). Без кривых: только горизонтали и вертикали.
import type { BranchRoute } from './branchGeometry';

type Pt = { x: number; y: number };

/** Полилиния из трёх отрезков; reveal (0..1) обрезает её по длине (появление ветки). */
function orthogonalPoints(x0: number, y0: number, x1: number, y1: number, route: BranchRoute): Pt[] {
  if (route === 'vertical') {
    const my = (y0 + y1) / 2;
    return [{ x: x0, y: y0 }, { x: x0, y: my }, { x: x1, y: my }, { x: x1, y: y1 }];
  }
  const mx = (x0 + x1) / 2;
  return [{ x: x0, y: y0 }, { x: mx, y: y0 }, { x: mx, y: y1 }, { x: x1, y: y1 }];
}

function clipPolyline(points: Pt[], reveal: number): Pt[] {
  if (reveal >= 1) return points;
  const lengths: number[] = [];
  for (let i = 1; i < points.length; i += 1) lengths.push(Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = lengths.reduce((a, b) => a + b, 0), target = total * Math.max(0, reveal);
  const out: Pt[] = [points[0]];
  let walked = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    const len = lengths[i];
    if (walked + len >= target) {
      const t = len === 0 ? 0 : (target - walked) / len;
      const a = points[i], b = points[i + 1];
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      return out;
    }
    walked += len;
    out.push(points[i + 1]);
  }
  return out;
}

/** SVG-путь только из команд M, H, V: без кривых и диагоналей. Пустая строка, если ветка вырождена. */
export function buildOrthogonalBranch(x0: number, y0: number, x1: number, y1: number, route: BranchRoute = 'horizontal', reveal = 1): string {
  const pts = clipPolyline(orthogonalPoints(x0, y0, x1, y1, route), reveal);
  if (pts.length < 2) return '';
  let d = `M ${round(pts[0].x)} ${round(pts[0].y)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1], next = pts[i];
    if (Math.abs(prev.x - next.x) < 0.01 && Math.abs(prev.y - next.y) < 0.01) continue;
    if (Math.abs(prev.y - next.y) < 0.01) d += ` H ${round(next.x)}`;
    else if (Math.abs(prev.x - next.x) < 0.01) d += ` V ${round(next.y)}`;
    else d += ` H ${round(next.x)} V ${round(next.y)}`; // не должно случиться: все отрезки ортогональны
  }
  return d;
}

const round = (n: number) => Math.round(n * 100) / 100;

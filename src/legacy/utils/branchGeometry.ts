type Point = { x: number; y: number };
type Cubic = [Point, Point, Point, Point];

export type BranchRoute = 'horizontal' | 'vertical' | 'elbow' | 'bus' | 'rib';

const K = .55228475;
const point = (x: number, y: number): Point => ({ x, y });
const mix = (a: Point, b: Point, t: number) => point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const delta = (a: Point, b: Point) => point(b.x - a.x, b.y - a.y);
const length = (v: Point) => Math.hypot(v.x, v.y);
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const unit = (v: Point) => { const d = length(v); return d > .00001 ? point(v.x / d, v.y / d) : point(1, 0); };
const add = (p: Point, v: Point, scale: number) => point(p.x + v.x * scale, p.y + v.y * scale);
const line = (a: Point, b: Point): Cubic => [a, mix(a, b, 1 / 3), mix(a, b, 2 / 3), b];
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => t * t * (3 - 2 * t);
const xy = (p: Point) => `${p.x.toFixed(3)} ${p.y.toFixed(3)}`;

function roundedRoute(points: Point[], radius: number) {
  const pieces: Cubic[] = [];
  let start = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1], turn = points[i], after = points[i + 1];
    const incoming = unit(delta(before, turn)), outgoing = unit(delta(turn, after));
    const r = Math.min(radius, length(delta(before, turn)) * .46, length(delta(turn, after)) * .46);
    const a = add(turn, incoming, -r), b = add(turn, outgoing, r);
    pieces.push(line(start, a), [a, add(a, incoming, K * r), add(b, outgoing, -K * r), b]);
    start = b;
  }
  pieces.push(line(start, points[points.length - 1]));
  return pieces;
}

function routeCurves(x0: number, y0: number, x1: number, y1: number, route: BranchRoute): Cubic[] {
  const dx = x1 - x0, dy = y1 - y0;
  const start = point(x0, y0), end = point(x1, y1);
  if (route === 'rib') {
    const lead = unit(delta(start, end));
    const reach = Math.min(42, Math.hypot(dx, dy) * .32);
    return [[start, add(start, lead, reach), point(x1 - Math.sign(dx || 1) * reach, y1), end]];
  }
  if (route === 'bus' && Math.abs(dx) > 17 && Math.abs(dy) > 28) {
    const aisleY = y0 + Math.sign(dy) * Math.min(19, Math.abs(dy) * .31);
    const railX = x1 - Math.sign(dx) * 13;
    return roundedRoute([start, point(x0, aisleY), point(railX, aisleY), point(railX, y1), end], 11);
  }
  if (route === 'elbow' || route === 'bus') {
    const sy = Math.sign(dy || 1), sx = Math.sign(dx || 1);
    const corner = Math.min(32, Math.abs(dx) * .78, Math.abs(dy) * .70);
    if (corner < .1) return [line(start, end)];
    const a = point(x0, y1 - sy * corner), b = point(x0 + sx * corner, y1);
    return [line(start, a), [a, point(a.x, a.y + sy * corner * K), point(b.x - sx * corner * K, b.y), b], line(b, end)];
  }

  const vertical = route === 'vertical';
  const forward = vertical ? dy : dx;
  const side = vertical ? dx : dy;
  const u = Math.abs(forward), v = Math.abs(side);
  const a = Math.sign(forward) || 1, b = Math.sign(side) || 1;
  const world = (p: Point) => vertical ? point(x0 + p.y * b, y0 + p.x * a) : point(x0 + p.x * a, y0 + p.y * b);

  // Nearly straight (along axis): clean smooth line without any midpoint bend.
  if (v < .5 && u >= 6) return [line(start, end)];

  // Nearly perpendicular (child sits almost directly above/below parent):
  // keep both ends tangent to the horizontal bar so the ribbon exits flush.
  if (u < 6) {
    const lead = Math.max(16, v * .32);
    const c1 = vertical ? point(x0, y0 + a * lead) : point(x0 + a * lead, y0);
    const c2 = vertical ? point(x1, y1 - a * lead) : point(x1 - a * lead, y1);
    return [[start, c1, c2, end]];
  }

  // Shallow & medium branches (v <= u * 1.15): ONE smooth S-shaped cubic Bezier.
  // Previously, two 90-degree arcs forced a vertical tangent right at the midpoint
  // even when v was tiny (e.g. v = 8, u = 200), causing the curvature radius to drop
  // below the ribbon thickness and folding the tentacle into a sharp knot.
  if (v <= u * 1.15) {
    const handle = u * .46;
    const piece: Cubic = [point(0, 0), point(handle, 0), point(u - handle, v), point(u, v)];
    return [piece.map(world) as Cubic];
  }

  // Steep branches (v > u * 1.15): two generous tangent arcs joined by a clean
  // straight vertical stem. Here bend = u * 0.5 is always large, so offset curves
  // never self-intersect.
  const mid = u / 2;
  const bend = Math.min(v / 2, u * .52);
  const from = point(mid, bend), to = point(mid, v - bend);
  const pieces: Cubic[] = [
    [point(0, 0), point(mid * K, 0), point(mid, bend * (1 - K)), from],
    line(from, to),
    [to, point(mid, v - bend * (1 - K)), point(u - mid * K, v), point(u, v)],
  ];
  return pieces.map((piece) => piece.map(world) as Cubic);
}

interface Sample { p: Point; tangent: Point; arc: number }

function sampleCurve(segments: Cubic[]): Sample[] {
  const raw: Point[] = [];
  for (const [a, b, c, d] of segments) {
    const guide = length(delta(a, b)) + length(delta(b, c)) + length(delta(c, d));
    if (guide < .001) continue;
    const steps = Math.max(10, Math.min(40, Math.ceil(guide / 10)));
    for (let i = raw.length ? 1 : 0; i <= steps; i++) {
      const t = i / steps;
      const ab = mix(a, b, t), bc = mix(b, c, t), cd = mix(c, d, t);
      const f = mix(ab, bc, t), g = mix(bc, cd, t);
      const p = mix(f, g, t);
      if (!raw.length || length(delta(raw[raw.length - 1], p)) > .35) {
        raw.push(p);
      }
    }
  }
  if (raw.length < 2) return [];
  // Ensure the exact endpoint is preserved
  const lastSeg = segments[segments.length - 1];
  const exactEnd = lastSeg[3];
  if (length(delta(raw[raw.length - 1], exactEnd)) > .05) raw.push(exactEnd);

  const samples: Sample[] = [];
  let arc = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) arc += length(delta(raw[i - 1], raw[i]));
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(raw.length - 1, i + 1)];
    samples.push({ p: raw[i], tangent: unit(delta(prev, next)), arc });
  }
  // Exact analytical start & end tangents from the first/last non-degenerate segment
  const firstSeg = segments.find(([a, b, c, d]) => length(delta(a, b)) + length(delta(b, c)) + length(delta(c, d)) > .001);
  if (firstSeg) {
    const t0 = delta(firstSeg[0], firstSeg[1]);
    if (length(t0) > .001) samples[0].tangent = unit(t0);
  }
  const endSeg = [...segments].reverse().find(([a, b, c, d]) => length(delta(a, b)) + length(delta(b, c)) + length(delta(c, d)) > .001);
  if (endSeg) {
    const t1 = delta(endSeg[2], endSeg[3]);
    if (length(t1) > .001) samples[samples.length - 1].tangent = unit(t1);
  }
  return samples;
}

function sampleTentacle(x0: number, y0: number, x1: number, y1: number, route: BranchRoute, reveal: number, phase: number, amplitudeOverride?: number) {
  const all = sampleCurve(routeCurves(x0, y0, x1, y1, route));
  if (all.length < 2 || reveal <= .001) return [];
  const total = all[all.length - 1].arc;
  if (total < .001) return [];
  const reach = clamp(reveal) * total;
  const gap = Math.hypot(x1 - x0, y1 - y0);
  // Keep wave curvature gentle enough that the ribbon edges can never fold over.
  const maxSafeAmp = Math.min(11, gap * .06, total * .045);
  const amplitude = Math.min(amplitudeOverride ?? Math.min(11, Math.max(0, gap - 64) * .055), maxSafeAmp);
  const wave = phase ? amplitude : 0;
  const points: Array<Sample & { t: number }> = [];
  const push = (p: Point, tangent: Point, arc: number) => {
    const t = arc / total;
    const envelope = Math.sin(Math.PI * t) ** 2;
    points.push({ p: add(p, point(-tangent.y, tangent.x), wave * envelope * Math.sin(2.1 * Math.PI * t - phase)), tangent, arc, t });
  };
  for (let i = 0; i < all.length; i++) {
    const sample = all[i];
    if (sample.arc > reach && i > 0) {
      const prev = all[i - 1];
      if (reach > prev.arc + .00001) {
        const t = (reach - prev.arc) / (sample.arc - prev.arc);
        push(mix(prev.p, sample.p, t), unit(mix(prev.tangent, sample.tangent, t)), reach);
      }
      break;
    }
    push(sample.p, sample.tangent, sample.arc);
  }
  if (wave && points.length > 2) {
    // Recompute smooth tangents after wave displacement
    for (let i = 1; i < points.length - (reveal >= 1 ? 1 : 0); i++) {
      points[i].tangent = unit(delta(points[i - 1].p, points[Math.min(i + 1, points.length - 1)].p));
    }
  }
  return points;
}

/**
 * Prevent offset-curve cusps/loops: if a ribbon's inner edge steps backwards
 * relative to the centerline tangent at a tight bend, clamp it forward smoothly.
 */
function sanitizeOutline(edge: Point[], centers: Array<{ tangent: Point }>): Point[] {
  if (edge.length < 3) return edge;
  const out: Point[] = [edge[0]];
  for (let i = 1; i < edge.length; i++) {
    const prev = out[out.length - 1];
    const cur = edge[i];
    const seg = delta(prev, cur);
    const forward = dot(seg, centers[i].tangent);
    if (forward <= .05 && i < edge.length - 1) {
      // Skip/collapse self-intersecting cusp point
      continue;
    }
    out.push(cur);
  }
  return out;
}

function spline(points: Point[], first: Point, last: Point) {
  let result = '';
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const dist = length(delta(a, b));
    if (dist < .001) continue;
    const incoming = i === 0 ? first : unit(delta(points[i - 1], b));
    const outgoing = i + 2 === points.length ? last : unit(delta(a, points[i + 2]));
    const reach = dist / 3;
    result += ` C ${xy(add(a, incoming, reach))} ${xy(add(b, outgoing, -reach))} ${xy(b)}`;
  }
  return result;
}

function roundCap(p: Point, tangent: Point, normal: Point, radius: number) {
  const a = add(p, normal, radius), b = add(p, normal, -radius), mid = add(p, tangent, radius);
  return ` C ${xy(add(a, tangent, K * radius))} ${xy(add(mid, normal, K * radius))} ${xy(mid)} C ${xy(add(mid, normal, -K * radius))} ${xy(add(b, tangent, K * radius))} ${xy(b)}`;
}

export function buildSmoothBranchLine(x0: number, y0: number, x1: number, y1: number, phase = 0, reveal = 1, amplitudeOverride?: number, route: BranchRoute = 'horizontal') {
  const samples = sampleTentacle(x0, y0, x1, y1, route, reveal, phase, amplitudeOverride);
  if (samples.length < 2) return '';
  return `M ${xy(samples[0].p)}${spline(samples.map(({ p }) => p), samples[0].tangent, samples[samples.length - 1].tangent)}`;
}

export function buildTaperedBranchPath(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, phase = 0, reveal = 1, amplitudeOverride?: number, route: BranchRoute | boolean = 'horizontal', _join = 0) {
  const samples = sampleTentacle(x0, y0, x1, y1, route === true ? 'rib' : route || 'horizontal', reveal, phase, amplitudeOverride);
  if (samples.length < 2) return '';
  const first = samples[0], last = samples[samples.length - 1];
  const rawTop: Point[] = [], rawBottom: Point[] = [];
  const fade = ease(clamp(reveal / .09));
  // Slightly slimmer than the parent underline so the ribbon never protrudes.
  const startRadius = r0 * .92;
  let lastRadius = 0;
  for (const { p, tangent, t } of samples) {
    const base = startRadius + (r1 - startRadius) * ease(t);
    lastRadius = base * fade;
    const n = point(-tangent.y, tangent.x);
    rawTop.push(add(p, n, lastRadius));
    rawBottom.push(add(p, n, -lastRadius));
  }
  const top = sanitizeOutline(rawTop, samples);
  const bottom = sanitizeOutline(rawBottom, samples);
  const backwards = (v: Point) => point(-v.x, -v.y);
  // Flat (butt) start: the ribbon begins flush inside the parent's underline bar.
  return `M ${xy(top[0])}${spline(top, first.tangent, last.tangent)}${roundCap(last.p, last.tangent, point(-last.tangent.y, last.tangent.x), lastRadius)}${spline(bottom.reverse(), backwards(last.tangent), backwards(first.tangent))} L ${xy(top[0])} Z`;
}

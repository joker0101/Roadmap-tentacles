import { useEffect, useRef } from 'react';

const COLORS = ['#818cf8', '#6366f1', '#22d3ee', '#67e8f9', '#34d399', '#6ee7b7'];
const LIFE = 1800;

function star(g: CanvasRenderingContext2D, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * .44 : r; g.lineTo(Math.cos(a) * k, Math.sin(a) * k); }
  g.closePath(); g.fill();
}

/** Салют из центра карты: проект дошёл до 100%. Один запуск на один переход, дальше холст убирается сам. */
export function Confetti({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Точка вылета берётся один раз: сдвиг карты во время салюта его не перезапускает.
  const from = useRef({ x, y });
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const canvas = ref.current, g = canvas?.getContext('2d');
    if (!canvas || !g) { done.current(); return; }
    const { x, y } = from.current;
    const w = window.innerWidth, h = window.innerHeight, ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * ratio; canvas.height = h * ratio;
    // «Меньше движения» в системе: звёздочки проявляются и гаснут на месте.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bits = Array.from({ length: calm ? 36 : w < 700 ? 80 : 130 }, (_, i) => {
      const angle = Math.random() * Math.PI * 2, speed = 220 + Math.random() * 520;
      return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 160, size: 3.5 + Math.random() * 6, spin: (Math.random() - .5) * 9, turn: Math.random() * 6, color: COLORS[i % COLORS.length], life: .7 + Math.random() * .3, star: i % 4 !== 0 };
    });
    let frame = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const p = (now - start) / LIFE, t = (now - start) / 1000;
      g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
      if (p >= 1) { done.current(); return; }
      for (const b of bits) {
        const own = p / b.life;
        if (own >= 1) continue;
        // Воздух тормозит разлёт, затем звёздочка падает.
        const k = calm ? .28 : (1 - Math.exp(-2.6 * t)) / 2.6;
        g.save();
        g.translate(x + b.vx * k, y + b.vy * k + (calm ? 0 : 190 * t * t));
        g.rotate(b.turn + (calm ? 0 : b.spin * t));
        g.globalAlpha = calm ? Math.sin(Math.PI * own) : own < .65 ? 1 : (1 - own) / .35;
        g.fillStyle = b.color;
        if (b.star) star(g, b.size); else g.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
        g.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} data-testid="confetti" aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] h-full w-full" />;
}

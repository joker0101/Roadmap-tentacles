import React, { useEffect, useId, useRef } from 'react';

/**
 * Фирменный логотип ТЕНТАКЛИ (осьминог на тёмно-фиолетовой плашке с неоновым свечением).
 * `size` задаёт точные SVG-атрибуты width/height (критично при вложении SVG-в-SVG в центре карты).
 * При `interactive` щупальца плавно покачиваются, а зрачки и тельце следят за курсором.
 */
export const TentaclesLogo: React.FC<{
  className?: string;
  size?: number;
  title?: boolean;
  interactive?: boolean;
  /** Убирает тёмную квадратную подложку — для крупного логотипа на стартовом экране. */
  bare?: boolean;
}> = ({
  className = 'w-8 h-8',
  size = 48,
  title = false,
  interactive = false,
  bare = false,
}) => {
  const id = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const pupilsRef = useRef<SVGGElement>(null);
  const bodyRef = useRef<SVGGElement>(null);

  useEffect(() => {
    if (!interactive) return;
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let target = { x: 0, y: 0 };
    let current = { x: 0, y: 0 };
    let raf = 0;

    const onMove = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.45;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const d = Math.hypot(dx, dy) || 1;
      const intensity = Math.min(1, d / 260);
      target = { x: (dx / d) * intensity, y: (dy / d) * intensity };
    };

    const onLeave = () => {
      target = { x: 0, y: 0 };
    };

    const tick = (now: number) => {
      // Gentle idle drift so the creature feels alive even without cursor movement
      const t = now / 1000;
      const idleX = Math.sin(t * 0.9) * 0.12;
      const idleY = Math.cos(t * 0.7) * 0.1;
      const aimX = target.x + idleX;
      const aimY = target.y + idleY;

      // Smooth lerp
      current.x += (aimX - current.x) * 0.085;
      current.y += (aimY - current.y) * 0.085;

      const pupils = pupilsRef.current;
      const body = bodyRef.current;

      if (pupils) {
        const px = current.x * 1.9;
        const py = current.y * 1.9;
        pupils.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);
      }

      if (body) {
        const bx = current.x * 2.4;
        const by = current.y * 1.7;
        const rot = current.x * 5.5;
        // Base position is translate(4.8 4.2) scale(.8)
        body.setAttribute(
          'transform',
          `translate(${(4.8 + bx).toFixed(2)} ${(4.2 + by).toFixed(2)}) rotate(${rot.toFixed(2)} 24 24) scale(.8)`
        );
      }

      raf = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    raf = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [interactive]);

  const sway = (delay: number): React.CSSProperties | undefined =>
    interactive
      ? { transformBox: 'fill-box', transformOrigin: 'center top', animation: `tl-sway 3.2s ease-in-out ${delay}s infinite` }
      : undefined;

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={bare ? '2 3 44 43' : '0 0 48 48'}
      width={size}
      height={size}
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title ? 'ТЕНТАКЛИ' : undefined}
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0e1a2b" />
          <stop offset="1" stopColor="#1b1433" />
        </linearGradient>
        <linearGradient id={`${id}-head`} x1="10" y1="4" x2="38" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset=".55" stopColor="#818cf8" />
          <stop offset="1" stopColor="#c084fc" />
        </linearGradient>
        <linearGradient id={`${id}-limb`} x1="0" y1="20" x2="0" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="42%" r="55%">
          <stop offset="0" stopColor="#c4b5fd" stopOpacity=".45" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-glow2`} cx="35%" cy="35%" r="35%">
          <stop offset="0" stopColor="#67e8f9" stopOpacity=".35" />
          <stop offset="1" stopColor="#67e8f9" stopOpacity="0" />
        </radialGradient>
      </defs>
      {!bare && (
        <>
          <rect width="48" height="48" rx="11" fill={`url(#${id}-bg)`} />
          <circle cx="24" cy="22" r="21" fill={`url(#${id}-glow)`} />
          <circle cx="18" cy="16" r="10" fill={`url(#${id}-glow2)`} />
        </>
      )}

      <g ref={bodyRef} transform="translate(4.8 4.2) scale(.8)">
        <g stroke={`url(#${id}-limb)`} strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path style={sway(0)} d="M17 28 C12 33 9 38 6 45" />
          <path style={sway(0.35)} d="M20 30 C18 36 16 40 14 46" />
          <path style={sway(0.7)} d="M24 31 C24 37 24 41 24 46" />
          <path style={sway(1.05)} d="M28 30 C30 36 32 40 34 46" />
          <path style={sway(1.4)} d="M31 28 C36 33 39 38 42 45" />
          <path style={sway(1.75)} d="M14 26 C9 26 5 30 3 35" />
          <path style={sway(2.1)} d="M34 26 C39 26 43 30 45 35" />
        </g>
        <g style={interactive ? { animation: 'tl-bob 4.0s ease-in-out infinite' } : undefined}>
          <path
            d="M24 4 C35 4 40 12 40 21 C40 27 36 31 33 33 C31 34.4 27.5 34 24 34 C20.5 34 17 34.4 15 33 C12 31 8 27 8 21 C8 12 13 4 24 4 Z"
            fill={`url(#${id}-head)`}
          />
          <path d="M13.5 12.5 C16 8.5 19 7 23 6.6" stroke="#fff" strokeOpacity=".35" strokeWidth="1.6" strokeLinecap="round" />
          <ellipse cx="18.2" cy="20.5" rx="3.1" ry="3.7" fill="#0b1020" />
          <ellipse cx="29.8" cy="20.5" rx="3.1" ry="3.7" fill="#0b1020" />
          <g ref={pupilsRef}>
            <circle cx="19.2" cy="19.4" r="1.1" fill="#e0f2fe" />
            <circle cx="30.8" cy="19.4" r="1.1" fill="#e0f2fe" />
          </g>
          {/* subtle cheeks/blush for liveliness */}
          <ellipse cx="13.5" cy="24.5" rx="2.2" ry="1.2" fill="#f9a8d4" fillOpacity="0.18" />
          <ellipse cx="34.5" cy="24.5" rx="2.2" ry="1.2" fill="#f9a8d4" fillOpacity="0.18" />
        </g>
      </g>
    </svg>
  );
};

export const EuropaLogo = TentaclesLogo;

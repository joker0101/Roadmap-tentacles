'use client';

import { useId } from 'react';
import { AVATAR_LIBRARY, AVATAR_MASCOTS, type AvatarMascot } from '../protocol';

interface AvatarProps {
  id?: string | null;
  name: string;
  color?: string;
  avatar?: string | null;
  size?: number;
  ring?: string;
  className?: string;
  title?: string;
}

function initials(name: string) {
  return name.trim().split(/\s+/u).slice(0, 2).map((p) => Array.from(p)[0] ?? '').join('').toUpperCase() || '?';
}

/** Hand-drawn octopus mascot on a gradient badge — one per accessory. */
function Mascot({ spec, label, size, className, style }: { spec: AvatarMascot; label: string; size: number; className?: string; style?: React.CSSProperties }) {
  const gid = useId().replace(/:/g, '');
  const ink = '#0b1420';
  const tentacles = [16, 23, 31, 39, 46];
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={`inline-block shrink-0 select-none ${className ?? ''}`}
      style={{ ...style, borderRadius: '50%', display: 'block' }}
    >
      <title>{label}</title>
      <defs>
        <linearGradient id={`bg${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={spec.from} />
          <stop offset="100%" stopColor={spec.to} />
        </linearGradient>
        <linearGradient id={`body${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".96" />
          <stop offset="100%" stopColor="#dbeafe" stopOpacity=".92" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#bg${gid})`} />
      <circle cx="32" cy="32" r="32" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="1.5" />
      {/* tentacles */}
      <g fill="none" stroke={`url(#body${gid})`} strokeWidth="5" strokeLinecap="round">
        {tentacles.map((x, i) => (
          <path key={x} d={`M${x} 40 C ${x - 3} 47, ${x + 3} 51, ${x + (i % 2 ? 3 : -3)} 57`} />
        ))}
      </g>
      {/* head */}
      <path
        d="M32 12 C45 12 52 20 52 29 C52 35 48.5 39.5 44 42 C42 43 40 43.6 38 43.8 L26 43.8 C24 43.6 22 43 20 42 C15.5 39.5 12 35 12 29 C12 20 19 12 32 12 Z"
        fill={`url(#body${gid})`}
        stroke="rgba(11,20,32,.18)"
        strokeWidth="1.2"
      />
      {/* eyes */}
      <ellipse cx="25.5" cy="28.5" rx="4.4" ry="5" fill="#0b1420" />
      <ellipse cx="38.5" cy="28.5" rx="4.4" ry="5" fill="#0b1420" />
      <circle cx="27" cy="26.8" r="1.6" fill="#ffffff" />
      <circle cx="40" cy="26.8" r="1.6" fill="#ffffff" />
      {/* smile */}
      <path d="M28 36.5 Q32 39.5 36 36.5" fill="none" stroke="#0b1420" strokeWidth="1.8" strokeLinecap="round" opacity=".75" />

      {spec.accessory === 'crown' && (
        <path d="M20 15 L24 8 L28 13 L32 6 L36 13 L40 8 L44 15 Z" fill="#fde047" stroke="#b45309" strokeWidth="1.2" strokeLinejoin="round" />
      )}
      {spec.accessory === 'headphones' && (
        <g stroke="#0b1420" strokeWidth="3" fill="none" strokeLinecap="round">
          <path d="M15 27 A17 17 0 0 1 49 27" />
          <rect x="10" y="25" width="8" height="13" rx="4" fill="#0b1420" stroke="none" />
          <rect x="46" y="25" width="8" height="13" rx="4" fill="#0b1420" stroke="none" />
        </g>
      )}
      {spec.accessory === 'glasses' && (
        <g stroke="#0b1420" strokeWidth="2.4" fill="rgba(255,255,255,.35)">
          <circle cx="25.5" cy="28.5" r="7" />
          <circle cx="38.5" cy="28.5" r="7" />
          <path d="M32.5 28.5 H31.5" fill="none" />
        </g>
      )}
      {spec.accessory === 'bow' && (
        <g fill="#fb7185" stroke="#9f1239" strokeWidth="1.2">
          <path d="M40 13 L50 8 L50 20 Z" />
          <path d="M40 13 L31 8 L31 20 Z" />
          <circle cx="40.5" cy="14" r="3" />
        </g>
      )}
      {spec.accessory === 'horns' && (
        <g fill="#f97316" stroke="#7c2d12" strokeWidth="1.2" strokeLinejoin="round">
          <path d="M16 20 L11 8 L23 14 Z" />
          <path d="M48 20 L53 8 L41 14 Z" />
        </g>
      )}
      {spec.accessory === 'flower' && (
        <g>
          {[[46, 12], [52, 17], [51, 24], [44, 24], [41, 17]].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" fill="#fda4af" stroke="#be123c" strokeWidth="1" />
          ))}
          <circle cx="46.5" cy="18" r="3.4" fill="#fde047" stroke="#b45309" strokeWidth="1" />
        </g>
      )}
      {spec.accessory === 'cap' && (
        <g>
          <path d="M14 22 A18 15 0 0 1 50 22 Z" fill="#38bdf8" stroke="#075985" strokeWidth="1.2" />
          <path d="M46 21 L60 24 L60 28 L46 26 Z" fill="#0ea5e9" stroke="#075985" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="32" cy="10" r="3" fill="#fde047" stroke="#b45309" strokeWidth="1" />
        </g>
      )}
      {spec.accessory === 'mustache' && (
        <path d="M23 37 Q28 42 32 38 Q36 42 41 37 Q36 45 32 41 Q28 45 23 37 Z" fill="#78350f" opacity=".9" />
      )}
      {spec.accessory === 'scarf' && (
        <path d="M17 41 Q32 48 47 41 L47 47 Q32 54 17 47 Z" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1.2" />
      )}
    </svg>
  );
}

/** Round avatar: uploaded picture, a drawn mascot, a picture from the library, or initials. */
export function Avatar({ id, name, color = '#818cf8', avatar, size = 28, ring, className = '', title }: AvatarProps) {
  const style = { width: size, height: size, minWidth: size, borderRadius: '50%', boxShadow: ring ? `0 0 0 2px ${ring}` : undefined } as React.CSSProperties;
  const label = title ?? name;

  if (avatar?.startsWith('img:') && id) {
    return (
      <img
        src={`/api/board/avatars/${id}?v=${avatar.slice(4)}`}
        alt={label}
        title={label}
        className={`rounded-full object-cover ${className}`}
        style={{ width: size, height: size, minWidth: size, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
        draggable={false}
      />
    );
  }

  if (avatar?.startsWith('mascot:')) {
    const spec = AVATAR_MASCOTS.find((m) => `mascot:${m.id}` === avatar);
    if (spec) return <Mascot spec={spec} label={label} size={size} className={className} style={{ boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }} />;
  }

  const lib = avatar?.startsWith('lib:') ? AVATAR_LIBRARY.find((a) => `lib:${a.id}` === avatar) : undefined;
  if (lib) {
    return (
      <span
        title={label}
        aria-label={label}
        role="img"
        className={`inline-flex shrink-0 select-none items-center justify-center ${className}`}
        style={{ ...style, background: `linear-gradient(135deg, ${lib.from}, ${lib.to})`, fontSize: size * 0.54, lineHeight: 1 }}
      >
        {lib.emoji}
      </span>
    );
  }

  return (
    <span
      title={label}
      aria-label={label}
      role="img"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold text-slate-950 ${className}`}
      style={{ ...style, background: color, fontSize: Math.max(9, size * 0.38) }}
    >
      {initials(name)}
    </span>
  );
}

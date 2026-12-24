import React from 'react';
import { NODE_STATUS_META, NodeStatus } from '../types/mindmap';

interface StatusGlyphProps {
  status: NodeStatus;
  isDark: boolean;
  size?: number;
}

export const StatusGlyph: React.FC<StatusGlyphProps> = ({
  status,
  isDark,
  size = 14,
}) => {
  const meta = NODE_STATUS_META[status];
  const color = isDark ? meta.colorDark : meta.colorLight;

  if (status === 'done') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill={color} />
        <path
          d="M5 8.2L7 10.2L11.2 5.8"
          stroke={isDark ? '#0b1420' : '#ffffff'}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (status === 'in_progress') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M2.7 8H13.3M8.2 2.9L13.3 8L8.2 13.1" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (status === 'blocked') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.6" />
        <path d="M8 4.8V8.6" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.2" r="1" fill={color} />
      </svg>
    );
  }

  if (status === 'todo') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="5.8" stroke={color} strokeWidth="1.6" strokeOpacity="0.9" />
      </svg>
    );
  }

  // none (regular branch)
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.4" strokeDasharray="2.2 2.2" />
    </svg>
  );
};

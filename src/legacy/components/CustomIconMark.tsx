import { CustomIcon } from '../types/mindmap';
import { customStrokePath } from '../utils/customIcon';

export function CustomIconMark({ icon, size = 16 }: { icon: CustomIcon; size?: number }) {
  return <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" className="shrink-0">{icon.strokes.map((stroke, i) => <path key={i} d={customStrokePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}</svg>;
}
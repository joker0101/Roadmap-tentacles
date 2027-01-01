/** 8.2.7 §3: SVG-иконка из ИИ. Строка уже прошла очистку (svg-icon.ts), здесь только размер. */
export function sizedSvg(svg: string, size: number) {
  return svg.replace('width="24" height="24"', `width="${size}" height="${size}"`);
}

export function SvgIconImage({ svg, size }: { svg: string; size: number }) {
  return <span aria-hidden="true" className="inline-block shrink-0" style={{ width: size, height: size, lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: sizedSvg(svg, size) }} />;
}

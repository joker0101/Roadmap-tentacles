/** Одна страница PDF с картинкой JPEG. Пишется на устройстве, без библиотек. Размеры в пунктах. */
export function jpegToPdf(jpeg: Uint8Array<ArrayBuffer>, pxW: number, pxH: number): Blob {
  const landscape = pxW >= pxH, page = landscape ? [841.89, 595.28] : [595.28, 841.89], margin = 24;
  const k = Math.min((page[0] - margin * 2) / pxW, (page[1] - margin * 2) / pxH), w = pxW * k, h = pxH * k;
  const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((page[0] - w) / 2).toFixed(2)} ${((page[1] - h) / 2).toFixed(2)} cm /I Do Q`;
  const text = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], offsets: number[] = [];
  let size = 0;
  const put = (v: string | Uint8Array<ArrayBuffer>) => { const b = typeof v === 'string' ? text.encode(v) : v; parts.push(b); size += b.length; };
  const obj = (body: string, stream?: Uint8Array<ArrayBuffer> | string) => {
    offsets.push(size); put(`${offsets.length} 0 obj\n${body}\n`);
    if (stream !== undefined) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj('<< /Type /Catalog /Pages 2 0 R >>');
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.join(' ')}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
  obj(`<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(`<< /Length ${draw.length} >>`, draw);
  const xref = size;
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

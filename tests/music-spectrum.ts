// Спектральные измерения для офлайн-рендера музыки (только тесты, не часть приложения).
// Радикс-2 FFT, окно Ханна, усреднение по кадрам. Возвращает центроид и долю энергии выше порогов.
export interface SpectrumStats { centroidHz: number; aboveFrac3k: number; aboveFrac6k: number }

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar; im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar; im[i + k] += ai;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export function spectrum(x: Float32Array | Float64Array, sr: number): SpectrumStats {
  const N = 8192;
  const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const mag = new Float64Array(N / 2);
  for (let start = 0; start + N <= x.length; start += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i += 1) re[i] = x[start + i] * hann[i];
    fft(re, im);
    for (let k = 0; k < N / 2; k += 1) mag[k] += re[k] * re[k] + im[k] * im[k];
  }
  let total = 0, weighted = 0, above3 = 0, above6 = 0;
  for (let k = 1; k < N / 2; k += 1) {
    const f = (k * sr) / N;
    total += mag[k];
    weighted += mag[k] * f;
    if (f >= 3000) above3 += mag[k];
    if (f >= 6000) above6 += mag[k];
  }
  return { centroidHz: weighted / Math.max(1e-12, total), aboveFrac3k: above3 / Math.max(1e-12, total), aboveFrac6k: above6 / Math.max(1e-12, total) };
}

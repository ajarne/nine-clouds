/** Draws the title into a small mask: R is the soft coverage, G a wide falloff around it. */
export function titleMask(w = 512, h = 256): { data: Uint8Array; w: number; h: number } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const size = h * 0.455;
  g.font = `400 ${size}px 'Bagel Fat One', 'Arial Black', sans-serif`;
  g.fillText('NINE', w / 2, h * 0.455);
  g.fillText('CLOUDS', w / 2, h * 0.865);
  const px = g.getImageData(0, 0, w, h).data;
  const cover = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) cover[(h - 1 - y) * w + x] = px[(y * w + x) * 4 + 3]! / 255;
  }
  const soft = blur(blur(cover, w, h, 3), w, h, 3);
  const wide = blur(blur(cover, w, h, 11), w, h, 11);
  const data = new Uint8Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    data[i * 2] = Math.round(soft[i]! * 255);
    data[i * 2 + 1] = Math.round(Math.min(1, wide[i]! * 1.6) * 255);
  }
  return { data, w, h };
}

function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (a: Float32Array, n: number, lines: number, step: number, next: number): Float32Array => {
    const out = new Float32Array(a.length);
    const k = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const base = l * next;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[base + Math.max(0, Math.min(n - 1, i)) * step]!;
      for (let i = 0; i < n; i++) {
        out[base + i * step] = sum * k;
        sum += a[base + Math.min(n - 1, i + r + 1) * step]! - a[base + Math.max(0, i - r) * step]!;
      }
    }
    return out;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

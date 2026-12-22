/**
 * QR codes after ISO/IEC 18004: byte mode, error correction level M (15 % of the code may be
 * unreadable), versions 1 to 15, which is up to 412 characters. The unit tests read the result back
 * with somebody else's decoder.
 */

/** Per version, from 1: error correction codewords in each block, and number of blocks. */
export const EC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
export const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const LEVEL_M = 0;

export const sizeOf = (version: number): number => version * 4 + 17;

/** Centres of the small alignment squares, along one side. */
function alignments(version: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((sizeOf(version) - 13) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => sizeOf(version) - 7 - (n - 2 - i) * step)];
}

/** How many codewords fit, data and error correction together. */
export function codewords(version: number): number {
  const n = version > 1 ? Math.floor(version / 7) + 2 : 0;
  let modules = (16 * version + 128) * version + 64;
  if (n) modules -= (25 * n - 10) * n - 55;
  if (version >= 7) modules -= 36;
  return modules >> 3;
}

const dataWords = (version: number): number => codewords(version) - EC[version - 1]! * BLOCKS[version - 1]!;

/* Arithmetic in GF(256) with the polynomial the standard uses. */
export function times(a: number, b: number): number {
  let r = 0;
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >> 7) * 0x11d);
    if ((b >> i) & 1) r ^= a;
  }
  return r;
}

function generator(degree: number): number[] {
  const g = new Array<number>(degree).fill(0);
  g[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) g[j] = times(g[j]!, root) ^ (g[j + 1] ?? 0);
    root = times(root, 2);
  }
  return g;
}

function remainder(data: number[], g: number[]): number[] {
  const r = new Array<number>(g.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift()!;
    r.push(0);
    g.forEach((c, i) => (r[i]! ^= times(c, f)));
  }
  return r;
}

function wrap(text: string): { version: number; words: number[] } {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  const lengthBits = (): number => (version < 10 ? 8 : 16);
  while (version <= 15 && 4 + lengthBits() + bytes.length * 8 > dataWords(version) * 8) version++;
  if (version > 15) throw new Error('Too long for this QR encoder');
  const bits: number[] = [];
  const put = (v: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, lengthBits());
  for (const b of bytes) put(b, 8);
  const room = dataWords(version) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < room; pad ^= 0xfd) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((v, b) => v * 2 + b, 0));

  const blocks = BLOCKS[version - 1]!;
  const ec = EC[version - 1]!;
  const total = codewords(version);
  const short = blocks - (total % blocks);
  const shortData = Math.floor(total / blocks) - ec;
  const g = generator(ec);
  const parts: number[][] = [];
  const checks: number[][] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const n = shortData + (i < short ? 0 : 1);
    parts.push(data.slice(at, at + n));
    checks.push(remainder(parts[i]!, g));
    at += n;
  }
  const words: number[] = [];
  for (let k = 0; k <= shortData; k++) for (const p of parts) if (k < p.length) words.push(p[k]!);
  for (let k = 0; k < ec; k++) for (const c of checks) words.push(c[k]!);
  return { version, words };
}

export const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Everything in a code that does not depend on what it says. */
export interface Frame {
  n: number;
  /** Rows of modules, true = dark. */
  dark: boolean[][];
  /** Modules that carry no data. */
  fixed: boolean[][];
  /** Where a module of the frame has to be dark or light, for whoever looks for a code in a picture. */
  marks: Array<{ x: number; y: number; on: boolean }>;
}

export function frameOf(version: number): Frame {
  const n = sizeOf(version);
  const dark = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean): void => {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    dark[y]![x] = on;
    fixed[y]![x] = true;
  };

  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
  }
  const spots = alignments(version);
  const far = spots.length - 1;
  spots.forEach((y, i) =>
    spots.forEach((x, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === far) || (i === far && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  if (version >= 7) {
    let r = version;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1f25);
    const bits = (version << 12) | r;
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, ((bits >> i) & 1) === 1);
      set(b, a, ((bits >> i) & 1) === 1);
    }
  }
  const marks: Frame['marks'] = [];
  fixed.forEach((row, y) => row.forEach((yes, x) => yes && marks.push({ x, y, on: dark[y]![x]! })));
  for (const [x, y] of formatSpots(n).flat()) set(x, y, false);
  set(8, n - 8, true);
  return { n, dark, fixed, marks };
}

/** The 15 bits that name the mask, lowest first. They are written twice. */
export function formatSpots(n: number): Array<Array<[number, number]>> {
  const one: Array<[number, number]> = [];
  const two: Array<[number, number]> = [];
  for (let i = 0; i < 15; i++) {
    one.push(i < 6 ? [8, i] : i === 6 ? [8, 7] : i === 7 ? [8, 8] : i === 8 ? [7, 8] : [14 - i, 8]);
    two.push(i < 8 ? [n - 1 - i, 8] : [8, n - 15 + i]);
  }
  return [one, two];
}

export function formatBits(mask: number): number {
  const data = (LEVEL_M << 3) | mask;
  let r = data;
  for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
  return ((data << 10) | r) ^ 0x5412;
}

/** Data runs up and down in columns two modules wide, from the lower right corner. */
export function* path({ n, fixed }: Frame): Generator<[number, number]> {
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) {
      const y = ((right + 1) & 2) === 0 ? n - 1 - v : v;
      for (const x of [right, right - 1]) if (!fixed[y]![x]) yield [x, y];
    }
  }
}

/** Rows of modules, true = dark. Without the quiet zone. */
export function qr(text: string): boolean[][] {
  const { version, words } = wrap(text);
  const frame = frameOf(version);
  const { n, dark, fixed } = frame;
  const format = (mask: number): void => {
    const bits = formatBits(mask);
    for (const copy of formatSpots(n)) copy.forEach(([x, y], i) => (dark[y]![x] = ((bits >> i) & 1) === 1));
  };
  let k = 0;
  for (const [x, y] of path(frame)) {
    if (k >= words.length * 8) break;
    dark[y]![x] = ((words[k >> 3]! >> (7 - (k & 7))) & 1) === 1;
    k++;
  }

  const flip = (mask: number): void => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y]![x] && MASKS[mask]!(x, y)) dark[y]![x] = !dark[y]![x];
  };
  let best = 0;
  let least = Infinity;
  for (let m = 0; m < 8; m++) {
    flip(m);
    format(m);
    const p = penalty(dark);
    if (p < least) {
      least = p;
      best = m;
    }
    flip(m);
  }
  flip(best);
  format(best);
  return dark;
}

/** How confusing a pattern is for a camera: long runs, blocks, false corners, too much of one colour. */
function penalty(a: boolean[][]): number {
  const n = a.length;
  let p = 0;
  let count = 0;
  const line = (at: (i: number) => boolean): void => {
    let run = 0;
    let s = '';
    for (let i = 0; i < n; i++) {
      run = i > 0 && at(i) === at(i - 1) ? run + 1 : 1;
      if (run === 5) p += 3;
      else if (run > 5) p++;
      s += at(i) ? '1' : '0';
    }
    for (let i = s.indexOf('1011101'); i >= 0; i = s.indexOf('1011101', i + 1)) {
      if (s.slice(Math.max(0, i - 4), i) === '0000' || s.slice(i + 7, i + 11) === '0000') p += 40;
    }
  };
  for (let y = 0; y < n; y++) {
    line((i) => a[y]![i]!);
    line((i) => a[i]![y]!);
    for (let x = 0; x < n; x++) {
      if (a[y]![x]) count++;
      if (x && y && a[y]![x] === a[y]![x - 1] && a[y]![x] === a[y - 1]![x] && a[y]![x] === a[y - 1]![x - 1]) p += 3;
    }
  }
  return p + Math.floor(Math.abs((count * 20) / (n * n) - 10)) * 10;
}

/** The code as a picture: ink on paper, with the quiet zone a camera needs. */
export function qrSvg(text: string): string {
  const m = qr(text);
  const n = m.length + 8;
  let d = '';
  m.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let w = 1;
      while (row[x + w]) w++;
      d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`;
      x += w;
    }
  });
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path d="${d}"/></svg>`;
}

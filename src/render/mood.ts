/** Time of day. It is a night flight home: night, twilight, dawn, morning. Every colour follows it. */

export type RGB = [number, number, number];

export interface Mood {
  /** Cloud sea far below: shadow, body and lit crest. */
  seaDeep: RGB;
  seaBody: RGB;
  seaCrest: RGB;
  /** Glow that spills in from the side of the sun or moon. */
  glow: RGB;
  glowAt: [number, number];
  /** Key light on islands, gliders and clouds. Direction in view space: right, up, towards us. */
  sun: RGB;
  sunDir: RGB;
  ambTop: RGB;
  ambLow: RGB;
  haze: RGB;
  /** Which of the three baked lights falls on the cloud sea. */
  weights: RGB;
}

function lin(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hex(h: string, gain = 1): RGB {
  const n = parseInt(h.slice(1), 16);
  return [lin(((n >> 16) & 255) / 255) * gain, lin(((n >> 8) & 255) / 255) * gain, lin((n & 255) / 255) * gain];
}

function unit(x: number, y: number, z: number): RGB {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

const FIRST_LIGHT: Mood = {
  seaDeep: hex('#2c1d52'),
  seaBody: hex('#6f4a92'),
  seaCrest: hex('#f2a39a'),
  glow: hex('#ff9478', 0.46),
  glowAt: [1.06, 0.3],
  sun: hex('#ffb996', 2.0),
  sunDir: unit(0.8, -0.12, 0.5),
  ambTop: hex('#a39ade', 1.0),
  ambLow: hex('#574893', 0.9),
  haze: hex('#6a4a90'),
  weights: [1, 0, 0],
};

const NIGHT: Mood = {
  seaDeep: hex('#0b1538'),
  seaBody: hex('#1f3a70'),
  seaCrest: hex('#6f96cf'),
  glow: hex('#4a78c8', 0.24),
  glowAt: [0.45, 1.1],
  sun: hex('#c2d8ff', 1.35),
  sunDir: unit(-0.35, 0.66, 0.66),
  ambTop: hex('#5070b8', 0.8),
  ambLow: hex('#1e2f68', 0.85),
  haze: hex('#22407a'),
  weights: [0, 1, 0],
};

const DAWN: Mood = {
  seaDeep: hex('#243870'),
  seaBody: hex('#5a6fb0'),
  seaCrest: hex('#e8b49c'),
  glow: hex('#ffb07a', 0.46),
  glowAt: [1.08, 0.55],
  sun: hex('#ffd2a6', 2.3),
  sunDir: unit(0.8, 0.34, 0.48),
  ambTop: hex('#9ca2e4', 0.95),
  ambLow: hex('#5a5096', 0.85),
  haze: hex('#7f86bc'),
  weights: [0, 0, 1],
};

/** Sunrise over the cloud they land on. */
const HOME: Mood = {
  seaDeep: hex('#35508f'),
  seaBody: hex('#7c8fc8'),
  seaCrest: hex('#ffd9b4'),
  glow: hex('#ffc27a', 0.6),
  glowAt: [0.18, 1.12],
  sun: hex('#ffdcb0', 2.3),
  sunDir: unit(0.35, 0.8, 0.5),
  ambTop: hex('#a9b4ee', 1.0),
  ambLow: hex('#6f74c0', 0.9),
  haze: hex('#8d9bd0'),
  weights: [0, 1, 0],
};

const KEYS: Mood[] = [NIGHT, FIRST_LIGHT, DAWN, HOME];

function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** t: 0 night, 1 twilight, 2 dawn, 3 morning at home. */
export function moodAt(t: number): Mood {
  const c = Math.max(0, Math.min(3, t));
  const i = Math.min(2, Math.floor(c));
  let k = c - i;
  k = k * k * (3 - 2 * k);
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const dir = mixRGB(a.sunDir, b.sunDir, k);
  return {
    seaDeep: mixRGB(a.seaDeep, b.seaDeep, k),
    seaBody: mixRGB(a.seaBody, b.seaBody, k),
    seaCrest: mixRGB(a.seaCrest, b.seaCrest, k),
    glow: mixRGB(a.glow, b.glow, k),
    glowAt: [a.glowAt[0] + (b.glowAt[0] - a.glowAt[0]) * k, a.glowAt[1] + (b.glowAt[1] - a.glowAt[1]) * k],
    sun: mixRGB(a.sun, b.sun, k),
    sunDir: unit(dir[0], dir[1], dir[2]),
    ambTop: mixRGB(a.ambTop, b.ambTop, k),
    ambLow: mixRGB(a.ambLow, b.ambLow, k),
    haze: mixRGB(a.haze, b.haze, k),
    weights: mixRGB(a.weights, b.weights, k),
  };
}

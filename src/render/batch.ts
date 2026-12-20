import { padded } from './gl.ts';
import type { RGB } from './mood.ts';

export const SPRITE_FLOATS = 12;

export const GLOW = 0;
export const DISC = 1;
export const RING = 2;
export const ARC = 3;
export const TRAIL = 4;
export const DASH = 5;
export const SHADE = 6;

/** Collects soft shapes into one vertex array. Reused every frame; never grows past its cap. */
export class Batch {
  readonly data: Float32Array;
  count = 0;
  readonly cap: number;

  constructor(quads: number) {
    this.cap = quads * 6;
    this.data = padded(this.cap, SPRITE_FLOATS);
  }

  clear(): void {
    this.count = 0;
  }

  private v(x: number, y: number, u: number, w: number, c: RGB, a: number, kind: number, p: number, q: number, s: number): void {
    let o = this.count++ * SPRITE_FLOATS;
    const d = this.data;
    d[o++] = x;
    d[o++] = y;
    d[o++] = u;
    d[o++] = w;
    d[o++] = c[0];
    d[o++] = c[1];
    d[o++] = c[2];
    d[o++] = a;
    d[o++] = kind;
    d[o++] = p;
    d[o++] = q;
    d[o] = s;
  }

  /**
   * A square sprite. `over` = 1 covers what is behind it, 0 adds light. For DASH the last
   * argument is the phase of the dashes instead.
   */
  put(kind: number, x: number, y: number, r: number, c: RGB, a: number, width = 0, amount = 0, over = 1): void {
    if (a <= 0.002 || this.count + 6 > this.cap) return;
    this.v(x - r, y - r, -1, 1, c, a, kind, width, amount, over);
    this.v(x + r, y - r, 1, 1, c, a, kind, width, amount, over);
    this.v(x + r, y + r, 1, -1, c, a, kind, width, amount, over);
    this.v(x - r, y - r, -1, 1, c, a, kind, width, amount, over);
    this.v(x + r, y + r, 1, -1, c, a, kind, width, amount, over);
    this.v(x - r, y + r, -1, -1, c, a, kind, width, amount, over);
  }

  /** One piece of a ribbon from (x0,y0) to (x1,y1) with its half widths along the normals. */
  ribbon(
    x0: number,
    y0: number,
    nx0: number,
    ny0: number,
    w0: number,
    a0: number,
    x1: number,
    y1: number,
    nx1: number,
    ny1: number,
    w1: number,
    a1: number,
    c: RGB,
    over: number,
  ): void {
    if (this.count + 6 > this.cap) return;
    const ax = x0 + nx0 * w0;
    const ay = y0 + ny0 * w0;
    const bx = x0 - nx0 * w0;
    const by = y0 - ny0 * w0;
    const cx = x1 + nx1 * w1;
    const cy = y1 + ny1 * w1;
    const dx = x1 - nx1 * w1;
    const dy = y1 - ny1 * w1;
    this.v(ax, ay, 0, 1, c, a0, TRAIL, 0, 0, over);
    this.v(bx, by, 0, -1, c, a0, TRAIL, 0, 0, over);
    this.v(cx, cy, 0, 1, c, a1, TRAIL, 0, 0, over);
    this.v(bx, by, 0, -1, c, a0, TRAIL, 0, 0, over);
    this.v(dx, dy, 0, -1, c, a1, TRAIL, 0, 0, over);
    this.v(cx, cy, 0, 1, c, a1, TRAIL, 0, 0, over);
  }
}

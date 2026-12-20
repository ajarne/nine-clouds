import { BOARD_H, BOARD_W } from '../sim/rules.ts';

/** Maps board units to pixels. Tall screens get the board turned so that the squad flies upwards. */
export class View {
  width = 1;
  height = 1;
  camX = BOARD_W / 2;
  camY = BOARD_H / 2;
  zoom = 1;
  turned = false;
  /** Part of the screen (0..1) the board is fitted into. */
  safe = { x: 0, y: 0, w: 1, h: 1 };
  scale = 1;
  /** Units that fit on screen, useful for culling. */
  spanX = BOARD_W;
  spanY = BOARD_H;
  readonly world = new Float32Array(9);
  readonly inv = new Float32Array(9);
  readonly unit = new Float32Array(2);

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
  }

  update(): void {
    const w = this.safe.w * this.width;
    const h = this.safe.h * this.height;
    this.turned = w < h * 0.86;
    const fit = this.turned ? Math.min(w / BOARD_H, h / BOARD_W) : Math.min(w / BOARD_W, h / BOARD_H);
    const s = (this.scale = fit * this.zoom);
    const cx = (this.safe.x + this.safe.w / 2) * this.width;
    const cy = (this.safe.y + this.safe.h / 2) * this.height;
    const kx = 2 / this.width;
    const ky = 2 / this.height;
    const m = this.world;
    const i = this.inv;
    if (this.turned) {
      /* px = cx + (y - camY) s,  py = cy - (x - camX) s */
      m.set([0, s * ky, 0, s * kx, 0, 0, (cx - this.camY * s) * kx - 1, 1 - (cy + this.camX * s) * ky, 1]);
      i.set([0, 1 / (s * kx), 0, 1 / (s * ky), 0, 0, 0, 0, 1]);
      i[6] = -m[7]! / (s * ky);
      i[7] = -m[6]! / (s * kx);
      this.spanX = this.height / s;
      this.spanY = this.width / s;
    } else {
      m.set([s * kx, 0, 0, 0, -s * ky, 0, (cx - this.camX * s) * kx - 1, 1 - (cy - this.camY * s) * ky, 1]);
      i.set([1 / (s * kx), 0, 0, 0, -1 / (s * ky), 0, 0, 0, 1]);
      i[6] = -m[6]! / (s * kx);
      i[7] = m[7]! / (s * ky);
      this.spanX = this.width / s;
      this.spanY = this.height / s;
    }
    this.unit[0] = s * kx;
    this.unit[1] = s * ky;
  }

  /** Pixel (from the top left) to board units. */
  toWorld(px: number, py: number): [number, number] {
    const cx = (px / this.width) * 2 - 1;
    const cy = 1 - (py / this.height) * 2;
    const i = this.inv;
    return [i[0]! * cx + i[3]! * cy + i[6]!, i[1]! * cx + i[4]! * cy + i[7]!];
  }

  toScreen(x: number, y: number): [number, number] {
    const m = this.world;
    const cx = m[0]! * x + m[3]! * y + m[6]!;
    const cy = m[1]! * x + m[4]! * y + m[7]!;
    return [((cx + 1) / 2) * this.width, ((1 - cy) / 2) * this.height];
  }

  /** A board direction as it appears on screen: x right, y up. */
  local(dx: number, dy: number): [number, number] {
    return this.turned ? [dy, dx] : [dx, -dy];
  }
}

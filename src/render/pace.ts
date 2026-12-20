import { QUALITY, type Renderer } from './renderer.ts';

/** No graphics card at all: the processor draws, and no level is anywhere near smooth. */
export const noCard = (card: string): boolean => /swiftshader|llvmpipe|basic render/i.test(card);

/** A first guess from the name of the graphics card, so that the very first seconds are smooth too. */
export function firstLevel(card: string): number {
  if (noCard(card)) return 2;
  if (/\b(rtx|gtx 1[06-9]\d\d|rx [5-9]\d{3}|arc)\b|apple m\d+ (pro|max|ultra)/i.test(card)) return 4;
  if (/intel|adreno|mali|powervr|videocore/i.test(card)) return 2;
  return 3;
}

/**
 * Keeps the frame rate up by trading resolution of light and clouds. Steps down quickly, climbs
 * back slowly and remembers levels that did not hold, so it settles instead of oscillating.
 */
export class Pace {
  level: number;
  /** Called when the level changes, so that the canvas can be resized with it. */
  onLevel: () => void = () => {};
  private readonly r: Renderer;
  private readonly fixed: boolean;
  private slow = 0;
  private fine = 0;
  /** Lowest level that has failed so far; we stay below it. */
  private ceiling = QUALITY.length - 1;
  private sinceDrop = 0;
  /** 60 frames a second are the promise, also on a 144 Hz screen. */
  private readonly budget = 1000 / 60;

  /**
   * The right start for this machine, `lower` levels down for a window that is less important.
   * Where the processor has to draw, the picture stays as it is: if it cannot be smooth, it should
   * at least look right.
   */
  static start(r: Renderer, pinned: number | null, lower = 0): Pace {
    const card = r.card;
    return new Pace(r, pinned ?? (noCard(card) ? 2 : null), Math.max(0, firstLevel(card) - lower));
  }

  /** The same pace for a renderer that had to be built again. */
  again(r: Renderer): Pace {
    return new Pace(r, this.fixed ? this.level : null, this.level);
  }

  /** `level` pins the quality; otherwise it starts at `first` and adapts. */
  constructor(r: Renderer, level: number | null, first = 3) {
    this.r = r;
    this.fixed = level !== null;
    this.level = level ?? first;
    r.quality = QUALITY[this.level]!;
  }

  /** Feed the time between two frames, in milliseconds. */
  frame(ms: number): void {
    if (this.fixed || ms > 250) return;
    if (ms > this.budget * 1.28) this.slow += ms;
    else this.slow = Math.max(0, this.slow - ms * 0.6);
    this.fine = ms < this.budget * 1.1 ? this.fine + ms : 0;
    this.sinceDrop += ms;
    if (this.slow > 700 && this.level > 0) {
      this.ceiling = this.level;
      this.sinceDrop = 0;
      this.set(this.level - 1);
    } else if (this.fine > 20000 && this.level < Math.min(3, this.ceiling - 1)) {
      this.set(this.level + 1);
    }
    /* Perhaps it was only a passing hiccup: every ten minutes one more level gets a second chance. */
    if (this.sinceDrop > 600000 && this.ceiling < QUALITY.length - 1) {
      this.ceiling++;
      this.sinceDrop = 0;
    }
  }

  /** Canvas pixels per CSS pixel at this level. */
  get ratio(): number {
    const q = this.r.quality;
    return Math.min(q.pixelRatio, devicePixelRatio || 1, Math.sqrt((q.megapixels * 1e6) / (innerWidth * innerHeight)));
  }

  private set(level: number): void {
    this.level = level;
    this.r.quality = QUALITY[level]!;
    this.slow = 0;
    this.fine = 0;
    this.onLevel();
  }
}

import type { Tap } from '../sim/run.ts';

/**
 * Talks to the board window on the second screen. No server and no network: a BroadcastChannel,
 * and where a browser refuses one (some do for file:// pages) the windows message each other
 * directly, because one of them opened the other.
 *
 * A live flight costs a few bytes. The board runs the same simulation and only needs to know which
 * sky is flown, which clouds were tapped at which tick, and how far the pilot's clock is.
 */
export interface Rival {
  name: string;
  taps: readonly Tap[];
}

export type Message =
  | { t: 'hello' }
  | { t: 'start'; sky: string; flight: string; rival: Rival | null }
  | { t: 'tap'; flight: string; tap: Tap; nth: number }
  | { t: 'clock'; flight: string; tick: number; rate: number }
  | { t: 'end'; flight: string; tick: number }
  | { t: 'board'; sky: string; me: string | null }
  | { t: 'idle'; sky: string }
  /** From the board, every other second: it is there, it has the camera, and this is how the camera does. */
  | { t: 'here'; camera: string }
  /** To the board: use the next camera. */
  | { t: 'lens' }
  /** From the board: a flight from the queue is on it now. */
  | { t: 'landed' };

const NAME = 'nine-clouds/live';

export class Bus {
  private readonly ch: BroadcastChannel | null;
  private readonly peers = new Set<Window>();
  private readonly fns = new Set<(m: Message) => void>();

  constructor() {
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(NAME);
      ch.onmessage = (e) => {
        this.heard = true;
        this.take(e.data as Message);
      };
    } catch {
      ch = null;
    }
    this.ch = ch;
    if (window.opener) this.peers.add(window.opener as Window);
    addEventListener('message', (e) => {
      const d = e.data as { nine?: Message } | null;
      if (!d || typeof d !== 'object' || !d.nine) return;
      if (e.origin !== location.origin && e.origin !== 'null') return;
      if (e.source && e.source !== window) this.peers.add(e.source as Window);
      if (!this.heard) this.take(d.nine);
    });
  }

  /** True once the channel itself has delivered something; then direct messages are duplicates. */
  private heard = false;

  private take(m: Message): void {
    for (const f of this.fns) f(m);
  }

  listen(fn: (m: Message) => void): void {
    this.fns.add(fn);
  }

  link(w: Window | null): void {
    if (w) this.peers.add(w);
  }

  send(m: Message): void {
    this.ch?.postMessage(m);
    for (const w of this.peers) {
      if (w.closed) this.peers.delete(w);
      else {
        try {
          w.postMessage({ nine: m }, location.origin === 'null' ? '*' : location.origin);
        } catch {
          this.peers.delete(w);
        }
      }
    }
  }
}

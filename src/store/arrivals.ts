import { idOf } from '../sim/daily.ts';
import { replay } from '../sim/run.ts';
import type { Sky } from '../sim/sky.ts';
import { isClean } from './names.ts';
import { readPass } from './share.ts';
import type { Flight, Store } from './store.ts';

/**
 * Somebody from the queue has flown on their own phone and holds the code up to the camera. The booth
 * flies those taps again and writes down what comes out, so a code cannot claim more than it has flown.
 */
export type Arrival =
  /** On the board now. */
  | { kind: 'new'; flight: Flight; place: number }
  /** The same taps are on the board already. */
  | { kind: 'known'; flight: Flight; place: number }
  /** Flown through a sky that is not the one on this board. */
  | { kind: 'elsewhere' }
  /** An invitation, or a flight without a single cloud. */
  | { kind: 'blank' };

/** Null for a code that has nothing to do with this game. */
export function arrive(text: string, sky: Sky, store: Pick<Store, 'twin' | 'placeOf' | 'add'>, now = Date.now()): Arrival | null {
  const s = readPass(text);
  if (!s) return null;
  if (!s.taps.length) return { kind: 'blank' };
  if (idOf(s.sky) !== sky.id) return { kind: 'elsewhere' };
  const run = replay(sky.field, s.taps);
  if (!run.taps.length) return { kind: 'blank' };
  const twin = store.twin(sky.id, run.taps);
  if (twin) return { kind: 'known', flight: twin, place: store.placeOf(sky.id, twin.score + 1) };
  const r = run.score();
  const name = s.name.trim() && isClean(s.name) ? s.name.trim() : 'A visitor';
  const flight: Flight = {
    id: `phone-${now.toString(36)}-${run.hash().toString(36)}`,
    at: now,
    sky: sky.id,
    name,
    score: r.total,
    home: r.home,
    used: r.used,
    linings: r.linings + r.triples,
    taps: run.taps.slice(),
    phone: true,
  };
  const place = store.placeOf(sky.id, r.total);
  void store.add(flight);
  return { kind: 'new', flight, place };
}

import type { Tap } from '../sim/run.ts';

/**
 * The booth's memory. One machine, no network.
 *
 * Every flight is written twice: to localStorage, which is immediate and tells other windows, and to
 * IndexedDB with strict durability, which is flushed to disk before the write is confirmed. On start
 * the two are merged by flight id, so a crash, a pulled plug or a wiped localStorage loses nothing
 * that was confirmed.
 */

export interface Flight {
  id: string;
  /** Finish time, epoch milliseconds. */
  at: number;
  /** Which sky: index into the table, and the event day it belongs to. */
  sky: string;
  name: string;
  score: number;
  home: number;
  used: number;
  linings: number;
  taps: Tap[];
  /** Flown on a visitor's own phone and handed in through the camera. */
  phone?: boolean;
}

export interface Settings {
  sound: number;
  /** Sky override chosen by the booth crew; empty = sky of the day. */
  sky: string;
  /** Smallest cloud that earns a prize; 0 = no prizes. */
  prizeFrom: number;
  prizeText: string;
  /** Flight the crew has marked as the one to beat, e.g. a pro who came by. */
  pin: string;
  /** Public address of the game, for the code that pilots take home. Empty = where this copy comes from. */
  home: string;
  /** The queue flies on its phones and hands in at a camera. Empty = no camera, 'on' or the id of one. */
  camera: string;
}

export const DEFAULTS: Settings = {
  sound: 0.8,
  sky: '',
  prizeFrom: 0,
  prizeText: 'Show this to the booth crew',
  pin: '',
  home: '',
  camera: '',
};

const KEY = 'nine-clouds/flights/v1';
const SET = 'nine-clouds/settings/v1';
const DB = 'nine-clouds';
const KEEP = 4000;

function readLocal(): Flight[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Flight[]) : [];
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch {
    return [];
  }
}

function valid(f: Flight): boolean {
  return !!f && typeof f.id === 'string' && typeof f.score === 'number' && Array.isArray(f.taps) && typeof f.name === 'string';
}

export class Store {
  flights: Flight[] = readLocal();
  settings: Settings = { ...DEFAULTS };
  private db: IDBDatabase | null = null;
  private readonly listeners = new Set<() => void>();
  readonly ready: Promise<void>;

  constructor() {
    this.readSettings();
    this.sort();
    addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === SET || e.key === null) this.reload();
    });
    this.ready = this.open();
  }

  private readSettings(): void {
    try {
      this.settings = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(SET) ?? '{}') as Partial<Settings>) };
    } catch {
      /* Broken settings fall back to the defaults. */
    }
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const f of this.listeners) f();
  }

  private sort(): void {
    this.flights.sort((a, b) => b.score - a.score || a.at - b.at);
  }

  /** Picks up what another window has written. */
  reload(): void {
    this.readSettings();
    this.flights = readLocal();
    this.sort();
    this.emit();
  }

  private async open(): Promise<void> {
    if (!('indexedDB' in globalThis)) return;
    try {
      this.db = await new Promise<IDBDatabase>((ok, no) => {
        const q = indexedDB.open(DB, 1);
        q.onupgradeneeded = () => q.result.createObjectStore('flights', { keyPath: 'id' });
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      const kept = await new Promise<Flight[]>((ok, no) => {
        const q = this.db!.transaction('flights').objectStore('flights').getAll();
        q.onsuccess = () => ok(q.result as Flight[]);
        q.onerror = () => no(q.error);
      });
      const have = new Set(this.flights.map((f) => f.id));
      const missing = kept.filter((f) => valid(f) && !have.has(f.id));
      if (missing.length) {
        this.flights.push(...missing);
        this.sort();
        this.writeLocal();
        this.emit();
      }
    } catch {
      this.db = null;
    }
  }

  private writeLocal(): void {
    if (this.flights.length > KEEP) this.flights.length = KEEP;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.flights));
    } catch {
      /* Storage full or blocked: the list in memory still drives the board. */
    }
  }

  /** Resolves once the flight is safely on disk (or at least in localStorage). */
  async add(f: Flight): Promise<void> {
    this.flights.push(f);
    this.sort();
    this.writeLocal();
    this.emit();
    await this.ready;
    if (!this.db) return;
    await new Promise<void>((ok) => {
      const tx = this.db!.transaction('flights', 'readwrite', { durability: 'strict' });
      tx.objectStore('flights').put(f);
      tx.oncomplete = () => ok();
      tx.onerror = () => ok();
      tx.onabort = () => ok();
    });
  }

  async remove(id: string): Promise<void> {
    this.flights = this.flights.filter((f) => f.id !== id);
    this.writeLocal();
    this.emit();
    await this.ready;
    if (this.db) {
      await new Promise<void>((ok) => {
        const tx = this.db!.transaction('flights', 'readwrite', { durability: 'strict' });
        tx.objectStore('flights').delete(id);
        tx.oncomplete = tx.onerror = tx.onabort = () => ok();
      });
    }
  }

  async clear(): Promise<void> {
    this.flights = [];
    this.writeLocal();
    this.emit();
    await this.ready;
    if (this.db) {
      await new Promise<void>((ok) => {
        const tx = this.db!.transaction('flights', 'readwrite', { durability: 'strict' });
        tx.objectStore('flights').clear();
        tx.oncomplete = tx.onerror = tx.onabort = () => ok();
      });
    }
  }

  saveSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem(SET, JSON.stringify(this.settings));
    } catch {
      /* Not persisted, still active. */
    }
  }

  /** Best flights through one sky, best first. */
  top(sky: string, n: number): Flight[] {
    const out: Flight[] = [];
    for (const f of this.flights) {
      if (f.sky === sky) out.push(f);
      if (out.length === n) break;
    }
    return out;
  }

  /** 1-based place a score would take in a sky. Ties go to whoever was first. */
  placeOf(sky: string, score: number): number {
    let n = 1;
    for (const f of this.flights) if (f.sky === sky && f.score >= score) n++;
    return n;
  }

  /** The flight to beat, if the crew has picked one and it belongs to this sky. */
  pinned(sky: string): Flight | null {
    const id = this.settings.pin;
    return id ? (this.flights.find((f) => f.id === id && f.sky === sky) ?? null) : null;
  }

  /** The same flight, whoever has signed it: the same taps at the same moments. */
  twin(sky: string, taps: readonly Tap[]): Flight | null {
    const same = (a: readonly Tap[]): boolean => a.length === taps.length && a.every((t, i) => t.tick === taps[i]!.tick && t.x === taps[i]!.x && t.y === taps[i]!.y);
    return this.flights.find((f) => f.sky === sky && same(f.taps)) ?? null;
  }

  count(sky: string): number {
    let n = 0;
    for (const f of this.flights) if (f.sky === sky) n++;
    return n;
  }

  csv(): string {
    const q = (s: string | number): string => `"${String(s).replace(/"/g, '""')}"`;
    const rows = this.flights.map((f) =>
      [new Date(f.at).toISOString(), f.sky, f.name, f.score, f.home, f.used, f.linings, f.phone ? 'phone' : 'booth'].map(q).join(','),
    );
    return ['time,sky,callsign,score,gliders home,clouds used,silver linings,flown on', ...rows].join('\r\n');
  }
}

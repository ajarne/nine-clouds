import { SKIES } from './skies.ts';
import { makeSky, type Sky } from './sky.ts';

const MOODS = ['Amber', 'Quiet', 'Velvet', 'Silver', 'Paper', 'Coral', 'Distant', 'Early', 'Lunar', 'Copper', 'Gentle', 'Hidden'] as const;
const FORMS = ['Cirrus', 'Stratus', 'Cumulus', 'Nimbus', 'Altocumulus', 'Haze', 'Squall', 'Mistral', 'Zephyr', 'Halo', 'Anvil'] as const;

/** Days since 1 January 2026 on the local calendar: the booth's clock decides, not UTC. */
export function dayNumber(d = new Date()): number {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / 86400000);
}

export function skyIndexOfDay(day = dayNumber()): number {
  const n = SKIES.length;
  return ((day % n) + n) % n;
}

export function skyName(index: number): string {
  return `${MOODS[index % MOODS.length]} ${FORMS[index % FORMS.length]}`;
}

/** Sky ids look like "s17": the row in the table. */
export function skyById(id: string): Sky {
  const i = Number(id.slice(1));
  const row = SKIES[Number.isInteger(i) && i >= 0 && i < SKIES.length ? i : 0]!;
  return makeSky(id, [row[0], row[1], row[2]]);
}

export function idOf(index: number): string {
  return `s${index}`;
}

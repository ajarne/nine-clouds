import { Rng } from '../sim/math.ts';

export const NAME_MAX = 14;

const FIRST = [
  'Quiet', 'Paper', 'Amber', 'Swift', 'North', 'Velvet', 'Silver', 'Early', 'Lucky', 'Distant',
  'Copper', 'Gentle', 'Hidden', 'Little', 'Bright', 'Hazy', 'Solo', 'Windy', 'Brave', 'Lunar',
  'Coral', 'Polar', 'Misty', 'Nimble', 'Golden', 'Sly', 'Rapid', 'Cosy', 'Blue', 'Ninth',
] as const;
const SECOND = [
  'Heron', 'Kite', 'Wren', 'Swift', 'Moth', 'Finch', 'Comet', 'Robin', 'Crane', 'Gull',
  'Otter', 'Fox', 'Falcon', 'Lark', 'Plover', 'Raven', 'Tern', 'Martin', 'Owl', 'Stork',
  'Cirrus', 'Drifter', 'Pilot', 'Puffin', 'Egret', 'Petrel', 'Osprey', 'Magpie', 'Zephyr', 'Gale',
] as const;

/** A ready-made callsign, so that nobody has to type to get on the board. */
export function callsign(seed: number): string {
  const rng = new Rng(seed);
  for (let i = 0; i < 40; i++) {
    const a = rng.pick(FIRST);
    const b = rng.pick(SECOND);
    const name = `${a} ${b}`;
    if (a !== (b as string) && name.length <= NAME_MAX) return name;
  }
  return 'Paper Kite';
}

/*
 * Word filter. The lists are ROT13 so that the source stays readable in public. `ANY` is refused
 * anywhere in the name, `WORD` only as a word of its own, which keeps Scunthorpe, Cassandra and
 * Dickens on the board.
 */
const rot = (s: string): string =>
  s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));
const ANY = rot([
  'shpx sipx cuhpx shpxre zbgureshpx phag avttre avttn snttbg juber ovgpu fyhg chffl qvyqb',
  'cravf intvan cbeab unaqwbo oybjwbo jnaxre uvgyre fvrturvy ergneq crqbcuvy cnrqb encvfg xxx',
  'zbyrfg chgnva nefpuybpu uherafbua svpxra svpxre fpuynzcr fcnfg pnoeba znevpba fhvpvq',
  'xvyylbhefrys xvxr puvax genaal wrexbss phzfubg wvmm fpebghz grfgvpyr nffubyr qhzonff wnpxnff',
  'onfgneq jvpufre sbgmr xhejn cvmqn oylng pnmmb fgebamb inssnaphyb',
].join(' ')).split(' ');
const WORD = rot([
  'nff nefr nany nahf phz pbpx qvpx cbba shx snt sntt gheqf gvgf gvg frk encr encre encvat cvff',
  'fuvg fpurvffr cbea kkk cbbs qlxr wnc fcvp fcvpx ubzb avt phagf pbaqbz obyybpxf ubr penc ff',
  'vfvf xlf pbba chgn zreqr ovpu fhxn pyvg anmv anmvf artre gjng svpx',
].join(' ')).split(' ');

/** Towns that did nothing wrong. */
const PLACES = /scunthorpe|penistone|clitheroe/g;

const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', $: 's', '7': 't', '+': 't', '8': 'b', '9': 'g',
};

function plain(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0-9!|@$+]/g, (c) => LEET[c] ?? c);
}

export function isClean(name: string): boolean {
  const p = plain(name);
  const tight = p.replace(/[^a-z]/g, '').replace(PLACES, '');
  const squeezed = tight.replace(/(.)\1+/g, '$1');
  for (const w of ANY) if (tight.includes(w) || squeezed.includes(w)) return false;
  const words = p.split(/[^a-z]+/).filter(Boolean);
  for (const w of WORD) {
    if (words.includes(w) || tight === w || squeezed === w) return false;
    /* Spelled out with gaps: "a s s". */
    if (words.length >= w.length && words.every((x) => x.length === 1) && tight.includes(w)) return false;
  }
  return true;
}

/** Trims to what fits on the board and drops characters that are not letters, digits or simple marks. */
export function tidy(name: string): string {
  return name
    .replace(/[^\p{L}\p{N} .\-_']/gu, '')
    .replace(/\s+/g, ' ')
    .trimStart()
    .slice(0, NAME_MAX);
}

/** Every number that decides how the game plays. Distances are board units (a board is 1600 x 900). */

export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

export const BOARD_W = 1600;
export const BOARD_H = 900;
export const BOARDS = 3;

/* Squad: five gliders in a V. */
export const SQUAD = 5;
export const FORM_BACK = [0, 34, 34, 68, 68] as const;
export const FORM_SIDE = [0, -31, 31, -60, 60] as const;
export const SPEED = [112, 120, 128] as const;
export const LEAD_IN = 150;
/**
 * A flight begins this many seconds before the first light reaches the squad, in every sky. The path
 * before that is empty and is skipped.
 */
export const OPENING = 3.4;
/** The sky slides into place while the squad leaves the title. Until it rests nobody can aim, so taps do not count. */
export const SETTLE_TIME = 0.9;
/** Last leg: the squad slows down over this distance and time, then lands one by one. */
export const HOME_RUN = 560;
export const HOME_TIME = 3.7;
export const HOME_GAP = 0.16;

/* Clouds: nine per run, and the ninth is the big one. */
export const CLOUDS = 9;
export const CLOUD_R = 116;
export const CLOUD_R_NINTH = 168;
export const CLOUD_LIFE = 5.4;
export const CLOUD_LIFE_NINTH = 6.8;
export const CLOUD_GROW = 0.26;
export const CLOUD_FADE = 0.8;
/** The part of the drawn radius that really stops light. A little inside the visible edge. */
export const CLOUD_BLOCK = 0.88;
/**
 * Lamps are hot. A cloud close to one burns off early, so smothering a lighthouse works only for
 * somebody who times it well, and cutting the light further out is usually the better idea.
 */
export const HEAT_NEAR = 80;
export const HEAT_FAR = 250;
export const HEAT_LIFE = 0.34;

/* Light: a glider that stays lit this long is grounded, and the lamp then needs time to relight. */
export const SPOT_TIME = 0.55;
export const CALM_TIME = 0.9;
export const RELIGHT_TIME = 2.3;

/*
 * Score. Every glider is worth 1000: 250 for each of the first two skies it clears and 500 for
 * landing. The thousands digit of the total is the cloud you reached, so Cloud 9 starts at 9000
 * and needs all five home, nearly every cloud cutting two lights, and a cloud or two left over.
 */
export const PTS_SKY = 250;
export const PTS_LAND = 500;
export const PTS_FULL = 500;
export const PTS_LINING = 400;
export const PTS_LINING_3 = 800;
export const PTS_CLOSE = 100;
export const PTS_KEPT = 500;
/** Ten points for every second a glider spends in a shadow you made. Separates close finishes. */
export const PTS_SHADE_PER_TICK = 10 * DT;
export const CLOUD_STEP = 1000;

/** 1..9. Everybody reaches at least the first cloud. */
export function cloudReached(total: number): number {
  return Math.max(1, Math.min(9, Math.floor(total / CLOUD_STEP)));
}

export const CLOSE_CALL = 0.55;
export const CLOSE_WINDOW = 0.7;
/** Glider-ticks of light a cloud has to swallow before a lamp counts as stopped. */
export const STOP_TICKS = 16;

export function cloudRadius(nth: number): number {
  return nth === CLOUDS - 1 ? CLOUD_R_NINTH : CLOUD_R;
}

export function cloudLife(nth: number): number {
  return nth === CLOUDS - 1 ? CLOUD_LIFE_NINTH : CLOUD_LIFE;
}

/** Only for tools/rules.ts, which asks what the game would be like without a rule. */
export const without = { heat: false };

/** Share of its life a cloud keeps at this distance from the nearest lamp. */
export function heatFactor(distance: number): number {
  if (without.heat || distance >= HEAT_FAR) return 1;
  if (distance <= HEAT_NEAR) return HEAT_LIFE;
  return HEAT_LIFE + ((1 - HEAT_LIFE) * (distance - HEAT_NEAR)) / (HEAT_FAR - HEAT_NEAR);
}

/** 0..1 size of a cloud by age in seconds. The renderer and the rules share it. */
export function cloudSize(age: number, life: number): number {
  if (age <= 0 || age >= life) return 0;
  if (age < CLOUD_GROW) {
    const t = age / CLOUD_GROW;
    return t * (2 - t);
  }
  const f = (age - (life - CLOUD_FADE)) / CLOUD_FADE;
  return f <= 0 ? 1 : 1 - f * f;
}

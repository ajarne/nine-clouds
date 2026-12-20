import type { Sky } from '../sim/sky.ts';
import { alive } from './gl.ts';
import type { Pace } from './pace.ts';
import type { Renderer } from './renderer.ts';
import { Stage } from './stage.ts';

/**
 * Both booth screens must restore the exact same scenery after a graphics reset. Keep the current
 * view, double-stop flashes and adaptive quality. The simulation and race clocks are untouched.
 */
export function recover(make: () => Renderer, old: Stage, sky: Sky, previous: Pace, resize: () => void) {
  alive.textures = alive.framebuffers = alive.programs = 0;
  const renderer = make();
  const stage = new Stage(renderer, old.view);
  stage.setSky(sky);
  for (const [cloud, tick] of old.liningAt) stage.liningAt.set(cloud, tick);
  const pace = previous.again(renderer);
  pace.onLevel = resize;
  return { renderer, stage, pace };
}

/** A page held in the back-forward cache can return with its original WebGL context. */
export function onExit(get: () => Renderer): void {
  addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    const renderer = get();
    if (!renderer.gl.isContextLost()) renderer.dispose();
  });
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstLevel, Pace } from '../src/render/pace.ts';
import type { Renderer } from '../src/render/renderer.ts';

const make = (): Pace => new Pace({ quality: null } as unknown as Renderer, null);
const run = (p: Pace, seconds: number, ms: number): void => {
  for (let t = 0; t < seconds * 1000; t += ms) p.frame(ms);
};

test('a fast machine stays on the normal level', () => {
  const p = make();
  run(p, 120, 16.7);
  assert.equal(p.level, 3);
  run(p, 60, 6.9);
  assert.equal(p.level, 3);
});

test('a slow machine steps down within seconds and stays there', () => {
  const p = make();
  run(p, 2, 33);
  assert.ok(p.level < 3);
  const low = p.level;
  run(p, 120, 16.7);
  assert.ok(p.level <= low, 'no bouncing back to a level that has just failed');
});

test('after a passing hiccup the picture recovers', () => {
  const p = make();
  run(p, 1.2, 40);
  assert.ok(p.level < 3);
  run(p, 2400, 16.7);
  assert.equal(p.level, 3);
});

test('a single long pause, such as a sleeping laptop, changes nothing', () => {
  const p = make();
  p.frame(30000);
  run(p, 5, 16.7);
  assert.equal(p.level, 3);
});

test('the first guess fits the graphics card', () => {
  const cards: Array<[string, number]> = [
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 2],
    ['ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', 2],
    ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 2],
    ['ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 4],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)', 4],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)', 4],
    ['ANGLE (NVIDIA, NVIDIA GeForce GT 730 Direct3D11 vs_5_0 ps_5_0, D3D11)', 3],
    ['ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)', 4],
    ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 3],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 3],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)', 4],
    ['Mali-G78', 2],
  ];
  for (const [name, level] of cards) assert.equal(firstLevel(name), level, name);
});

test('without a graphics card the picture stays right, because nothing would make it smooth', () => {
  const p = Pace.start({ quality: null, card: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' } as unknown as Renderer, null);
  run(p, 20, 180);
  assert.equal(p.level, 2);
});

test('the second screen starts one level lower, and a rebuilt picture keeps its level', () => {
  const r = { quality: null, card: 'NVIDIA GeForce RTX 3060' } as unknown as Renderer;
  assert.equal(Pace.start(r, null).level, 4);
  const p = Pace.start(r, null, 1);
  assert.equal(p.level, 3);
  run(p, 1.2, 40);
  assert.equal(p.again(r).level, p.level);
});

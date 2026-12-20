/**
 * What piles up in the graphics process of the browser, per frame? Asks Chrome for a breakdown of
 * its memory by size of allocation, some seconds apart, for the game and for two pages that draw
 * nothing but a few triangles: one from a vertex buffer, one from a texture.
 *
 *   node tools/leak.ts [seconds] [swiftshader|vulkan]     writes evidence/leak.json
 *
 * This is how we found out that Chrome 158 loses 640 bytes per vertex attribute and frame, and why
 * the game keeps its vertices in textures. `vulkan` uses the driver of the system instead of the one
 * that comes with the browser.
 */
import type { CDPSession, Page } from 'playwright-core';
import { GAME, keep, launch, SOFTWARE } from './browser.ts';

const seconds = Number(process.argv[2] ?? 15);
const driver = process.argv[3] ?? 'swiftshader';

const plain = (fromTexture: boolean): string => `<!doctype html><body><canvas id="c" width="480" height="270"></canvas><script>
const gl = document.getElementById('c').getContext('webgl2');
const p = gl.createProgram();
for (const [type, src] of [
  [gl.VERTEX_SHADER, ${JSON.stringify(
    fromTexture
      ? 'uniform sampler2D v; out vec3 c; void main() { c = texelFetch(v, ivec2(gl_VertexID, 1), 0).rgb; gl_Position = texelFetch(v, ivec2(gl_VertexID, 0), 0); }'
      : 'in vec4 a; in vec4 b; out vec3 c; void main() { c = b.rgb; gl_Position = a; }',
  )}],
  [gl.FRAGMENT_SHADER, 'in vec3 c; uniform float t; out vec4 o; void main() { o = vec4(fract(c + t), 1.0); }'],
]) {
  const s = gl.createShader(type);
  gl.shaderSource(s, '#version 300 es\\nprecision highp float;\\nprecision highp sampler2D;\\n' + src);
  gl.compileShader(s);
  gl.attachShader(p, s);
}
gl.linkProgram(p);
gl.useProgram(p);
const N = 300;
const d = new Float32Array(N * 8);
for (let i = 0; i < N; i++) { const a = Math.floor(i / 3) * 0.618; d.set([(a % 1) * 2 - 1 + (i % 3 === 1 ? 0.1 : 0), ((a * 7) % 1) * 2 - 1 + (i % 3 === 2 ? 0.1 : 0), 0, 1], i * 4); d.set([0.2, 0.5, 0.8, 1], (N + i) * 4); }
if (${fromTexture}) {
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, N, 2, 0, gl.RGBA, gl.FLOAT, d);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
} else {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
  ['a', 'b'].forEach((name, k) => { const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 0, k * N * 16); });
}
const t = gl.getUniformLocation(p, 't');
let n = 0;
(function loop() { gl.uniform1f(t, n++ / 100); gl.drawArrays(gl.TRIANGLES, 0, N); requestAnimationFrame(loop); })();
</script></body>`;

interface Trace {
  pid: number;
  args?: { dumps?: { allocators?: Record<string, { attrs?: Record<string, { value: string }> }> } };
}

/** Bytes in use in one process, by size of allocation. */
async function census(root: CDPSession, pid: number): Promise<Map<number, number>> {
  const events: Trace[] = [];
  const take = (e: { value: unknown[] }): void => void events.push(...(e.value as Trace[]));
  root.on('Tracing.dataCollected', take as never);
  await root.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'] } } as never);
  await root.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' } as never);
  const done = new Promise((ok) => root.once('Tracing.tracingComplete', ok as never));
  await root.send('Tracing.end');
  await done;
  root.off('Tracing.dataCollected', take as never);
  const out = new Map<number, number>();
  for (const e of events) {
    if (e.pid !== pid) continue;
    for (const [name, v] of Object.entries(e.args?.dumps?.allocators ?? {})) {
      const m = /^malloc\/allocated_objects\/partitions\/allocator\/buckets\/bucket_(\d+)$/.exec(name);
      if (m && v.attrs?.size) out.set(Number(m[1]), parseInt(v.attrs.size.value, 16));
    }
  }
  return out;
}

const lost: Record<string, number> = {};
async function measure(key: string, name: string, open: (page: Page) => Promise<unknown>): Promise<void> {
  const b = driver === 'vulkan' ? await launch(['--use-angle=vulkan'], SOFTWARE) : await launch();
  const page = await b.newPage({ viewport: { width: 480, height: 270 } });
  await open(page);
  const root = await b.newBrowserCDPSession();
  const { processInfo } = (await root.send('SystemInfo.getProcessInfo')) as { processInfo: Array<{ type: string; id: number }> };
  const pid = processInfo.find((p) => p.type === 'GPU')!.id;
  await page.evaluate('window.__f = 0; (function l() { window.__f++; requestAnimationFrame(l); })()');
  await page.waitForTimeout(4000);
  const a = await census(root, pid);
  const f0 = (await page.evaluate('window.__f')) as number;
  await page.waitForTimeout(seconds * 1000);
  const z = await census(root, pid);
  const frames = ((await page.evaluate('window.__f')) as number) - f0;
  /* Small allocations that come with every frame; big ones are caches that fill up once. */
  const grown = [...z].map(([size, bytes]) => [size, (bytes - (a.get(size) ?? 0)) / size / frames] as const).filter(([size, n]) => size <= 4096 && n > 0.5);
  lost[key] = Number(grown.reduce((n, [, k]) => n + k, 0).toFixed(1));
  console.log(`${name.padEnd(34)} ${String(frames).padStart(5)} frames   ${grown.map(([size, n]) => `${size} bytes x ${n.toFixed(2)} per frame`).join(', ') || 'nothing that grows with the frames'}`);
  await b.close();
}

await measure('buffer', 'plain page, vertex buffer', (page) => page.setContent(plain(false)));
await measure('texture', 'plain page, vertices in a texture', (page) => page.setContent(plain(true)));
await measure('game', 'the game', async (page) => {
  await page.goto(`${GAME}?q=0&dpr=1`);
  await page.waitForFunction('window.nine !== undefined', undefined, { timeout: 60000 });
});
/* Objects lost per frame. A plain page has two attributes. */
if (driver === 'swiftshader') keep('leak', lost);

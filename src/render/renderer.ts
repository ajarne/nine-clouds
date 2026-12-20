import { mix32, Rng } from '../sim/math.ts';
import { SQUAD } from '../sim/rules.ts';
import type { Field } from '../sim/field.ts';
import { Batch, SHADE, SPRITE_FLOATS } from './batch.ts';
import {
  alive,
  bindTex,
  dropTarget,
  padded,
  program,
  target,
  texture,
  Vertices,
  type GL,
  type Program,
  type Target,
  type TexOpts,
} from './gl.ts';
import { GLIDER_FLOATS, gliderMesh, island, LAMP_H, MESH_FLOATS, MeshBuilder, pebble } from './mesh.ts';
import { hex, moodAt, type RGB } from './mood.ts';
import * as S from './shaders.ts';
import type { View } from './view.ts';

export interface GliderView {
  x: number;
  y: number;
  /** Heading in board units. */
  tx: number;
  ty: number;
  roll: number;
  scale: number;
  alpha: number;
  lit: number;
  /** Drawn over the clouds instead of inside them. */
  top: boolean;
}

export interface LampView {
  x: number;
  y: number;
  angle: number;
  half: number;
  range: number;
  on: number;
}

export interface CloudView {
  x: number;
  y: number;
  /** Drawn radius, and how far open the cloud is. */
  radius: number;
  size: number;
  /** Radius that stops light, straight from the rules. 0 = lets everything through. */
  block: number;
  age: number;
  thin: number;
  seed: number;
  lining: number;
  /** Light multiplier and finer fluff, used for the big cloud they land on. */
  tone?: RGB;
  detail?: number;
}

export interface Letters {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  dissolve: number;
  alpha: number;
}

export interface Frame {
  time: number;
  /** 0 night, 1 twilight, 2 dawn, 3 morning. */
  mood: number;
  gliders: GliderView[];
  lamps: LampView[];
  clouds: CloudView[];
  letters: Letters | null;
  /** 1 = normal. Lower dims the picture, e.g. behind text. */
  exposure: number;
  colour: number;
  whiteout: number;
}

export interface Quality {
  /** Resolution of light and clouds relative to the screen. */
  soft: number;
  steps: number;
  samples: number;
  pixelRatio: number;
  /** Upper limit for the canvas in millions of pixels, so that a 4K television costs no more than it has to. */
  megapixels: number;
}

export const QUALITY: readonly Quality[] = [
  { soft: 0.25, steps: 9, samples: 0, pixelRatio: 0.5, megapixels: 0.6 },
  { soft: 0.34, steps: 12, samples: 0, pixelRatio: 0.75, megapixels: 1.2 },
  { soft: 0.4, steps: 16, samples: 2, pixelRatio: 1, megapixels: 2.1 },
  { soft: 0.5, steps: 22, samples: 4, pixelRatio: 1.25, megapixels: 3.7 },
  { soft: 0.5, steps: 28, samples: 4, pixelRatio: 2, megapixels: 8.3 },
];

const NOISE_SIZE = 64;
const WHITE: RGB = [1, 1, 1];
const SHADOW: RGB = [0.012, 0.012, 0.06];
const LAMP_COLOUR: RGB = hex('#ffd075', 1.0);
const ELEVATION = (52 * Math.PI) / 180;
const TILT = [Math.cos(ELEVATION), Math.sin(ELEVATION)] as const;
/** The lamp sits this far above the island's lawn on screen. */
export const LAMP_DROP = LAMP_H * TILT[0];

export class Renderer {
  readonly gl: GL;
  readonly canvas: HTMLCanvasElement;
  /** Sprites drawn below the islands, with the squad, into the light, and on top of everything. */
  readonly floor = new Batch(64);
  readonly under = new Batch(900);
  readonly light = new Batch(160);
  readonly over = new Batch(260);
  quality: Quality = QUALITY[3]!;
  private readonly hdr: TexOpts;
  private readonly ldr: TexOpts;
  private readonly p: Record<string, Program>;
  private readonly noise: WebGLTexture;
  private readonly sea: Target;
  private readonly glider: Vertices;
  private readonly sheets: Map<Batch, Vertices>;
  private mesh: Vertices | null = null;
  /** Island shadows on the cloud sea: x, y, radius; a negative radius marks a lighthouse. */
  private shadows: Array<[number, number, number]> = [];
  private mask: WebGLTexture | null = null;
  private size = { w: 0, h: 0, soft: 0, samples: -1 };
  private msaa: { fbo: WebGLFramebuffer; rb: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  private scene: Target | null = null;
  private lightT: Target | null = null;
  private cloudT: Target | null = null;
  private softT: Target[] = [];
  private softUp: Target[] = [];
  private bloomT: Target[] = [];
  private bloomUp: Target[] = [];
  private readonly cloudU = new Float32Array(40);
  private readonly lampU = new Float32Array(24);
  private readonly gliderU = new Float32Array(20);
  private readonly sunW = new Float32Array(3);
  private readonly puffU = new Float32Array(28);

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('This game needs WebGL 2.');
    this.gl = gl;
    this.canvas = canvas;
    const float = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
    this.ldr = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
    this.hdr = float ? { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT } : this.ldr;

    this.p = {
      noise: program(gl, 'noise', S.FULL_VS, S.NOISE_FS),
      seaBake: program(gl, 'seaBake', S.FULL_VS, S.SEA_BAKE_FS),
      sea: program(gl, 'sea', S.FULL_VS, S.SEA_FS),
      mesh: program(gl, 'mesh', S.MESH_VS, S.MESH_FS),
      glider: program(gl, 'glider', S.GLIDER_VS, S.GLIDER_FS),
      sprite: program(gl, 'sprite', S.SPRITE_VS, S.SPRITE_FS),
      beam: program(gl, 'beam', S.BEAM_VS, S.BEAM_FS),
      down: program(gl, 'down', S.FULL_VS, S.DOWN_FS),
      up: program(gl, 'up', S.FULL_VS, S.UP_FS),
      cloud: program(gl, 'cloud', S.CLOUD_VS, S.CLOUD_FS),
      letter: program(gl, 'letter', S.LETTER_VS, S.LETTER_FS),
      bright: program(gl, 'bright', S.FULL_VS, S.BRIGHT_FS),
      final: program(gl, 'final', S.FULL_VS, S.FINAL_FS),
    };

    this.noise = this.bakeNoise(NOISE_SIZE);
    this.sea = this.bakeSea(768);

    this.glider = this.fixedVertices(gliderMesh(), GLIDER_FLOATS);
    this.sheets = new Map([this.floor, this.under, this.light, this.over].map((b) => [b, new Vertices(gl, SPRITE_FLOATS / 4, b.cap)]));
  }

  /** Vertices that are written once. */
  private fixedVertices(list: number[], floats: number): Vertices {
    const count = list.length / floats;
    const data = padded(count, floats);
    data.set(list);
    const v = new Vertices(this.gl, floats / 4, count);
    v.set(data, count);
    return v;
  }

  /** Name of the graphics card, as far as the browser tells. */
  get card(): string {
    const x = this.gl.getExtension('WEBGL_debug_renderer_info');
    return String(this.gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER) ?? '');
  }

  private use(name: string): Program {
    const p = this.p[name]!;
    this.gl.useProgram(p.handle);
    return p;
  }

  private bakeNoise(n: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    alive.textures++;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const p = this.use('noise');
    gl.viewport(0, 0, n, n);
    gl.disable(gl.BLEND);
    for (let z = 0; z < n; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
      gl.uniform1f(p.u.uZ!, (z + 0.5) / n);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.deleteFramebuffer(fbo);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.generateMipmap(gl.TEXTURE_3D);
    return tex;
  }

  private bakeSea(n: number): Target {
    const gl = this.gl;
    const raw = target(gl, n, n, { ...this.ldr, wrap: gl.REPEAT });
    gl.viewport(0, 0, n, n);
    const p = this.use('seaBake');
    bindTex(gl, 0, this.noise, p.u.uNoise, gl.TEXTURE_3D);
    gl.uniform1i(p.u.uSteps!, 34);
    /* In tiles, so that no single draw call keeps a small graphics chip busy for long. */
    const tile = n / 6;
    gl.enable(gl.SCISSOR_TEST);
    for (let i = 0; i < 36; i++) {
      gl.scissor((i % 6) * tile, Math.floor(i / 6) * tile, tile, tile);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    /* One small blur takes the dither of the march back out. */
    const out = target(gl, n, n, { ...this.ldr, wrap: gl.REPEAT });
    const d = this.use('down');
    bindTex(gl, 0, raw.tex, d.u.uTex);
    gl.uniform2f(d.u.uPx!, 1 / n, 1 / n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    dropTarget(gl, raw);
    gl.bindTexture(gl.TEXTURE_2D, out.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return out;
  }

  /**
   * Builds the scenery for a sky. `title` are the two lighthouses of the title picture; `extra`
   * adds islands without a lighthouse: x, y, radius.
   */
  setScenery(field: Field, seed: number, title: ReadonlyArray<readonly [number, number]>, extra: Array<[number, number, number]>): void {
    const m = new MeshBuilder();
    this.shadows = [];
    const shadow = (x: number, y: number, r: number): void => {
      this.shadows.push([x, y, r]);
    };
    for (let j = 0; j < field.lampCount + title.length; j++) {
      const own = j < field.lampCount;
      const x = own ? field.lampX[j]! : title[j - field.lampCount]![0];
      const y = own ? field.lampY[j]! : title[j - field.lampCount]![1];
      const rng = new Rng(mix32(own ? seed : 5, 101 + j - (own ? 0 : field.lampCount)));
      m.place(x, y, 0, j);
      const r = rng.range(56, 66);
      island(m, rng, r, { lighthouse: true, houses: rng.int(0, 1), trees: rng.int(3, 6) });
      shadow(x, y, -r);
    }
    extra.forEach(([x, y, r], k) => {
      const rng = new Rng(mix32(seed, 977 + k));
      m.place(x, y, 0.1 + rng.next(), -1);
      if (r >= 26) shadow(x, y, r);
      if (r < 26) pebble(m, rng, r);
      else island(m, rng, r, { lighthouse: false, houses: rng.int(1, 2), trees: rng.int(3, 7) });
    });
    this.mesh?.drop();
    this.mesh = this.fixedVertices(m.data, MESH_FLOATS);
  }

  /** The word in the sky: R = softened coverage, G = wide falloff. */
  setMask(pixels: Uint8Array, w: number, h: number): void {
    const gl = this.gl;
    if (this.mask) {
      gl.deleteTexture(this.mask);
      alive.textures--;
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.mask = texture(gl, w, h, { internal: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE }, pixels);
  }

  private resize(w: number, h: number): void {
    const gl = this.gl;
    const { soft, samples } = this.quality;
    const s = this.size;
    if (s.w === w && s.h === h && s.soft === soft && s.samples === samples && this.scene) return;
    this.dropTargets();
    this.size = { w, h, soft, samples };
    this.scene = target(gl, w, h, this.ldr);
    const most = gl.getParameter(gl.MAX_SAMPLES) as number;
    const count = Math.min(samples, most);
    const rb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, count, gl.RGBA8, w, h);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, count, gl.DEPTH_COMPONENT16, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.msaa = { fbo, rb, depth };
    const lw = Math.max(8, Math.round(w * soft));
    const lh = Math.max(8, Math.round(h * soft));
    this.lightT = target(gl, lw, lh, this.hdr);
    this.cloudT = target(gl, lw, lh, this.hdr);
    const chain = (n: number): Target[] => {
      const out: Target[] = [];
      let cw = lw;
      let ch = lh;
      for (let i = 0; i < n; i++) {
        cw = Math.max(4, cw >> 1);
        ch = Math.max(4, ch >> 1);
        out.push(target(gl, cw, ch, this.hdr));
      }
      return out;
    };
    this.softT = chain(3);
    this.softUp = chain(2);
    this.bloomT = chain(4);
    this.bloomUp = chain(3);
  }

  private dropTargets(): void {
    const gl = this.gl;
    if (this.msaa) {
      gl.deleteFramebuffer(this.msaa.fbo);
      gl.deleteRenderbuffer(this.msaa.rb);
      gl.deleteRenderbuffer(this.msaa.depth);
      this.msaa = null;
    }
    for (const t of [this.scene, this.lightT, this.cloudT, ...this.softT, ...this.softUp, ...this.bloomT, ...this.bloomUp]) dropTarget(gl, t);
    this.scene = this.lightT = this.cloudT = null;
    this.softT = [];
    this.softUp = [];
    this.bloomT = [];
    this.bloomUp = [];
  }

  private into(t: Target): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo);
    this.gl.viewport(0, 0, t.w, t.h);
  }

  private sprites(b: Batch, view: View, linear: boolean): void {
    if (!b.count) return;
    const gl = this.gl;
    const p = this.use('sprite');
    gl.uniformMatrix3fv(p.u.uWorld!, false, view.world);
    gl.uniform1f(p.u.uLinear!, linear ? 1 : 0);
    const v = this.sheets.get(b)!;
    v.set(b.data, b.count);
    v.use(p);
    v.draw();
  }

  /** Runs a glow chain: down through `t`, back up through `up`. The result ends in up[0]. */
  private glow(src: WebGLTexture, sw: number, sh: number, t: Target[], up: Target[], gain: number): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    const d = this.use('down');
    let tex = src;
    let w = sw;
    let h = sh;
    for (const x of t) {
      this.into(x);
      bindTex(gl, 0, tex, d.u.uTex);
      gl.uniform2f(d.u.uPx!, 1 / w, 1 / h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      tex = x.tex;
      w = x.w;
      h = x.h;
    }
    const u = this.use('up');
    for (let i = t.length - 2; i >= 0; i--) {
      const from = i === t.length - 2 ? t[t.length - 1]! : up[i + 1]!;
      const to = up[i]!;
      this.into(to);
      gl.disable(gl.BLEND);
      bindTex(gl, 0, t[i]!.tex, u.u.uTex);
      gl.uniform2f(u.u.uPx!, 0, 0);
      gl.uniform1f(u.u.uGain!, 0.6);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      bindTex(gl, 0, from.tex, u.u.uTex);
      gl.uniform2f(u.u.uPx!, 1 / from.w, 1 / from.h);
      gl.uniform1f(u.u.uGain!, gain);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }

  render(f: Frame, view: View): void {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    view.resize(w, h);
    view.update();
    this.resize(w, h);
    const mood = moodAt(f.mood);
    const sun = mood.sunDir;
    this.sunW[0] = sun[0];
    this.sunW[1] = sun[1] * TILT[1] - sun[2] * TILT[0];
    this.sunW[2] = sun[1] * TILT[0] + sun[2] * TILT[1];
    const flick = (j: number): number => 0.97 + 0.03 * Math.sin(f.time * 9 + j * 2.1) * Math.sin(f.time * 5.3 + j);

    this.lampU.fill(0);
    f.lamps.forEach((l, j) => {
      if (j < 24) this.lampU[j] = l.on;
    });
    let clouds = 0;
    for (const c of f.clouds) {
      if (clouds >= 10) break;
      if (c.block <= 1) continue;
      const k = clouds++ * 4;
      this.cloudU[k] = c.x;
      this.cloudU[k + 1] = c.y;
      /* With this depth half of the light gets through at 0.92 of the radius given here. */
      this.cloudU[k + 2] = c.block / (0.92 * 1.01);
      this.cloudU[k + 3] = 9;
    }

    /* 1. Scenery. */
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa!.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    const sea = this.use('sea');
    bindTex(gl, 0, this.sea.tex, sea.u.uSea);
    bindTex(gl, 1, this.noise, sea.u.uNoise, gl.TEXTURE_3D);
    gl.uniformMatrix3fv(sea.u.uInv!, false, view.inv);
    gl.uniform2f(sea.u.uDrift!, -(view.camX * 0.62) / 1500, 0);
    gl.uniform2f(sea.u.uLens!, 1 / 1500, 0);
    gl.uniform1f(sea.u.uTime!, f.time);
    gl.uniform1f(sea.u.uAspect!, w / h);
    gl.uniform3fv(sea.u.uWeights!, mood.weights);
    gl.uniform3fv(sea.u.uDeep!, mood.seaDeep);
    gl.uniform3fv(sea.u.uBody!, mood.seaBody);
    gl.uniform3fv(sea.u.uCrest!, mood.seaCrest);
    gl.uniform3fv(sea.u.uGlow!, mood.glow);
    gl.uniform3fv(sea.u.uHaze!, mood.haze);
    gl.uniform2fv(sea.u.uGlowAt!, mood.glowAt);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.floor.clear();
    for (const [x, y, k] of this.shadows) {
      if (Math.abs(x - view.camX) > view.spanX / 2 + 260) continue;
      const r = Math.abs(k);
      const down = 150 + r * 0.4 + (k < 0 ? LAMP_DROP : 0);
      const [sx, sy] = view.turned ? [x - down, y + r * 0.2] : [x + r * 0.2, y + down];
      this.floor.put(SHADE, sx, sy, r * 1.9, SHADOW, 0.42, 0, 0, 1);
    }
    this.sprites(this.floor, view, false);
    gl.disable(gl.BLEND);

    if (this.mesh) {
      gl.enable(gl.DEPTH_TEST);
      const m = this.use('mesh');
      gl.uniformMatrix3fv(m.u.uWorld!, false, view.world);
      gl.uniform2fv(m.u.uUnit!, view.unit);
      gl.uniform2f(m.u.uTilt!, TILT[0], TILT[1]);
      gl.uniform1f(m.u.uTime!, f.time);
      gl.uniform3fv(m.u.uSun!, mood.sun);
      gl.uniform3fv(m.u.uSunDir!, this.sunW);
      gl.uniform3fv(m.u.uAmbTop!, mood.ambTop);
      gl.uniform3fv(m.u.uAmbLow!, mood.ambLow);
      gl.uniform3fv(m.u.uHaze!, mood.haze);
      gl.uniform3fv(m.u.uLampCol!, LAMP_COLOUR);
      gl.uniform1fv(m.u.uLamp!, this.lampU);
      gl.uniform1f(m.u.uLampH!, LAMP_H);
      this.mesh.use(m);
      this.mesh.draw();
      gl.disable(gl.DEPTH_TEST);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.sprites(this.under, view, false);

    this.drawGliders(f, view, mood, false);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    this.drawGliders(f, view, mood, true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa!.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene!.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    /* 2. Light in the plane of play. */
    const L = this.lightT!;
    this.into(L);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const b = this.use('beam');
    gl.uniformMatrix3fv(b.u.uWorld!, false, view.world);
    gl.uniform3fv(b.u.uLampCol!, LAMP_COLOUR);
    gl.uniform1f(b.u.uTime!, f.time);
    gl.uniform4fv(b.u.uCloud!, this.cloudU);
    gl.uniform1i(b.u.uClouds!, clouds);
    bindTex(gl, 1, this.noise, b.u.uNoise, gl.TEXTURE_3D);
    const reach = view.spanX / 2 + 950;
    f.lamps.forEach((l, j) => {
      if (l.on <= 0.004 || Math.abs(l.x - view.camX) > reach) return;
      gl.uniform4f(b.u.uLampAt!, l.x, l.y, Math.cos(l.angle), Math.sin(l.angle));
      gl.uniform4f(b.u.uShape!, Math.tan(l.half), l.range, l.on * flick(j), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    this.sprites(this.light, view, true);
    gl.disable(gl.BLEND);
    this.glow(L.tex, L.w, L.h, this.softT, this.softUp, 0.9);

    /* 3. Clouds, half resolution. */
    const K = this.cloudT!;
    this.into(K);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const shadeWith = (p: Program): void => {
      gl.uniformMatrix3fv(p.u.uWorld!, false, view.world);
      gl.uniform2fv(p.u.uUnit!, view.unit);
      gl.uniform2f(p.u.uPxInv!, 1 / K.w, 1 / K.h);
      gl.uniform3fv(p.u.uSun!, mood.sun);
      gl.uniform3fv(p.u.uSunDir!, sun);
      gl.uniform3fv(p.u.uAmbTop!, mood.ambTop);
      gl.uniform3fv(p.u.uAmbLow!, mood.ambLow);
      gl.uniform3fv(p.u.uLampCol!, LAMP_COLOUR);
      gl.uniform1i(p.u.uSteps!, this.quality.steps);
      bindTex(gl, 0, L.tex, p.u.uLight);
      bindTex(gl, 1, this.noise, p.u.uNoise, gl.TEXTURE_3D);
      bindTex(gl, 2, this.softUp[0]!.tex, p.u.uSoft);
    };
    if (f.letters && this.mask && f.letters.alpha > 0.01) {
      const t = this.use('letter');
      shadeWith(t);
      bindTex(gl, 3, this.mask, t.u.uMask);
      gl.uniform4f(t.u.uBody!, f.letters.x, f.letters.y, f.letters.halfW, f.letters.halfH);
      gl.uniform4f(t.u.uLook!, f.time, 0, f.letters.dissolve, f.letters.alpha);
      this.level(t, 0.007, 0.0215, 92, (view.unit[1]! * K.h) / 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (f.clouds.length) {
      const c = this.use('cloud');
      shadeWith(c);
      for (const q of f.clouds) {
        const r = q.radius * Math.max(0.05, q.size);
        if (Math.abs(q.x - view.camX) > view.spanX / 2 + r * 1.6) continue;
        gl.uniform4f(c.u.uBody!, q.x, q.y, r, q.seed);
        gl.uniform1f(c.u.uPad!, 1.4);
        gl.uniform4f(c.u.uLook!, f.time, q.detail ?? 1, q.thin, 1);
        this.level(c, (0.62 * (q.detail ?? 1)), (1.45 * (q.detail ?? 1)), 2.2, (r * view.unit[1]! * K.h) / 2);
        gl.uniform1f(c.u.uLining!, q.lining);
        const tone = q.tone ?? WHITE;
        gl.uniform3f(c.u.uTone!, tone[0], tone[1], tone[2]);
        for (let i = 0; i < SQUAD; i++) {
          const v = f.gliders[i];
          const k = i * 4;
          if (v && v.alpha > 0.5 && !v.top) {
            const [lx, ly] = view.local(v.x - q.x, v.y - q.y);
            this.gliderU[k] = lx / r;
            this.gliderU[k + 1] = ly / r;
            this.gliderU[k + 2] = 38 / r;
            this.gliderU[k + 3] = 0.78;
          } else this.gliderU[k + 3] = 0;
          this.gliderU[k + 2] = 38 / r;
        }
        gl.uniform4fv(c.u.uGlider!, this.gliderU);
        this.puffs(q);
        gl.uniform4fv(c.u.uPuff!, this.puffU);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.disable(gl.BLEND);

    /* 4. Bloom from everything that is brighter than paper. */
    const B = this.bloomT[0]!;
    this.into(B);
    const br = this.use('bright');
    bindTex(gl, 0, L.tex, br.u.uLight);
    bindTex(gl, 1, K.tex, br.u.uClouds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.glow(B.tex, B.w, B.h, this.bloomT.slice(1), this.bloomUp.slice(1), 1);

    /* 5. Put it together. */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    const z = this.use('final');
    bindTex(gl, 0, this.scene!.tex, z.u.uScene);
    bindTex(gl, 1, L.tex, z.u.uLight);
    bindTex(gl, 2, this.softUp[0]!.tex, z.u.uSoft);
    bindTex(gl, 3, K.tex, z.u.uClouds);
    bindTex(gl, 4, this.bloomUp[1]!.tex, z.u.uBloom);
    gl.uniform3fv(z.u.uLampCol ?? null, LAMP_COLOUR);
    gl.uniform4f(z.u.uGrade!, 0.75, f.exposure, f.colour, f.whiteout);
    gl.uniform1f(z.u.uTime!, f.time);
    gl.uniform2f(z.u.uPx!, 1 / K.w, 1 / K.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.sprites(this.over, view, false);
    gl.disable(gl.BLEND);
  }

  private drawGliders(f: Frame, view: View, mood: ReturnType<typeof moodAt>, top: boolean): void {
    if (!f.gliders.some((q) => q.top === top && q.alpha > 0.01)) return;
    const gl = this.gl;
    const g = this.use('glider');
    this.glider.use(g);
    gl.uniformMatrix3fv(g.u.uWorld!, false, view.world);
    gl.uniform2fv(g.u.uUnit!, view.unit);
    gl.uniform3fv(g.u.uSun!, mood.sun);
    gl.uniform3fv(g.u.uSunDir!, mood.sunDir);
    gl.uniform3fv(g.u.uAmbTop!, mood.ambTop);
    gl.uniform3fv(g.u.uAmbLow!, mood.ambLow);
    gl.uniform3fv(g.u.uLampCol!, LAMP_COLOUR);
    for (const q of f.gliders) {
      if (q.alpha <= 0.01 || q.top !== top) continue;
      const [hx, hy] = view.local(q.tx, q.ty);
      gl.uniform4f(g.u.uTurn!, hx, hy, q.roll, 0);
      /* A dark edge first, so that white paper also stands out against a bright cloud. */
      gl.uniform4f(g.u.uAt!, q.x, q.y, q.scale * 1.14, 0);
      gl.uniform4f(g.u.uTint!, 0.018, 0.022, 0.075, 0.62 * q.alpha);
      gl.uniform1f(g.u.uFlat!, 1);
      gl.uniform1f(g.u.uLit!, 0);
      this.glider.draw();
      if (q.lit < -0.5) continue;
      gl.uniform4f(g.u.uAt!, q.x, q.y, q.scale, 0);
      gl.uniform4f(g.u.uTint!, 1, 1, 1, q.alpha);
      gl.uniform1f(g.u.uFlat!, 0);
      gl.uniform1f(g.u.uLit!, q.lit);
      this.glider.draw();
    }
  }

  /**
   * Mip levels for the two noises of a march: `base` and `fine` are noise tiles per unit, `depth` is
   * the length of the march and `px` the size of a unit on screen.
   */
  private level(p: Program, base: number, fine: number, depth: number, px: number): void {
    const step = Math.max(1 / px, (0.63 * depth) / this.quality.steps);
    const lod = (tiles: number): number => Math.max(0, Math.log2(NOISE_SIZE * tiles * step));
    this.gl.uniform2f(p.u.uLod!, lod(base), lod(fine));
  }

  /** Outline of a cloud: puffs around the middle that push outwards while it opens. */
  private puffs(c: CloudView): void {
    const open = 0.45 + 0.55 * Math.min(1, c.age * 2.4);
    for (let i = 0; i < 7; i++) {
      const h = (k: number): number => {
        const v = Math.sin((c.seed * 91.7 + i * 12.9898 + k * 78.233) * 1.731) * 43758.5453;
        return v - Math.floor(v);
      };
      const a = ((i + h(1) * 0.55) / 7) * Math.PI * 2 + c.seed * 6.28;
      const d = (0.47 + 0.12 * h(2)) * open;
      this.puffU[i * 4] = Math.cos(a) * d * 1.04;
      this.puffU[i * 4 + 1] = Math.sin(a) * d * 0.94;
      this.puffU[i * 4 + 2] = (h(3) - 0.35) * 0.42;
      this.puffU[i * 4 + 3] = 0.40 + 0.13 * h(4);
    }
  }

  dispose(): void {
    const gl = this.gl;
    this.dropTargets();
    for (const p of Object.values(this.p)) {
      gl.deleteProgram(p.handle);
      alive.programs--;
    }
    gl.deleteTexture(this.noise);
    alive.textures--;
    dropTarget(gl, this.sea);
    if (this.mask) {
      gl.deleteTexture(this.mask);
      alive.textures--;
    }
    this.mesh?.drop();
    this.glider.drop();
    for (const v of this.sheets.values()) v.drop();
  }
}

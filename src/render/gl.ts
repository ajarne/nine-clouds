/** A thin layer over WebGL2: programs with cached uniforms, render targets, and a live count of objects. */

export type GL = WebGL2RenderingContext;

export interface Program {
  readonly handle: WebGLProgram;
  readonly u: Record<string, WebGLUniformLocation | null>;
}

export interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

/** Objects alive on the GPU. The soak test watches these to prove that nothing piles up. */
export const alive = { textures: 0, framebuffers: 0, programs: 0 };

/* Samplers are lowp by default, which cuts bright light off at 2.0 on phones and tablets. */
const VERSION = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler3D;\n';

export function program(gl: GL, name: string, vs: string, fs: string): Program {
  const make = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, VERSION + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s) ?? '';
      const at = /ERROR: \d+:(\d+)/.exec(log);
      const line = at ? (VERSION + src).split('\n')[Number(at[1]) - 1] : '';
      throw new Error(`${name}: ${log}\n${line}`);
    }
    return s;
  };
  const handle = gl.createProgram()!;
  const a = make(gl.VERTEX_SHADER, vs);
  const b = make(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(handle, a);
  gl.attachShader(handle, b);
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`${name}: ${gl.getProgramInfoLog(handle)}`);
  }
  gl.deleteShader(a);
  gl.deleteShader(b);
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = (gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number) || 0;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(handle, i);
    if (!info) continue;
    u[info.name.replace('[0]', '')] = gl.getUniformLocation(handle, info.name);
  }
  alive.programs++;
  return { handle, u };
}

export interface TexOpts {
  internal: number;
  format: number;
  type: number;
  filter?: number;
  wrap?: number;
}

export function texture(gl: GL, w: number, h: number, o: TexOpts, data: ArrayBufferView | null = null): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, o.internal, w, h, 0, o.format, o.type, data);
  const f = o.filter ?? gl.LINEAR;
  const wr = o.wrap ?? gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  alive.textures++;
  return tex;
}

export function target(gl: GL, w: number, h: number, o: TexOpts): Target {
  const tex = texture(gl, w, h, o);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  alive.framebuffers++;
  return { fbo, tex, w, h };
}

export function dropTarget(gl: GL, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
  alive.framebuffers--;
  alive.textures--;
}

/** Vertices in one row of the texture. Shaders find theirs with a shift and a mask. */
const ROW = 256;
/** Out of the way of the units the passes use. */
const VERTEX_UNIT = 7;

/**
 * A list of vertices, kept in a float texture. The vertex shaders fetch them by number, so there
 * are no vertex buffers and no attributes at all.
 *
 * The reason is a leak that the soak test found: Chrome 158 loses 640 bytes per attribute and frame
 * in its Vulkan path, in any page. With our attributes that was more than half a gigabyte in an hour
 * at 60 frames a second. This way the graphics process stays flat (EVIDENCE.md, section 5).
 */
export class Vertices {
  count = 0;
  private readonly gl: GL;
  private readonly tex: WebGLTexture;
  private readonly width: number;

  /** `texels` is the size of a vertex in groups of four floats, `most` the largest number of vertices. */
  constructor(gl: GL, texels: number, most: number) {
    this.gl = gl;
    this.width = ROW * texels;
    this.tex = texture(gl, this.width, Math.ceil(most / ROW), { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST });
  }

  /** `data` has to be as long as full rows need, see padded(). */
  set(data: Float32Array, count: number): void {
    const gl = this.gl;
    this.count = count;
    if (!count) return;
    gl.activeTexture(gl.TEXTURE0 + VERTEX_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width, Math.ceil(count / ROW), gl.RGBA, gl.FLOAT, data);
  }

  use(p: Program): void {
    bindTex(this.gl, VERTEX_UNIT, this.tex, p.u.uVerts);
  }

  draw(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, this.count);
  }

  drop(): void {
    this.gl.deleteTexture(this.tex);
    alive.textures--;
  }
}

/** An array for `count` vertices of `floats` numbers that fills whole rows of the texture. */
export function padded(count: number, floats: number): Float32Array {
  return new Float32Array(Math.ceil(count / ROW) * ROW * floats);
}

export function bindTex(gl: GL, unit: number, tex: WebGLTexture | null, loc: WebGLUniformLocation | null | undefined, dim: number = gl.TEXTURE_2D): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(dim, tex);
  if (loc) gl.uniform1i(loc, unit);
}

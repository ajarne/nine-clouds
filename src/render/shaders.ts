/**
 * All shaders. GLSL ES 3.00; the version line and precisions are added by program().
 *
 * The marching loops leave early, and inside such loops GPUs disagree about which mip level a plain
 * texture() picks. So the level is always given: a step of the march should move about one texel.
 */

/** Reads the vertex with the number gl_VertexID; see the class Vertices. */
const vertex = (texels: number): string => `
uniform sampler2D uVerts;
vec4 vert(int k) {
  return texelFetch(uVerts, ivec2((gl_VertexID & 255) * ${texels} + k, gl_VertexID >> 8), 0);
}`;

export const FULL_VS = `
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HASH = `
uvec3 pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 cell(ivec3 c, int n, int salt) {
  ivec3 m = ((c % n) + n) % n;
  return vec3(pcg3(uvec3(m + ivec3(salt, salt * 7, salt * 13)))) / 4294967295.0;
}`;

/** One slice of the tileable noise volume: R billowy base, G fine billow, B smooth fbm, A big cells. */
export const NOISE_FS = `
in vec2 vUv;
uniform float uZ;
out vec4 o;
${HASH}
float worley(vec3 p, int n, int salt) {
  vec3 q = p * float(n);
  ivec3 c = ivec3(floor(q));
  vec3 f = fract(q);
  float d = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 g = ivec3(x, y, z);
    vec3 r = vec3(g) + cell(c + g, n, salt) - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}
float perlin(vec3 p, int n, int salt) {
  vec3 q = p * float(n);
  ivec3 c = ivec3(floor(q));
  vec3 f = fract(q);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float v[8];
  for (int i = 0; i < 8; i++) {
    ivec3 g = ivec3(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    vec3 grad = cell(c + g, n, salt) * 2.0 - 1.0;
    v[i] = dot(grad, f - vec3(g));
  }
  float a = mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y);
  float b = mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y);
  return mix(a, b, u.z);
}
void main() {
  vec3 p = vec3(vUv, uZ);
  float w4 = 1.0 - worley(p, 4, 3);
  float w8 = 1.0 - worley(p, 8, 5);
  float w16 = 1.0 - worley(p, 14, 11);
  float f = perlin(p, 4, 17) + 0.5 * perlin(p, 8, 19) + 0.25 * perlin(p, 16, 23);
  f = clamp(0.5 + 0.62 * f, 0.0, 1.0);
  float billow = w4 * 0.62 + w8 * 0.26 + w16 * 0.12;
  o = vec4(clamp(billow * 0.8 + (f - 0.5) * 0.55 + 0.06, 0.0, 1.0), clamp(w8 * 0.6 + w16 * 0.45, 0.0, 1.0), f, w4);
}`;

/**
 * The cloud sea far below, marched once from straight above and kept as a texture: how much of
 * each of the three suns reaches every point (RGB) and how high the cloud tops are (A).
 */
export const SEA_BAKE_FS = `
in vec2 vUv;
uniform sampler3D uNoise;
uniform int uSteps;
out vec4 o;
float dens(vec3 p) {
  vec2 warp = vec2(textureLod(uNoise, vec3(p.xy * 2.0, 0.71), 0.0).b, textureLod(uNoise, vec3(p.yx * 2.0, 0.23), 0.0).b) - 0.5;
  p.xy += warp * 0.16;
  float big = textureLod(uNoise, vec3(p.xy, p.z * 0.22 + 0.12), 0.0).b * 0.72 + textureLod(uNoise, vec3(p.xy + 0.37, 0.55), 0.0).a * 0.34;
  float a = textureLod(uNoise, vec3(p.xy * 2.0 + 0.17, p.z * 0.5 + 0.3), 0.0).r;
  float b = textureLod(uNoise, vec3(p.xy * 5.0, p.z * 1.1), 1.0).r;
  float c = textureLod(uNoise, vec3(p.xy * 11.0, p.z * 2.3 + 0.5), 2.0).g;
  float top = 0.14 + 1.08 * smoothstep(0.34, 0.74, big);
  float d = (top - p.z) * 1.5 + (a - 0.58) * 1.25 + (b - 0.56) * 0.62 + (c - 0.45) * 0.2;
  return clamp(d * 1.7, 0.0, 1.0);
}
float sun(vec3 p, vec3 l) {
  float t = dens(p + l * 0.05) * 0.8 + dens(p + l * 0.13) * 1.0 + dens(p + l * 0.28) * 1.3;
  return exp(-t * 1.15);
}
void main() {
  float n = float(uSteps);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float T = 1.0;
  vec3 L = vec3(0.0);
  float H = 0.0;
  /* z is in units of cloud depth; sideways one tile is about ten of them. */
  const vec3 k = vec3(0.075, 0.075, 1.0);
  vec3 s0 = normalize(vec3(0.95, -0.34, 0.44)) * k;
  vec3 s1 = normalize(vec3(-0.40, 0.75, 0.75)) * k;
  vec3 s2 = normalize(vec3(0.95, 0.36, 0.42)) * k;
  for (int i = 0; i < uSteps; i++) {
    float z = 1.45 - (float(i) + jitter) / n * 1.45;
    vec3 p = vec3(vUv, z);
    float d = dens(p);
    if (d < 0.004) continue;
    float a = 1.0 - exp(-d * 11.0 / n * 1.45);
    L += T * a * vec3(sun(p, s0), sun(p, s1), sun(p, s2));
    H += T * a * z;
    T *= 1.0 - a;
    if (T < 0.02) break;
  }
  o = vec4(L, clamp(H * 0.8, 0.0, 1.0));
}`;

export const SEA_FS = `
in vec2 vUv;
uniform sampler2D uSea;
uniform sampler3D uNoise;
uniform mat3 uInv;
uniform vec2 uDrift;
uniform float uTime;
uniform float uAspect;
uniform vec3 uWeights;
uniform vec3 uDeep, uBody, uCrest, uGlow, uHaze;
uniform vec2 uGlowAt;
uniform vec2 uLens;
out vec4 o;
vec3 tint(vec4 s) {
  float l = dot(s.rgb, uWeights);
  vec3 c = mix(uDeep, uBody, smoothstep(0.02, 0.42, l * 0.75 + s.a * 0.32));
  return mix(c, uCrest, smoothstep(0.34, 0.95, l) * (0.25 + 0.6 * s.a));
}
void main() {
  vec2 w = (uInv * vec3(vUv * 2.0 - 1.0, 1.0)).xy;
  vec2 p = vec2(w.x, -w.y) * uLens.x + uDrift;
  vec2 sway = (vec2(texture(uNoise, vec3(p * 0.8, uTime * 0.006)).b, texture(uNoise, vec3(p * 0.8, 0.5 + uTime * 0.006)).b) - 0.5) * 0.02;
  vec4 far = texture(uSea, p * 0.71 + vec2(uTime * 0.0007, 0.31) + sway, 1.5);
  vec4 near = texture(uSea, p + vec2(uTime * 0.0013, uTime * 0.0003) + sway);
  vec3 c = mix(tint(far), uDeep, 0.35);
  float cover = smoothstep(0.16, 0.46, near.a);
  c = mix(c, tint(near), cover);
  c = mix(c, uHaze, 0.12);
  vec2 g = vUv - uGlowAt;
  g.x *= uAspect;
  float d = dot(g, g);
  float l = dot(near.rgb, uWeights);
  c += uGlow * (0.5 * exp(-d * 1.7) + 0.16 * exp(-d * 0.4)) * (0.5 + 0.8 * l);
  o = vec4(sqrt(max(c, 0.0)), 1.0);
}`;

/** Islands, lighthouses, trees: flat shaded, one draw call per sky. */
export const MESH_VS = `
${vertex(4)}
uniform mat3 uWorld;
uniform vec2 uUnit;
uniform vec2 uTilt;
uniform float uTime;
uniform float uLampH;
out vec3 vCol;
out vec3 vNor;
out vec3 vPos;
flat out vec2 vTag;
void main() {
  vec4 v0 = vert(0), v1 = vert(1), v2 = vert(2);
  vec3 aPos = v0.xyz;
  vec3 aNor = vec3(v0.w, v1.xy);
  vec3 aCol = vec3(v1.zw, v2.x);
  vec3 aOrg = v2.yzw;
  vec2 aTag = vert(3).xy;
  vec2 c = (uWorld * vec3(aOrg.xy, 1.0)).xy;
  float bob = aOrg.z > 0.0 ? sin(uTime * 0.7 + aOrg.z * 6.0) * 3.0 : 0.0;
  /* Lighthouses are placed by their lamp, everything else by its lawn. */
  float z = aPos.z - (aTag.x < 90.0 ? uLampH : 0.0);
  vec2 off = vec2(aPos.x, aPos.y * uTilt.y + z * uTilt.x + bob);
  float depth = aPos.z * uTilt.y - aPos.y * uTilt.x;
  gl_Position = vec4(c + off * uUnit, clamp(c.y * 0.12 - depth / 900.0, -0.95, 0.95), 1.0);
  vCol = aCol;
  vNor = aNor;
  vPos = aPos;
  vTag = aTag;
}`;

export const MESH_FS = `
in vec3 vCol;
in vec3 vNor;
in vec3 vPos;
flat in vec2 vTag;
uniform vec3 uSun, uSunDir, uAmbTop, uAmbLow, uHaze;
uniform vec3 uLampCol;
uniform float uLamp[24];
uniform float uLampH;
out vec4 o;
void main() {
  vec3 n = normalize(vNor);
  int id = int(vTag.x + 0.5);
  float on = id < 24 ? uLamp[id] : 0.0;
  vec3 light = mix(uAmbLow, uAmbTop, n.z * 0.5 + 0.5) + uSun * max(dot(n, uSunDir), 0.0);
  vec3 toLamp = vec3(0.0, 0.0, uLampH) - vPos;
  float d2 = dot(toLamp, toLamp);
  float face = max(dot(n, toLamp / sqrt(d2 + 1.0)), 0.0);
  light += uLampCol * on * face * 5200.0 / (d2 + 2600.0) * 0.55;
  vec3 c = vCol * light;
  float glow = vTag.y;
  if (glow > 1.5) c = mix(vec3(0.16, 0.14, 0.2), uLampCol * 2.4, on);
  else if (glow > 0.5) c += vCol * 1.5;
  float deep = smoothstep(-6.0, -165.0, vPos.z);
  c = mix(c, uHaze, deep * 0.92);
  o = vec4(sqrt(max(c, 0.0)), 1.0);
}`;

/** Gliders: folded paper, seen from above. */
export const GLIDER_VS = `
${vertex(3)}
uniform mat3 uWorld;
uniform vec2 uUnit;
uniform vec4 uAt;
uniform vec4 uTurn;
out vec3 vCol;
out vec3 vNor;
void main() {
  vec4 v0 = vert(0), v1 = vert(1);
  vec3 aPos = v0.xyz;
  vec3 aNor = vec3(v0.w, v1.xy);
  vec3 aCol = vec3(v1.zw, vert(2).x);
  vec2 c = (uWorld * vec3(uAt.xy, 1.0)).xy;
  float cr = cos(uTurn.z), sr = sin(uTurn.z);
  vec3 p = vec3(aPos.x, aPos.y * cr - aPos.z * sr, aPos.y * sr + aPos.z * cr);
  vec3 n = vec3(aNor.x, aNor.y * cr - aNor.z * sr, aNor.y * sr + aNor.z * cr);
  vec2 f = uTurn.xy;
  vec2 l = vec2(-f.y, f.x);
  vec2 off = f * p.x + l * p.y;
  off.y += p.z * 0.45;
  gl_Position = vec4(c + off * uAt.z * uUnit, 0.0, 1.0);
  vNor = vec3(f * n.x + l * n.y, n.z);
  vCol = aCol;
}`;

export const GLIDER_FS = `
in vec3 vCol;
in vec3 vNor;
uniform vec3 uSun, uSunDir, uAmbTop, uAmbLow, uLampCol;
uniform vec4 uTint;
uniform float uLit;
uniform float uFlat;
out vec4 o;
void main() {
  vec3 n = normalize(vNor);
  vec3 light = mix(uAmbLow, uAmbTop, n.z * 0.5 + 0.5) * 1.25 + uSun * (0.25 + 0.75 * max(dot(n, uSunDir), 0.0)) * 0.75;
  light = max(light, vec3(0.66, 0.72, 0.86));
  vec3 c = vCol * light;
  c += uLampCol * vCol * uLit * (0.9 + 0.9 * max(n.z, 0.0));
  c = mix(c, uTint.rgb, uFlat);
  o = vec4(sqrt(max(c, 0.0)) * uTint.a, uTint.a);
}`;

/** Soft shapes: 0 glow, 1 disc, 2 ring, 3 arc, 4 trail, 5 dashed ring, 6 shadow. Premultiplied. */
export const SPRITE_VS = `
${vertex(3)}
uniform mat3 uWorld;
out vec2 vUv;
out vec4 vCol;
flat out vec4 vArg;
void main() {
  vec4 v0 = vert(0);
  gl_Position = vec4((uWorld * vec3(v0.xy, 1.0)).xy, 0.0, 1.0);
  vUv = v0.zw;
  vCol = vert(1);
  vArg = vert(2);
}`;

export const SPRITE_FS = `
in vec2 vUv;
in vec4 vCol;
flat in vec4 vArg;
uniform float uLinear;
out vec4 o;
void main() {
  int kind = int(vArg.x + 0.5);
  float r = length(vUv);
  float a = 0.0;
  if (kind == 0) {
    float k = max(0.0, 1.0 - r);
    a = k * k * k * (0.55 + 0.45 * k) + 0.4 * exp(-r * r * 40.0) * step(r, 1.0);
  } else if (kind == 1) {
    float w = fwidth(r);
    a = 1.0 - smoothstep(1.0 - w * 1.5, 1.0, r);
  } else if (kind == 4) {
    a = pow(max(0.0, 1.0 - abs(vUv.y)), 1.3);
  } else if (kind == 6) {
    float k = max(0.0, 1.0 - r * r);
    a = k * k * k;
  } else {
    float w = fwidth(r) * 1.2;
    float half_ = vArg.y * 0.5;
    a = smoothstep(1.0, 1.0 - w, r) * smoothstep(1.0 - vArg.y - w, 1.0 - vArg.y, r);
    float ang = atan(vUv.x, vUv.y) / 6.2831853;
    ang = fract(ang + 1.0);
    if (kind == 3) {
      float e = w / 6.2831853;
      a *= 1.0 - smoothstep(vArg.z - e, vArg.z + e, ang);
    }
    if (kind == 5) {
      float q = abs(fract(ang * vArg.z + vArg.w) - 0.5) * 2.0;
      a *= smoothstep(0.42, 0.50, q);
    }
    a *= step(0.0001, half_);
  }
  a *= vCol.a;
  vec3 c = uLinear > 0.5 ? vCol.rgb : sqrt(vCol.rgb);
  o = vec4(c * a, a * vArg.w * float(kind != 5) + a * float(kind == 5));
}`;

const THROUGH = `
uniform vec4 uCloud[10];
uniform int uClouds;
uniform sampler3D uNoise;
/* Optical depth of the clouds between a lamp at a and the point p, in closed form. */
float through(vec2 a, vec2 p) {
  vec2 d = p - a;
  float L = length(d);
  vec2 u = d / max(L, 0.001);
  /* Ten tiles of noise in a full circle, so that there is no seam where the angle wraps around. */
  float ang = atan(u.y, u.x) * 1.5915494;
  float tau = 0.0;
  for (int i = 0; i < uClouds; i++) {
    vec4 c = uCloud[i];
    vec2 m = c.xy - a;
    float s = dot(m, u);
    float ripple = textureLod(uNoise, vec3(ang + float(i) * 0.31, c.x * 0.003, 0.4), 0.0).r;
    float R = c.z * (0.93 + 0.16 * ripple);
    float b2 = dot(m, m) - s * s;
    float R2 = R * R;
    if (b2 >= R2) continue;
    float h = sqrt(R2 - b2);
    float s0 = max(-h, -s);
    float s1 = min(L - s, h);
    if (s1 <= s0) continue;
    float k = 1.0 - b2 / R2;
    tau += c.w * (k * (s1 - s0) - (s1 * s1 * s1 - s0 * s0 * s0) / (3.0 * R2)) / R;
  }
  return tau;
}`;

export const BEAM_VS = `
uniform mat3 uWorld;
uniform vec4 uLampAt;
uniform vec4 uShape;
out vec2 vP;
void main() {
  /* Triangle strip: a narrow mouth behind the lamp, opening along the beam. */
  float far = float(gl_VertexID >> 1);
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float r = mix(-14.0, uShape.y, far);
  float w = mix(26.0, uShape.y * uShape.x * 1.5 + 34.0, far) * side;
  vec2 f = uLampAt.zw;
  vP = uLampAt.xy + f * r + vec2(-f.y, f.x) * w;
  gl_Position = vec4((uWorld * vec3(vP, 1.0)).xy, 0.0, 1.0);
}`;

export const BEAM_FS = `
in vec2 vP;
uniform vec4 uLampAt;
uniform vec4 uShape;
uniform vec3 uLampCol;
uniform float uTime;
out vec4 o;
${THROUGH}
void main() {
  vec2 d = vP - uLampAt.xy;
  float r = length(d);
  float along = dot(d, uLampAt.zw);
  float off = abs(d.x * uLampAt.w - d.y * uLampAt.z);
  float u = off / (max(along, 0.0) * uShape.x + 3.0);
  float edge = 1.0 - smoothstep(0.80, 1.06, u);
  float core = exp(-u * u * 2.6);
  float spill = exp(-u * u * 1.1) * (1.0 - smoothstep(1.0, 1.5, u)) * 0.10;
  float fall = 1.0 / (0.42 + r / 520.0);
  float end = 1.0 - smoothstep(uShape.y * 0.80, uShape.y * 0.985, r);
  float tau = through(uLampAt.xy, vP);
  float T = exp(-tau);
  float I = along > 0.0 ? (edge * (0.34 + 0.66 * core) + spill) * fall * end * uShape.z : 0.0;
  float dust = texture(uNoise, vec3(vP * 0.0021 + vec2(uTime * 0.010, -uTime * 0.004), uTime * 0.012)).b;
  float fine = texture(uNoise, vec3(vP * 0.0075 + vec2(-uTime * 0.012, 0.0), 0.5 + uTime * 0.018)).r;
  float haze = 0.74 + 0.48 * dust + 0.30 * (fine - 0.5);
  o = vec4(uLampCol * I * T * haze * 0.40, I * T);
}`;

/** Box/tent downsample used for both glow chains. */
export const DOWN_FS = `
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPx;
out vec4 o;
void main() {
  vec4 c = texture(uTex, vUv) * 0.25;
  c += texture(uTex, vUv + uPx * vec2(-1.0, -1.0)) * 0.125;
  c += texture(uTex, vUv + uPx * vec2(1.0, -1.0)) * 0.125;
  c += texture(uTex, vUv + uPx * vec2(-1.0, 1.0)) * 0.125;
  c += texture(uTex, vUv + uPx * vec2(1.0, 1.0)) * 0.125;
  c += (texture(uTex, vUv + uPx * vec2(0.0, 2.0)) + texture(uTex, vUv + uPx * vec2(2.0, 0.0))) * 0.0625;
  c += (texture(uTex, vUv - uPx * vec2(0.0, 2.0)) + texture(uTex, vUv - uPx * vec2(2.0, 0.0))) * 0.0625;
  o = c;
}`;

/** Upsample and add the next finer level. */
export const UP_FS = `
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPx;
uniform float uGain;
out vec4 o;
void main() {
  vec4 c = texture(uTex, vUv) * 4.0;
  c += (texture(uTex, vUv + vec2(uPx.x, 0.0)) + texture(uTex, vUv - vec2(uPx.x, 0.0))) * 2.0;
  c += (texture(uTex, vUv + vec2(0.0, uPx.y)) + texture(uTex, vUv - vec2(0.0, uPx.y))) * 2.0;
  c += texture(uTex, vUv + uPx) + texture(uTex, vUv - uPx);
  c += texture(uTex, vUv + vec2(uPx.x, -uPx.y)) + texture(uTex, vUv + vec2(-uPx.x, uPx.y));
  o = c / 16.0 * uGain;
}`;

export const CLOUD_VS = `
uniform mat3 uWorld;
uniform vec2 uUnit;
uniform vec4 uBody;
uniform float uPad;
out vec2 vQ;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  q *= uPad;
  vec2 c = (uWorld * vec3(uBody.xy, 1.0)).xy;
  gl_Position = vec4(c + q * uBody.z * uUnit, 0.0, 1.0);
  vQ = q;
}`;

/**
 * Player clouds, marched through the noise volume. Lamp light comes from the beam buffer: it lives
 * in the plane of play, so it is strongest halfway down and glows out through the matter in front.
 */
export const CLOUD_FS = `
in vec2 vQ;
uniform sampler3D uNoise;
uniform sampler2D uLight;
uniform sampler2D uSoft;
uniform vec2 uPxInv;
uniform vec4 uLook;
uniform vec4 uBody;
uniform vec3 uSun, uSunDir, uAmbTop, uAmbLow, uLampCol;
uniform vec4 uGlider[5];
uniform float uLining;
uniform vec3 uTone;
uniform int uSteps;
uniform vec2 uLod;
out vec4 o;
uniform vec4 uPuff[7];
float dens(vec3 p) {
  float t = uLook.x;
  float thin = uLook.z;
  /* A handful of round puffs gives the outline, the noise gives the fluff. */
  float far = 1.0 - length(p * vec3(1.0, 1.05, 1.2)) / 0.80;
  for (int i = 0; i < 7; i++) {
    vec4 q = uPuff[i];
    float h = 1.0 - length(p - q.xyz) / q.w;
    float k = clamp(0.5 + 0.5 * (h - far) / 0.16, 0.0, 1.0);
    far = mix(far, h, k) + 0.16 * k * (1.0 - k);
  }
  /* An old cloud wears away from the outside in; what still stands still stops the light. */
  far -= max(0.0, length(p) - 1.04 + thin * thin * 0.98) * 2.6;
  if (far < -0.55) return 0.0;
  vec3 q = p * uLook.y;
  float n = textureLod(uNoise, q * 0.62 + vec3(t * 0.012, -t * 0.020, uBody.w), uLod.x).r;
  float f = textureLod(uNoise, q * 1.45 + vec3(-t * 0.022, uBody.w, t * 0.03), uLod.y).g;
  float d = far * 1.75 + (n - 0.60) * (1.0 + thin) + (f - 0.48) * (0.62 + thin) - thin * 0.22;
  return clamp(d * 2.7, 0.0, 1.0);
}
void main() {
  if (dot(vQ, vQ) > 1.9) discard;
  vec2 uv = gl_FragCoord.xy * uPxInv;
  vec4 beam = texture(uLight, uv);
  vec4 soft = texture(uSoft, uv);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float n = float(uSteps);
  float dz = 2.2 / n;
  float T = 1.0;
  vec3 C = vec3(0.0);
  float rim = 0.0;
  for (int i = 0; i < uSteps; i++) {
    float z = 1.1 - (float(i) + jitter) * dz;
    vec3 p = vec3(vQ, z);
    if (dot(p, p) > 2.0) continue;
    float d = dens(p);
    if (d <= 0.003) continue;
    float s1 = dens(p + uSunDir * 0.16);
    float s2 = dens(p + uSunDir * 0.44);
    float shade = exp(-(s1 * 1.1 + s2 * 2.1));
    float high = clamp(0.46 + 0.36 * p.y + 0.36 * p.z, 0.0, 1.0);
    vec3 L = mix(uAmbLow, uAmbTop, high) * (0.58 + 0.62 * high) + uSun * shade * 0.80;
    L *= uTone;
    float plane = exp(-z * z * 5.0);
    L += uLampCol * (beam.a * plane * 1.25 + soft.a * (0.32 + 0.9 * plane));
    float a = 1.0 - exp(-d * dz * 7.5);
    C += T * a * L;
    rim += T * a * (1.0 - smoothstep(0.0, 0.55, d));
    T *= 1.0 - a;
    if (T < 0.02) break;
  }
  float A = 1.0 - T;
  /* A spark of silver runs along the edge of a cloud that has stopped two lights or more. */
  float edge = smoothstep(0.0, 0.45, A) * (1.0 - smoothstep(0.35, 1.0, A));
  C += vec3(0.80, 0.92, 1.15) * uLining * (edge * edge * 0.55 + rim * 0.42);
  /* Keep the gliders readable inside. */
  float hole = 1.0;
  for (int i = 0; i < 5; i++) {
    vec2 g = (uGlider[i].xy - vQ) / uGlider[i].z;
    hole = min(hole, 1.0 - uGlider[i].w * exp(-dot(g, g)));
  }
  float keep = hole * uLook.w;
  o = vec4(C * keep, A * keep);
}`;

/** Title lettering made of the same cloud matter; the mask texture holds the word. */
export const LETTER_VS = `
uniform mat3 uWorld;
uniform vec2 uUnit;
uniform vec4 uBody;
out vec2 vQ;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 c = (uWorld * vec3(uBody.xy, 1.0)).xy;
  gl_Position = vec4(c + q * uBody.zw * uUnit, 0.0, 1.0);
  vQ = q;
}`;

export const LETTER_FS = `
in vec2 vQ;
uniform sampler3D uNoise;
uniform sampler2D uLight;
uniform sampler2D uSoft;
uniform sampler2D uMask;
uniform vec2 uPxInv;
uniform vec4 uLook;
uniform vec4 uBody;
uniform vec3 uSun, uSunDir, uAmbTop, uAmbLow, uLampCol;
uniform int uSteps;
uniform vec2 uLod;
out vec4 o;
float dens(vec3 p) {
  float t = uLook.x;
  vec2 uv = vec2(p.x / uBody.z, p.y / uBody.w) * 0.5 + 0.5;
  vec2 m = textureLod(uMask, uv, 0.0).rg;
  if (m.g < 0.03) return 0.0;
  float z = p.z / 36.0;
  float n = textureLod(uNoise, p * 0.0070 + vec3(t * 0.010, -t * 0.014, 0.17), uLod.x).r;
  float f = textureLod(uNoise, p * 0.0215 + vec3(-t * 0.016, 0.4, t * 0.022), uLod.y).g;
  float d = (m.r - 0.46) * 2.3 - z * z * 0.62 + (n - 0.57) * 1.25 + (f - 0.48) * 0.85 - uLook.z * (1.6 + (n - 0.5) * 2.0);
  return clamp(d * 2.6, 0.0, 1.0) * smoothstep(0.03, 0.2, m.g);
}
void main() {
  vec2 uv = gl_FragCoord.xy * uPxInv;
  vec4 beam = texture(uLight, uv);
  vec4 soft = texture(uSoft, uv);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 w = vQ * uBody.zw;
  float n = float(uSteps);
  float dz = 92.0 / n;
  float T = 1.0;
  vec3 C = vec3(0.0);
  for (int i = 0; i < uSteps; i++) {
    float z = 46.0 - (float(i) + jitter) * dz;
    vec3 p = vec3(w, z);
    float d = dens(p);
    if (d <= 0.003) continue;
    float shade = exp(-(dens(p + uSunDir * 9.0) * 1.1 + dens(p + uSunDir * 25.0) * 2.0));
    float high = clamp(0.45 + z / 70.0 + 0.15 * vQ.y, 0.0, 1.0);
    vec3 L = mix(uAmbLow, uAmbTop, high) * (0.60 + 0.55 * high) + uSun * shade * 0.55;
    float plane = exp(-z * z / 900.0);
    L += uLampCol * (beam.a * plane * 1.7 + soft.a * (0.12 + 0.5 * plane));
    float a = 1.0 - exp(-d * dz * 0.085);
    C += T * a * L;
    T *= 1.0 - a;
    if (T < 0.02) break;
  }
  o = vec4(C * uLook.w, (1.0 - T) * uLook.w);
}`;

export const FINAL_FS = `
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uLight;
uniform sampler2D uSoft;
uniform sampler2D uClouds;
uniform sampler2D uBloom;
uniform vec3 uLampCol;
uniform vec4 uGrade;
uniform float uTime;
uniform vec2 uPx;
out vec4 o;
vec3 film(vec3 x) {
  /* Gentle shoulder that keeps hues: compress luminance, bleach only the very top. */
  float l = max(max(x.r, x.g), x.b);
  float k = 1.0 - exp(-l * 1.18);
  vec3 c = x * (k / max(l, 0.0001));
  float over = smoothstep(1.2, 5.0, l);
  return mix(c, vec3(k), over * 0.55);
}
void main() {
  vec4 s = texture(uScene, vUv);
  vec3 c = s.rgb * s.rgb;
  vec4 beam = texture(uLight, vUv);
  vec4 soft = texture(uSoft, vUv);
  vec4 cl = texture(uClouds, vUv + uPx * vec2(0.9, 0.35)) + texture(uClouds, vUv + uPx * vec2(-0.35, 0.9));
  cl += texture(uClouds, vUv + uPx * vec2(-0.9, -0.35)) + texture(uClouds, vUv + uPx * vec2(0.35, -0.9));
  /* Scene alpha is 0 where a glider sits on top of the clouds. */
  cl *= 0.25 * s.a;
  beam *= 0.35 + 0.65 * s.a;
  c *= 1.0 + soft.a * vec3(0.95, 0.8, 0.55);
  c *= 1.0 - clamp(beam.a * 0.46, 0.0, 0.70);
  c += beam.rgb;
  c = c * (1.0 - cl.a) + cl.rgb;
  c += texture(uBloom, vUv).rgb * (0.16 + 0.39 * s.a);
  vec2 q = vUv - 0.5;
  float vig = 1.0 - dot(q, q) * uGrade.x;
  c *= vig;
  c *= uGrade.y;
  c = film(c);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  float g = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(vec3(g), c, uGrade.z);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c = mix(c, vec3(0.90, 0.90, 0.975), uGrade.w);
  float noise = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(c + (noise - 0.5) / 160.0, 1.0);
}`;

/** Bright light that should bleed: beams plus whatever the clouds scatter. */
export const BRIGHT_FS = `
in vec2 vUv;
uniform sampler2D uLight;
uniform sampler2D uClouds;
out vec4 o;
void main() {
  vec4 b = texture(uLight, vUv);
  vec4 c = texture(uClouds, vUv);
  vec3 x = b.rgb * (1.0 - c.a) * 0.8 + c.rgb;
  float l = max(max(x.r, x.g), x.b);
  o = vec4(x * smoothstep(0.75, 2.2, l), 1.0);
}`;

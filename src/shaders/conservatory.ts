// The conservatory: one fullscreen triangle, one raymarched scene of five pots on two
// wooden surfaces -- three pots on a shelf behind, two on a table in front.
//
// Everything is a signed distance field; the shading is a metalness-roughness BRDF
// (GGX + Smith + Schlick) lit by one key light with soft shadows, a fill, and a
// procedural studio environment: the metals get their look from reflecting it, the
// way PBR metals do in a three.js scene with an HDR env map.
//
// Specimens (kinds): 0 Mandelbulb, 1 Julia bulb, 2 Menger sponge, 3 L-system tree,
// 4 fern in crozier. The last two are segment-capsule plants whose tips fork and
// lengthen as the season's growth front walks up the branches.
//
// Look-dev rules taken from the research (see README sources):
// - metal has no diffuse; its colour is the environment's, tinted by F0;
// - brushed steel: grain frame + anisotropic Ward sheen stretched ACROSS the brushing;
// - wood: a log model -- growth rings as nested cylinders around a drifting pith,
//   earlywood/latewood bands, fibre streaks, sheen stretched along the fibres;
// - albedos stay inside physical bounds (no pure black, no pure white);
// - ACES tone mapping, exposure tuned for the dynamic range;
// - contact shadows and AO so pots sit ON their surfaces, not near them.

export const VERT = `#version 300 es
void main() {
  // Fullscreen triangle from gl_VertexID, no vertex buffer needed.
  vec2 uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

// FXAA over the raymarched frame: sphere-traced silhouettes have no geometry edges
// for MSAA to resolve, so the jaggies live in the colour buffer and get blurred here.
// Classic compact preset: bail on flat areas, else blur along the edge direction.
export const FXAA_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 px = 1.0 / u_res;
  vec3 rgbM = texture(u_tex, uv).rgb;
  float lM = luma(rgbM);
  float lNW = luma(texture(u_tex, uv + px * vec2(-1.0, -1.0)).rgb);
  float lNE = luma(texture(u_tex, uv + px * vec2(1.0, -1.0)).rgb);
  float lSW = luma(texture(u_tex, uv + px * vec2(-1.0, 1.0)).rgb);
  float lSE = luma(texture(u_tex, uv + px * vec2(1.0, 1.0)).rgb);
  float rangeMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  float rangeMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float range = rangeMax - rangeMin;
  if (range < max(0.0312, rangeMax * 0.125)) {
    outColor = vec4(rgbM, 1.0);
    return;
  }
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lSW + lSE) - (lNW + lNE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.0625, 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = min(vec2(4.0), max(vec2(-4.0), dir * rcpDirMin)) * px;
  vec3 rgbA = 0.5 * (
    texture(u_tex, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture(u_tex, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(u_tex, uv + dir * -0.5).rgb +
    texture(u_tex, uv + dir * 0.5).rgb);
  float lumaB = luma(rgbB);
  outColor = vec4((lumaB < rangeMin || lumaB > rangeMax) ? rgbA : rgbB, 1.0);
}
`;

export const FRAG = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_season;      // 0..1, scrubbed by hand: bud -> leaf-out -> full -> senescence -> dormant
uniform int u_steps;         // march budget; the quality tier drops it when frames run long
uniform vec3 u_potPos[5];    // bench position of each pot: x, surface height, z
uniform vec3 u_ro;           // camera position, from the orbit view (state.ts)
uniform vec3 u_fw;           // camera forward, same source
uniform int u_kind[5];       // specimen family per pot
uniform vec4 u_par[5];       // x: shape parameter
uniform vec4 u_par2[5];      // x: growth 0..1.2
uniform vec3 u_palA[5];      // plant palette per pot: base, tip, glow
uniform vec3 u_palB[5];
uniform vec3 u_palC[5];

out vec4 outColor;

#define MAX_STEPS 110
#define MAX_DIST 30.0
#define MB_ITERS 7
#define QJ_ITERS 9
#define MEN_ITERS 4
#define TREECAP 40
#define FERNCAP 16
#define PI 3.141592653589793

const float POT_H = 0.62;
const float POT_RT = 0.30;
const float POT_RB = 0.23;
const float PLANT_S = 0.40;   // world units per local unit

// Table (front row) and shelf (back row): wood, real sizes.
const vec3 TABLE_C = vec3(0.0, 0.75, 0.55);
const vec3 TABLE_H = vec3(1.35, 0.035, 0.55);
const vec3 SHELF_C = vec3(0.0, 1.53, -1.15);
const vec3 SHELF_H = vec3(1.75, 0.03, 0.42);

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float dot2(vec2 v) { return dot(v, v); }

float sdBox3(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// Inigo Quilez's capped cone: r1 at the bottom, r2 at the top, half-height h.
float sdCappedCone(vec3 p, float h, float r1, float r2) {
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h);
  vec2 k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot2(k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot2(ca), dot2(cb)));
}

float sdCappedCylinder(vec3 p, float h, float r) {
  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

float sdSeg(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float hash13(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash13(vec3(i, 1.0));
  float b = hash13(vec3(i + vec2(1.0, 0.0), 1.0));
  float c = hash13(vec3(i + vec2(0.0, 1.0), 1.0));
  float d = hash13(vec3(i + vec2(1.0, 1.0), 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Mandelbulb, scalar running derivative (White / Nylander, 2009).
float mapMB(vec3 p, float power) {
  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  for (int i = 0; i < MB_ITERS; i++) {
    r = length(z);
    if (r > 2.0) break;
    float theta = acos(clamp(z.z / r, -1.0, 1.0));
    float phi = atan(z.y, z.x);
    dr = pow(r, power - 1.0) * power * dr + 1.0;
    float zr = pow(r, power);
    theta *= power;
    phi *= power;
    z = zr * vec3(sin(theta) * cos(phi), sin(phi) * sin(theta), cos(theta)) + p;
  }
  return 0.5 * log(max(r, 1.0001)) * r / dr;
}

// Julia bulb: the Mandelbulb iteration with the constant held constant.
float mapMBJ(vec3 p, vec3 c, float power) {
  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  for (int i = 0; i < QJ_ITERS; i++) {
    r = length(z);
    if (r > 2.0) break;
    float theta = acos(clamp(z.z / r, -1.0, 1.0));
    float phi = atan(z.y, z.x);
    dr = pow(r, power - 1.0) * power * dr + 1.0;
    float zr = pow(r, power);
    theta *= power;
    phi *= power;
    z = zr * vec3(sin(theta) * cos(phi), sin(phi) * sin(theta), cos(theta)) + c;
  }
  return 0.5 * log(max(r, 1.0001)) * r / dr;
}

// Menger sponge: the classic mod-fold distance estimate (Menger, 1926).
float mapMEN(vec3 p, float rotY) {
  p.xz = rot(rotY) * p.xz;
  float s = 1.0;
  float d = sdBox3(p, vec3(1.0));
  for (int i = 0; i < MEN_ITERS; i++) {
    vec3 a = mod(p * s, 2.0) - 1.0;
    s *= 3.0;
    vec3 r = abs(1.0 - 3.0 * abs(a));
    float da = max(r.x, r.y);
    float db = max(r.y, r.z);
    float dc = max(r.z, r.x);
    d = max(d, (min(da, min(db, dc)) - 1.0) / s);
  }
  return d;
}

// L-system tree as a breadth-first capsule queue; a tip only forks once its own
// growth has passed 0.55, so scrubbing the season walks the growth front up.
float mapTree(vec3 p, float ang, float growth) {
  vec3 A[TREECAP];
  vec3 D[TREECAP];
  float L[TREECAP];
  float G[TREECAP];
  float GEN[TREECAP];
  int cnt = 0;
  float g0 = smoothstep(0.0, 0.45, growth);
  A[0] = vec3(0.0);
  D[0] = vec3(0.0, 1.0, 0.0);
  L[0] = 0.85 * g0;
  G[0] = g0;
  GEN[0] = 0.0;
  cnt = 1;
  float best = 1e9;
  for (int i = 0; i < TREECAP; i++) {
    if (i >= cnt) break;
    float g = G[i];
    if (g < 0.02) continue;
    float gen = GEN[i];
    vec3 b = A[i] + D[i] * L[i];
    float r = 0.12 * pow(0.68, gen);
    best = min(best, sdSeg(p, A[i], b, r));
    if (g > 0.55 && gen < 3.0 && cnt < TREECAP - 2) {
      float gc = smoothstep((gen + 1.0) * 0.22, (gen + 1.0) * 0.22 + 0.45, growth);
      vec3 ref = abs(D[i].x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
      vec3 t = normalize(cross(D[i], ref));
      for (int j = 0; j < 3; j++) {
        float ph = float(j) * 2.0944 + gen * 0.7;
        vec3 ax = t * cos(ph) + cross(D[i], t) * sin(ph);
        vec3 cd = normalize(D[i] * cos(ang) + ax * sin(ang));
        A[cnt] = b;
        D[cnt] = cd;
        L[cnt] = 0.85 * pow(0.72, gen + 1.0) * gc;
        G[cnt] = gc;
        GEN[cnt] = gen + 1.0;
        cnt++;
      }
    }
  }
  return best;
}

// Fern: a curving rachis chain with a pair of pinnae at each middle node.
float mapFern(vec3 p, float ang, float growth) {
  vec3 A[FERNCAP];
  vec3 D[FERNCAP];
  float L[FERNCAP];
  float G[FERNCAP];
  float GEN[FERNCAP];
  int cnt = 0;
  vec3 d = vec3(0.0, 1.0, 0.0);
  vec3 pos = vec3(0.0);
  const float curve = 0.14;
  for (int n = 0; n < 6; n++) {
    float gn = smoothstep(float(n) * 0.12, float(n) * 0.12 + 0.5, growth);
    float len = 0.34 * gn;
    A[cnt] = pos;
    D[cnt] = d;
    L[cnt] = len;
    G[cnt] = gn;
    GEN[cnt] = 0.0;
    cnt++;
    pos = pos + d * len;
    if (n >= 1 && n <= 4 && cnt < FERNCAP - 2) {
      float gp = smoothstep(float(n) * 0.12 + 0.2, float(n) * 0.12 + 0.7, growth);
      float plen = (0.30 - float(n) * 0.05) * gp;
      float pang = ang * (0.35 + 0.65 * gp);
      for (int s = 0; s < 2; s++) {
        float side = s == 0 ? 1.0 : -1.0;
        vec3 ax = normalize(cross(d, vec3(side, 0.0, 0.0)));
        vec3 cd = normalize(d * cos(pang) + ax * sin(pang));
        A[cnt] = pos;
        D[cnt] = cd;
        L[cnt] = plen;
        G[cnt] = gp;
        GEN[cnt] = 1.0;
        cnt++;
      }
    }
    d = normalize(vec3(d.x, d.y * cos(curve) - d.z * sin(curve), d.y * sin(curve) + d.z * cos(curve)));
  }
  float best = 1e9;
  for (int i = 0; i < FERNCAP; i++) {
    if (i >= cnt) break;
    if (G[i] < 0.02) continue;
    float r = GEN[i] < 0.5 ? 0.07 : 0.04;
    best = min(best, sdSeg(p, A[i], A[i] + D[i] * L[i], r));
  }
  return best;
}

// The whole scene as (distance, materialId): 0 floor, 1 steel pot, 2 soil,
// 3+i plant i, 4 wood (table and shelf).
vec2 map(vec3 p) {
  vec2 res = vec2(p.y, 0.0);

  // Table: slab plus four legs.
  float dWood = sdBox3(p - TABLE_C, TABLE_H);
  for (int lx = -1; lx <= 1; lx += 2) {
    for (int lz = -1; lz <= 1; lz += 2) {
      vec3 c = vec3(1.2 * float(lx), 0.375, TABLE_C.z + 0.47 * float(lz));
      dWood = min(dWood, sdBox3(p - c, vec3(0.045, 0.375, 0.045)));
    }
  }
  // Shelf: slab on two side panels.
  dWood = min(dWood, sdBox3(p - SHELF_C, SHELF_H));
  for (int sx = -1; sx <= 1; sx += 2) {
    vec3 c = vec3(1.72 * float(sx), 0.78, SHELF_C.z);
    dWood = min(dWood, sdBox3(p - c, vec3(0.035, 0.78, 0.40)));
  }
  if (dWood < res.x) res = vec2(dWood, 4.0);

  for (int i = 0; i < 5; i++) {
    vec3 q = p - u_potPos[i];

    // Stainless pot: a shell (outer cone minus inner cavity), rolled rim.
    float outer = sdCappedCone(q - vec3(0.0, POT_H * 0.5, 0.0), POT_H * 0.5, POT_RB, POT_RT);
    float inner = sdCappedCone(q - vec3(0.0, POT_H * 0.72, 0.0), POT_H * 0.42, POT_RB * 0.72, POT_RT * 0.94);
    float dPot = max(outer, -inner);
    float dRim = sdTorus(q - vec3(0.0, POT_H - 0.015, 0.0), vec2(POT_RT + 0.004, 0.028));
    float d = min(dPot, dRim);
    if (d < res.x) res = vec2(d, 1.0);

    // Soil fills the cavity up to just below the rim.
    float dSoil = sdCappedCylinder(q - vec3(0.0, POT_H - 0.10, 0.0), 0.06, POT_RT - 0.025);
    if (dSoil < res.x) res = vec2(dSoil, 2.0);

    // Plant: the DE usually only runs inside a bounding sphere. DE-type specimens are
    // centred on their base, so they sit half-sunk in the pot; plants root at the soil.
    int k = u_kind[i];
    float g = clamp(u_par2[i].x, 0.0, k < 3 ? 1.2 : 2.4);
    // The Menger cube is centred on its origin and flat-bottomed: seat it ON the rim
    // (baseY = POT_H, cube lifted by sz below) or its lower half embeds in the tapering
    // pot wall. The blobs and plants keep their half-sunk / rooted seats.
    float baseY = k == 2 ? POT_H : POT_H - (k < 3 ? 0.02 : 0.06);
    vec3 bc = u_potPos[i] + vec3(0.0, POT_H + 0.34, 0.0);
    float bound = length(p - bc) - 0.62;
    if (bound < 0.35) {
      vec3 lp = p - (u_potPos[i] + vec3(0.0, baseY, 0.0));
      float sz;
      float df;
      if (k == 0) {
        sz = PLANT_S * (0.55 + 0.45 * g);
        df = mapMB(lp / sz, u_par[i].x) * sz;
      } else if (k == 1) {
        sz = PLANT_S * 0.6;
        float a = u_par[i].x;
        vec3 c = 0.55 * vec3(sin(a), cos(a), 0.4 * sin(2.0 * a));
        df = mapMBJ(lp / sz, c, 8.0) * sz;
      } else if (k == 2) {
        sz = PLANT_S * 0.62 * (0.5 + 0.5 * g);
        lp.y -= sz; // cube bottom on the rim plane, footprint inside the mouth
        df = mapMEN(lp / sz, u_par[i].x) * sz;
      } else if (k == 3) {
        sz = PLANT_S;
        lp.xz = rot(sin(u_time * 0.6) * 0.03) * lp.xz;
        df = mapTree(lp / sz, u_par[i].x, g) * sz;
      } else {
        sz = PLANT_S;
        lp.xz = rot(sin(u_time * 0.6 + 1.7) * 0.04) * lp.xz;
        df = mapFern(lp / sz, u_par[i].x, g) * sz;
      }
      if (df < res.x) res = vec2(df, 3.0 + float(i));
    }
  }
  return res;
}

vec3 calcNormal(vec3 p, float t) {
  const vec2 k = vec2(1.0, -1.0);
  float h = 0.0006 * max(t, 1.0);
  return normalize(
    k.xyy * map(p + k.xyy * h).x +
    k.yyx * map(p + k.yyx * h).x +
    k.yxy * map(p + k.yxy * h).x +
    k.xxx * map(p + k.xxx * h).x
  );
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.01 + 0.09 * float(i) / 4.0;
    float d = map(p + n * h).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.2 * occ, 0.0, 1.0);
}

float softShadow(vec3 ro, vec3 rd, float tmax) {
  float res = 1.0;
  float t = 0.02;
  for (int i = 0; i < 24; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.015, 0.22);
    if (res < 0.004 || t > tmax) break;
  }
  return clamp(res, 0.0, 1.0);
}

// --- the studio environment: what metals reflect ---
vec3 envColor(vec3 r, float rough) {
  float y = r.y;
  vec3 sharp = mix(vec3(0.17, 0.14, 0.11), vec3(0.52, 0.53, 0.55), smoothstep(-0.55, 0.02, y));
  // A bright window band around eye level: the streak that runs down brushed
  // cylinders, whose reflections sit near the horizontal.
  sharp += vec3(0.55, 0.55, 0.57) * smoothstep(-0.35, -0.15, y) * (1.0 - smoothstep(0.22, 0.42, y));
  sharp = mix(sharp, vec3(1.5, 1.52, 1.55), smoothstep(0.42, 0.85, y));
  vec3 keyDir = normalize(vec3(-0.45, 0.85, 0.55));
  sharp += vec3(3.2, 2.9, 2.4) * pow(max(dot(r, keyDir), 0.0), mix(10.0, 90.0, 1.0 - rough));
  // A softbox behind the camera: what a mirror cylinder actually shows you.
  sharp += vec3(1.3, 1.27, 1.22) * pow(max(dot(r, normalize(vec3(0.25, 0.45, 0.85))), 0.0), 5.0);
  // The blurred twin: the same room averaged, for rough surfaces (a poor man's PMREM).
  vec3 blur = mix(vec3(0.10), vec3(0.55), smoothstep(-0.6, 0.9, y));
  blur += vec3(0.40, 0.37, 0.32) * pow(max(dot(r, keyDir), 0.0), 4.0);
  return mix(sharp, blur, clamp(rough * 1.25, 0.0, 1.0));
}

// Ward anisotropic sheen: stretched across the grain when aB > aT.
float ward(vec3 H, vec3 n, vec3 T, float aT, float aB) {
  vec3 B = cross(n, T);
  float hT = dot(H, T);
  float hB = dot(H, B);
  float hN = max(dot(H, n), 0.06);
  return exp(-(hT * hT / (aT * aT) + hB * hB / (aB * aB)) / (hN * hN));
}

float D_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = (NoH * a2 - NoH) * NoH + 1.0;
  return a2 / (PI * d * d);
}

float V_Smith(float NoV, float NoL, float a) {
  float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-4);
}

vec3 F_Schlick(vec3 f0, float VoH) {
  return f0 + (1.0 - f0) * pow(clamp(1.0 - VoH, 0.0, 1.0), 5.0);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// The lab wall: a cool graded room, darker than before so the shelf reads against it.
vec3 bg(vec3 rd) {
  float g = rd.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.12, 0.14, 0.17), vec3(0.38, 0.41, 0.46), g);
  float glow = pow(max(dot(rd, normalize(vec3(-0.6, 0.5, 0.4))), 0.0), 6.0);
  c += glow * vec3(0.16, 0.15, 0.13);
  return c;
}

// Wood: a slice through a virtual log. Rings are nested cylinders around a pith
// that drifts along the board, so flatsawn faces show stripes that open into
// cathedral arches where the drift turns; earlywood pale, latewood dark and
// denser; fibre streaks along the grain; sheen stretched along the fibres.
vec4 wood(vec3 p) {
  float drift = 0.4 * sin(p.x * 0.21 + 1.3) + 0.25 * (vnoise(vec2(p.x * 0.6, 3.7)) - 0.5);
  float r = length(vec2(p.y + 2.3, p.z - 0.15 + drift * 0.35));
  float ring = r * 3.4 + 0.8 * sin(r * 3.0 + p.x * 0.35) + 0.5 * (vnoise(vec2(r * 1.4, p.x * 0.4)) - 0.5);
  float ri = floor(ring);
  float fr = fract(ring);
  float rj = hash13(vec3(ri, 3.0, 7.0));
  float lateStart = 0.72 + 0.16 * rj;
  float late = smoothstep(lateStart - 0.10, lateStart + 0.05, fr);
  late *= 0.75 + 0.35 * rj;
  // fibre streaks along x, fine across z
  float fibre =
    vnoise(vec2(p.x * 2.0, p.z * 170.0)) * 0.5 +
    vnoise(vec2(p.x * 5.0, p.z * 420.0 + 8.0)) * 0.3 +
    vnoise(vec2(p.x * 0.8, p.z * 60.0 + 3.0)) * 0.2 - 0.5;
  vec3 early = vec3(0.34, 0.22, 0.12);
  vec3 lateC = vec3(0.24, 0.15, 0.09);
  vec3 albedo = mix(early, lateC, clamp(late, 0.0, 1.0));
  albedo *= 0.94 + 0.12 * fibre;
  albedo *= 0.96 + 0.08 * vnoise(vec2(p.x * 30.0, p.z * 300.0));
  albedo = mix(albedo, albedo * vec3(1.05, 0.98, 0.9), 0.35);
  float rough = 0.38 - 0.10 * late + 0.04 * fibre;
  return vec4(albedo, clamp(rough, 0.12, 0.7));
}

vec3 shade(vec3 p, vec3 rd, float mat, float t) {
  vec3 n = calcNormal(p, t);
  float ao = calcAO(p, n);

  vec3 albedo;
  float rough;
  float metal;
  vec3 T = vec3(1.0, 0.0, 0.0);   // grain/brush direction for the anisotropic sheen
  vec2 anisoA = vec2(0.0);        // Ward alphas: (along T, across T)
  float aniso = 0.0;

  if (mat < 0.5) {
    // Floor: dark sealed concrete, speckled.
    float sp = hash13(floor(p * 70.0));
    albedo = vec3(0.125, 0.13, 0.14) + (sp - 0.5) * 0.03;
    rough = 0.55;
    metal = 0.0;
  } else if (mat < 1.5) {
    // Burnished stainless: brushed vertically, mirror-ish, tinted F0.
    float grain =
      vnoise(vec2((p.x + p.z) * 160.0, p.y * 5.0)) * 0.6 +
      vnoise(vec2((p.x - p.z) * 160.0, p.y * 5.0 + 4.0)) * 0.4;
    albedo = vec3(0.56, 0.57, 0.58);
    rough = 0.20 + (grain - 0.5) * 0.08;
    metal = 1.0;
    // Circular brushing: the tangent runs around the pot, so the sheen stretches
    // vertically down it -- the streak burnished steel is known for.
    T = normalize(cross(vec3(0.0, 1.0, 0.0), n) + vec3(1e-4, 0.0, 0.0));
    anisoA = vec2(0.05, 0.30);
    aniso = 1.0;
  } else if (mat < 2.5) {
    // Soil.
    float sp = hash13(floor(p * 90.0));
    albedo = vec3(0.11, 0.085, 0.065) + (sp - 0.5) * 0.05;
    rough = 0.95;
    metal = 0.0;
  } else if (mat < 3.5) {
    albedo = vec3(0.2);
    rough = 0.6;
    metal = 0.0;
  } else if (mat < 4.5) {
    // Wood: table and shelf.
    vec4 w = wood(p);
    albedo = w.rgb;
    rough = w.a;
    metal = 0.0;
    T = vec3(1.0, 0.0, 0.0);
    anisoA = vec2(1.2, 0.16);
    aniso = 0.6;
  } else {
    // Plant: height gradient through this pot's palette, glowing tips.
    int pot = int(mat - 3.0);
    float baseY = u_potPos[pot].y + POT_H - 0.10;
    float h = clamp((p.y - baseY) / 0.75, 0.0, 1.0);
    albedo = mix(u_palA[pot], u_palB[pot], smoothstep(0.05, 0.95, h));
    albedo += u_palC[pot] * pow(h, 3.0) * 0.6;
    rough = 0.55;
    metal = 0.0;
  }

  vec3 l1 = normalize(vec3(-0.45, 0.85, 0.55));
  vec3 l2 = normalize(vec3(0.7, 0.2, -0.4));
  float sh = softShadow(p + n * 0.015, l1, 6.0);
  float diff1 = max(dot(n, l1), 0.0) * sh;
  float diff2 = max(dot(n, l2), 0.0);
  vec3 hemi = mix(vec3(0.10, 0.10, 0.11), vec3(0.22, 0.24, 0.27), n.y * 0.5 + 0.5);

  vec3 f0 = mix(vec3(0.04), albedo, metal);
  vec3 col = albedo * (1.0 - metal) * (diff1 * vec3(1.0, 0.96, 0.90) * 2.6 + diff2 * vec3(0.55, 0.5, 0.45) * 0.5 + hemi);

  // GGX key specular.
  vec3 h1 = normalize(l1 - rd);
  float NoH = max(dot(n, h1), 0.0);
  float NoV = max(dot(n, -rd), 0.0);
  float NoL = max(dot(n, l1), 0.0);
  float a = max(rough * rough, 0.002);
  vec3 F = F_Schlick(f0, max(dot(h1, -rd), 0.0));
  vec3 spec = D_GGX(NoH, a) * V_Smith(NoV, NoL, a) * F * diff1 * vec3(1.0, 0.96, 0.90) * 2.6;
  col += spec;

  // Anisotropic sheen: the brushed/wood grain signature.
  if (aniso > 0.0) {
    float w = ward(h1, n, T, anisoA.x, anisoA.y);
    col += vec3(1.0, 0.97, 0.92) * w * (1.0 - rough) * aniso * sh * 2.2;
    float w2 = ward(h1, n, T, anisoA.x * 1.6, anisoA.y * 1.6);
    col += envColor(reflect(rd, n), rough) * w2 * aniso * 0.35;
  }

  // Environment: metals reflect it whole; dielectrics a fresnel sliver of it.
  vec3 r = reflect(rd, n);
  vec3 env = envColor(r, rough);
  float fres = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
  col += env * mix(f0, vec3(1.0), metal * 0.0) * (metal > 0.5 ? (1.0 - rough * 0.6) * 1.2 : fres * 0.5);

  col *= ao;
  return col;
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - u_resolution) / u_resolution.y;

  // Camera: the orbit view, uploaded from state.ts so the DOM overlay and the
  // raymarcher agree; portrait aspects get a wider lens and a pull-back.
  float aspect = u_resolution.x / u_resolution.y;
  float portrait = step(aspect, 1.2);
  vec3 ro = u_ro;
  vec3 fw = normalize(u_fw);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  float focal = mix(1.9, 1.3, portrait);
  vec3 rd = normalize(uv.x * rt + uv.y * up + focal * fw);

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= u_steps) break;
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0005 * t + 0.0003) {
      mat = h.y;
      break;
    }
    t += h.x * 0.95;
    if (t > MAX_DIST) break;
  }

  vec3 col;
  if (mat < 0.0) {
    col = bg(rd);
  } else {
    col = shade(ro + rd * t, rd, mat, t);
    // A whisper of fog: depth without the haze that washed the old scene out.
    col = mix(col, bg(rd), 1.0 - exp(-0.004 * t * t));
  }

  col = aces(col * 0.70);
  // A whisper of vignette so the eye stays on the shelf.
  col *= 1.0 - 0.22 * pow(clamp(length(uv * vec2(0.75, 1.0)) / 1.6, 0.0, 1.0), 2.0);
  col = pow(col, vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}
`;
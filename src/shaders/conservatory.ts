// The conservatory: one fullscreen triangle, one raymarched scene of five pots.
//
// Everything is a signed distance field: the lab bench is a half-space, each pot is a
// cone shell with a torus rim, and each specimen is a distance-estimated fractal or a
// segment-capsule plant:
//   0 Mandelbulb      -- z -> z^n + c in triplex form (White / Nylander, 2009)
//   1 Mandelbox       -- box fold + sphere fold (Lowe, 2010)
//   2 Menger sponge   -- 20 copies at 1/3 scale (Menger, 1926)
//   3 L-system tree   -- branching capsules, tips grow in with the season (Lindenmayer, 1968)
//   4 fern            -- rachis chain with pinnae, unfurling with the season
//
// Rules taken from the research (see README):
// - hit tolerance scales with distance (EPS * t) so far pixels do not shimmer;
// - each plant's DE only runs inside its bounding sphere;
// - normals use the four-tap tetrahedron trick;
// - highp everywhere (fractal detail dies at medium precision).

export const VERT = `#version 300 es
void main() {
  // Fullscreen triangle from gl_VertexID, no vertex buffer needed.
  vec2 uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FRAG = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_season;      // 0..1, scrubbed by hand: bud -> leaf-out -> full -> senescence -> dormant
uniform int u_steps;         // march budget; the quality tier drops it when frames run long
uniform float u_potX[5];     // bench position of each pot
uniform int u_kind[5];       // specimen family per pot
uniform vec4 u_par[5];       // x: shape parameter (power / fold scale / twist / branch angle)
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
#define TREECAP 16
#define FERNCAP 16

const float POT_H = 0.78;
const float POT_RT = 0.52;
const float POT_RB = 0.40;
const float SOIL_Y = POT_H - 0.14;
const float PLANT_S = 0.46;   // world units per local unit

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float dot2(vec2 v) { return dot(v, v); }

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

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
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

// Julia bulb: the Mandelbulb iteration with the constant kept constant (z -> z^n + c
// instead of z -> z^n + p), so the specimen is a slice of the Julia family rather than
// the Mandelbrot family. Same distance estimate as the Mandelbulb (DEM/J:
// delta = 1/2 log r * r / |z'|), which is the robust half of the family; the slider
// walks c around a circle of radius 0.55.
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
  float d = sdBox(p, vec3(1.0));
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

// L-system tree as a breadth-first capsule queue: a trunk, then three children per tip,
// three generations deep. A tip only forks once its own growth has passed 0.55, so
// scrubbing the season walks the growth front up the branches.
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
    float r = 0.10 * pow(0.68, gen);
    best = min(best, sdSeg(p, A[i], b, r));
    if (g > 0.55 && gen < 3.0 && cnt < TREECAP - 2) {
      float gc = smoothstep((gen + 1.0) * 0.22, (gen + 1.0) * 0.22 + 0.45, growth);
      vec3 ref = abs(D[i].x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
      vec3 t = normalize(cross(D[i], ref));
      for (int j = 0; j < 2; j++) {
        float ph = float(j) * 3.1416 + gen * 0.7;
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

// Fern: a curving rachis chain with a pair of pinnae at each middle node. Pinnae
// lengthen and swing open with growth (circinate vernation, roughly).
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
    float r = GEN[i] < 0.5 ? 0.05 : 0.030;
    best = min(best, sdSeg(p, A[i], A[i] + D[i] * L[i], r));
  }
  return best;
}

// The whole scene as (distance, materialId): 0 bench, 1 pot, 2 soil, 3+i plant i.
vec2 map(vec3 p) {
  vec2 res = vec2(p.y, 0.0);
  for (int i = 0; i < 5; i++) {
    vec3 q = p - vec3(u_potX[i], 0.0, 0.0);

    // Stainless pot: a shell (outer cone minus inner cavity), rolled rim.
    float outer = sdCappedCone(q - vec3(0.0, POT_H * 0.5, 0.0), POT_H * 0.5, POT_RB, POT_RT);
    float inner = sdCappedCone(q - vec3(0.0, 0.55, 0.0), 0.55, 0.30, 0.56);
    float dPot = max(outer, -inner);
    float dRim = sdTorus(q - vec3(0.0, POT_H - 0.02, 0.0), vec2(POT_RT + 0.005, 0.04));
    float d = min(dPot, dRim);
    if (d < res.x) res = vec2(d, 1.0);

    // Soil fills the cavity up to just below the rim.
    float dSoil = sdCappedCylinder(q - vec3(0.0, POT_H - 0.16, 0.0), 0.10, POT_RT - 0.04);
    if (dSoil < res.x) res = vec2(dSoil, 2.0);

    // Plant: the DE usually only runs inside a bounding sphere.
    int k = u_kind[i];
    float g = clamp(u_par2[i].x, 0.0, 1.2);
    float baseY = SOIL_Y - 0.05 + (k < 3 ? 0.45 : 0.0);
    vec3 bc = vec3(u_potX[i], SOIL_Y + 0.45, 0.0);
    float bound = length(p - bc) - 0.78;
    if (bound < 0.4) {
      vec3 lp = p - vec3(u_potX[i], baseY, 0.0);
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
        df = mapMEN(lp / sz, u_par[i].x) * sz;
      } else if (k == 3) {
        sz = PLANT_S;
        lp.xz = rot(sin(u_time * 0.6) * 0.03) * lp.xz;   // gentle breath of air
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
  float h = 0.0008 * max(t, 1.0);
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
    float h = 0.01 + 0.11 * float(i) / 4.0;
    float d = map(p + n * h).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.6 * occ, 0.0, 1.0);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// The lab: a cool graded wall with one soft window glow, upper left.
vec3 bg(vec3 rd) {
  float g = rd.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.30, 0.33, 0.38), vec3(0.62, 0.66, 0.71), g);
  float glow = pow(max(dot(rd, normalize(vec3(-0.6, 0.5, 0.4))), 0.0), 8.0);
  c += glow * vec3(0.20, 0.19, 0.17);
  return c;
}

vec3 shade(vec3 p, vec3 rd, float mat, float t) {
  vec3 n = calcNormal(p, t);
  float ao = calcAO(p, n);

  vec3 albedo;
  float rough;
  float metal;

  if (mat < 0.5) {
    // Bench: pale lab epoxy, faintly speckled.
    float sp = hash13(floor(p * 60.0));
    albedo = vec3(0.60, 0.61, 0.62) + (sp - 0.5) * 0.05;
    rough = 0.38;
    metal = 0.0;
  } else if (mat < 1.5) {
    // Stainless steel: brushed, with fine vertical grain.
    float grain = hash13(floor(vec3(p.x * 140.0, p.y * 18.0, p.z * 140.0)));
    albedo = vec3(0.36, 0.37, 0.39);
    rough = 0.18 + (grain - 0.5) * 0.08;
    metal = 1.0;
  } else if (mat < 2.5) {
    // Soil.
    float sp = hash13(floor(p * 90.0));
    albedo = vec3(0.15, 0.115, 0.09) + (sp - 0.5) * 0.06;
    rough = 0.95;
    metal = 0.0;
  } else {
    // Plant: height gradient through this pot's palette, glowing tips.
    int pot = int(mat - 3.0);
    float h = clamp((p.y - SOIL_Y) / 0.9, 0.0, 1.0);
    albedo = mix(u_palA[pot], u_palB[pot], smoothstep(0.05, 0.95, h));
    albedo += u_palC[pot] * pow(h, 3.0) * 0.6;
    rough = 0.55;
    metal = 0.0;
  }

  // Key light (cool daylight, upper left) and a warm fill from the right.
  vec3 l1 = normalize(vec3(-0.45, 0.85, 0.55));
  vec3 l2 = normalize(vec3(0.7, 0.15, -0.35));
  float diff1 = max(dot(n, l1), 0.0);
  float diff2 = max(dot(n, l2), 0.0);
  vec3 hemi = mix(vec3(0.30, 0.28, 0.26), vec3(0.46, 0.50, 0.55), n.y * 0.5 + 0.5);

  vec3 col = albedo * (diff1 * vec3(1.0, 0.97, 0.92) * 1.35 + diff2 * vec3(0.9, 0.75, 0.6) * 0.35 + hemi * 0.7);

  // Specular: Blinn-Phong lobe shaped by roughness, tinted by metal.
  vec3 h1 = normalize(l1 - rd);
  float specPow = mix(24.0, 320.0, 1.0 - rough);
  float spec = pow(max(dot(n, h1), 0.0), specPow) * (1.0 - rough) * 3.0;
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  col += spec * mix(vec3(1.0), albedo, metal) * fres;

  // Environment reflection: a room with a dark floor, bright ceiling and a sun streak.
  // The contrast between those bands is what makes the steel read as steel.
  vec3 r = reflect(rd, n);
  vec3 env = vec3(0.50, 0.53, 0.58);
  env = mix(vec3(0.13, 0.13, 0.14), env, smoothstep(-0.30, 0.02, r.y));
  env = mix(env, vec3(0.88, 0.90, 0.93), smoothstep(0.30, 0.85, r.y));
  env += vec3(1.0, 0.95, 0.85) * pow(max(dot(r, normalize(vec3(-0.45, 0.85, 0.55))), 0.0), 24.0) * 1.5;
  col += env * f0 * (1.0 - rough) * 1.15;

  col *= ao;
  return col;
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - u_resolution) / u_resolution.y;

  // Camera: a visitor leaning over the bench, pulled back far enough for the whole
  // shelf; portrait aspects come closer with a wider lens and a lower aim so the
  // pots stay readable in a tall frame. Mirrored in state.ts for the DOM overlay.
  float aspect = u_resolution.x / u_resolution.y;
  float portrait = step(aspect, 1.2);
  float dist = clamp(mix(5.9, 4.9, portrait) / max(aspect, 0.001), 3.4, mix(10.0, 7.0, portrait));
  vec3 ro = vec3(0.0, 1.15 + (dist - 3.4) * 0.18, dist);
  vec3 ta = vec3(0.0, mix(0.75, 0.55, portrait), 0.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  float focal = mix(1.9, 1.15, portrait);
  vec3 rd = normalize(uv.x * rt + uv.y * up + focal * fw);

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= u_steps) break;
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0006 * t + 0.0004) {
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
    // A whisper of fog so the bench never ends on a hard line.
    col = mix(col, bg(rd), 1.0 - exp(-0.015 * t * t));
  }

  col = aces(col * 0.5);
  col = pow(col, vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}
`;
// The conservatory: one fullscreen triangle, one raymarched scene.
//
// Everything is a signed distance field: the lab bench is a half-space, the pots are
// capped cones, the plants are distance-estimated fractals (a kaleidoscopic IFS or a
// Mandelbulb) evaluated inside a bounding sphere around each pot's crown.
//
// Rules taken from the research (see README):
// - hit tolerance scales with distance (EPS * t) so far pixels do not shimmer;
// - the fractal DE is only evaluated near its bounding sphere;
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
uniform float u_season;   // 0..1, scrubbed by hand: bud -> leaf-out -> full -> senescence -> dormant
uniform float u_power;    // Mandelbulb exponent (the slider that reshapes the specimen)
uniform vec3 u_palA;      // plant palette: base, tip, glow
uniform vec3 u_palB;
uniform vec3 u_palC;

out vec4 outColor;

#define MAX_STEPS 110
#define MAX_DIST 24.0
#define MB_ITERS 8

const float POT_H = 0.78;
const float POT_RT = 0.52;
const float POT_RB = 0.40;
const float SOIL_Y = POT_H - 0.14;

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

float hash13(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}

// Mandelbulb, scalar running derivative (White / Nylander, 2009). The power is a
// uniform: one slider moves the whole specimen between bulb, flower and star.
float mapMB(vec3 p) {
  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  float power = u_power;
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

// The whole scene as (distance, materialId): 0 bench, 1 pot, 2 soil, 3 plant.
vec2 map(vec3 p) {
  vec2 res = vec2(p.y, 0.0);

  // Stainless pot: a shell (outer cone minus inner cavity), rolled rim, soil in the cavity.
  float outer = sdCappedCone(p - vec3(0.0, POT_H * 0.5, 0.0), POT_H * 0.5, POT_RB, POT_RT);
  float inner = sdCappedCone(p - vec3(0.0, 0.55, 0.0), 0.55, 0.30, 0.56);
  float dPot = max(outer, -inner);
  float dRim = sdTorus(p - vec3(0.0, POT_H - 0.02, 0.0), vec2(POT_RT + 0.005, 0.04));
  float d = min(dPot, dRim);
  if (d < res.x) res = vec2(d, 1.0);

  // Soil fills the cavity up to just below the rim.
  float dSoil = sdCappedCylinder(p - vec3(0.0, POT_H - 0.16, 0.0), 0.10, POT_RT - 0.04);
  if (dSoil < res.x) res = vec2(dSoil, 2.0);

  // Plant: bounding sphere first; the DE only runs when a ray is close enough to matter.
  vec3 fc = vec3(0.0, SOIL_Y + 0.50, 0.0);
  float bound = length(p - fc) - 0.95;
  if (bound < 0.35) {
    vec3 lp = p - fc;
    lp.xz = rot(sin(u_time * 0.6) * 0.03) * lp.xz;   // gentle breath of air
    lp /= 0.42;
    float df = mapMB(lp);
    df *= 0.42;
    if (df < res.x) res = vec2(df, 3.0);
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
    // Plant: height gradient through the palette, glowing tips.
    float h = clamp((p.y - SOIL_Y) / 1.05, 0.0, 1.0);
    albedo = mix(u_palA, u_palB, smoothstep(0.05, 0.95, h));
    albedo += u_palC * pow(h, 3.0) * 0.6;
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

  // Camera: a visitor leaning over the bench.
  vec3 ro = vec3(0.0, 1.20, 2.55);
  vec3 ta = vec3(0.0, 0.80, 0.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(uv.x * rt + uv.y * up + 1.9 * fw);

  float t = 0.0;
  float mat = -1.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0006 * t + 0.0004) {
      mat = h.y;
      break;
    }
    t += h.x;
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
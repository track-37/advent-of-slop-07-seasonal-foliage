// Shared state: the five pots, the season, and the camera maths that both the shader
// and the DOM overlay use (the shader's camera, mirrored in JS so plates can sit on pots).

export type Vec3 = [number, number, number];

export type Pot = {
  kind: number;
  par: [number, number, number, number];
  growth: number;
  scheme: number;
  palA: Vec3;
  palB: Vec3;
  palC: Vec3;
};

// One entry per pot, left to right on the bench. kind: 0 Mandelbulb, 1 Mandelbox,
// 2 Menger sponge, 3 L-system tree, 4 fern. par.x is the shape slider.
export const pots: Pot[] = [
  { kind: 0, par: [8.0, 0, 0, 0], growth: 1.0, scheme: 0, palA: [0.1, 0.26, 0.14], palB: [0.32, 0.58, 0.26], palC: [0.72, 0.88, 0.42] },
  { kind: 1, par: [1.5, 0, 0, 0], growth: 1.0, scheme: 0, palA: [0.16, 0.22, 0.3], palB: [0.42, 0.55, 0.68], palC: [0.8, 0.9, 0.95] },
  { kind: 2, par: [0.5, 0, 0, 0], growth: 1.0, scheme: 0, palA: [0.3, 0.26, 0.22], palB: [0.62, 0.56, 0.48], palC: [0.9, 0.85, 0.75] },
  { kind: 3, par: [0.62, 0, 0, 0], growth: 1.0, scheme: 0, palA: [0.2, 0.16, 0.1], palB: [0.34, 0.52, 0.22], palC: [0.75, 0.9, 0.45] },
  { kind: 4, par: [1.15, 0, 0, 0], growth: 1.0, scheme: 0, palA: [0.12, 0.28, 0.16], palB: [0.3, 0.6, 0.3], palC: [0.65, 0.9, 0.5] },
];

// One entry per pot, matched to the shader's u_potPos: three on the shelf behind,
// two on the table in front. [x, surface height, z].
export const potPos: Vec3[] = [
  [-1.15, 1.56, -1.15],
  [0, 1.56, -1.15],
  [1.15, 1.56, -1.15],
  [-0.75, 0.78, 0.55],
  [0.75, 0.78, 0.55],
];

export const season = { value: 0.35 };

// The season envelope: growth each plant gets at a scrubbed position of the dial.
// Bud -> leaf-out -> full -> senescence -> dormant.
const ENVELOPE: [number, number][] = [
  [0.0, 0.15],
  [0.25, 0.7],
  [0.5, 1.0],
  [0.75, 0.9],
  [1.0, 0.12],
];

export function envelope(v: number): number {
  const t = Math.min(1, Math.max(0, v));
  for (let i = 1; i < ENVELOPE.length; i++) {
    const [t1, v1] = ENVELOPE[i]!;
    if (t <= t1) {
      const [t0, v0] = ENVELOPE[i - 1]!;
      const k = (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * k;
    }
  }
  return ENVELOPE[ENVELOPE.length - 1]![1];
}

export function seasonName(v: number): string {
  if (v < 0.15) return 'Bud';
  if (v < 0.4) return 'Leaf-out';
  if (v < 0.65) return 'Full';
  if (v < 0.85) return 'Senescence';
  return 'Dormant';
}

// Effective growth: the season envelope times the pot's own slider multiplier.
export function growthOf(pot: Pot): number {
  return envelope(season.value) * pot.growth;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Senescence: as the dial enters autumn the leaf colour drifts toward amber and rust,
// and fades again as the shelf goes dormant.
export function senescence(v: number): number {
  return smooth(0.62, 0.85, v) * (1 - smooth(0.92, 1.0, v));
}

const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

// What the shader gets this frame: the pot's scheme, senesced by the season.
export function displayPalette(pot: Pot): { a: Vec3; b: Vec3; c: Vec3 } {
  const s = senescence(season.value);
  return {
    a: pot.palA,
    b: lerp3(pot.palB, [0.72, 0.4, 0.12], s * 0.8),
    c: lerp3(pot.palC, [0.95, 0.62, 0.2], s),
  };
}

// --- camera, mirrored from the fragment shader ---

export type Camera = { ro: Vec3; ta: Vec3; fw: Vec3; rt: Vec3; up: Vec3 };

// The orbit view: yaw/pitch around the shelf's aim point, zoom on the distance.
// Drag rotates, wheel or pinch zooms; the shader receives ro/fw as uniforms so the
// DOM overlay and the raymarcher always agree on where the camera is. Portrait
// aspects get a closer camera and a wider lens: the shelf is a wide subject in a
// tall frame, and a big pull-back makes the pots postage stamps.
export const view = { yaw: 0, pitch: 0, zoom: 1 };

export function camera(aspect: number): Camera {
  const portrait = aspect < 1.2;
  const dist0 = Math.min(portrait ? 9.0 : 6.8, Math.max(3.4, (portrait ? 4.6 : 6.8) / Math.max(aspect, 0.001)));
  const dist = dist0 / view.zoom;
  const ta: Vec3 = [0, 1.15, -0.1];
  const hy = 1.0 + (dist - 3.4) * 0.12;
  const len = Math.hypot(hy, dist);
  const pitch0 = Math.asin(hy / len);
  const pitch = Math.min(1.1, Math.max(0.02, pitch0 + view.pitch));
  const az = view.yaw;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const ro: Vec3 = [ta[0] + len * Math.sin(az) * cp, ta[1] + len * sp, ta[2] + len * Math.cos(az) * cp];
  const fw = norm(sub(ta, ro));
  const rt = norm(cross(fw, [0, 1, 0]));
  const up = cross(rt, fw);
  return { ro, ta, fw, rt, up };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// World point -> CSS pixels inside the canvas box. Mirrors the shader exactly:
// uv = (2*frag - res)/res.y and rd = uv.x*rt + uv.y*up + focal*fw, so a point at view
// coords (x, y, z) lands at uv = focal*(x, y)/z. The focal widens for portrait aspects,
// where the shader pulls the camera back but needs a wider lens to keep the shelf in.
export function focalOf(aspect: number): number {
  return aspect < 1.2 ? 1.3 : 1.9;
}

export function project(p: Vec3, cam: Camera, cssW: number, cssH: number): { x: number; y: number; z: number } {
  const v = sub(p, cam.ro);
  const z = dot(v, cam.fw);
  if (z <= 0.01) return { x: -1e4, y: -1e4, z };
  const focal = focalOf(cssW / cssH);
  const uvx = (dot(v, cam.rt) * focal) / z;
  const uvy = (dot(v, cam.up) * focal) / z;
  return { x: (uvx * cssH + cssW) / 2, y: (cssH - uvy * cssH) / 2, z };
}
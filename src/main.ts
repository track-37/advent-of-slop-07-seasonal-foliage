// The page starts here: one WebGL2 canvas, one fullscreen triangle, one raymarch.
import { FRAG, VERT } from './shaders/conservatory';
import { initAudio, updateAudio } from './audio';
import { camera, displayPalette, growthOf, pots, potPos, season, view } from './state';
import { buildUI, tickUI } from './ui';

const canvas = document.querySelector<HTMLCanvasElement>('#scene');
if (canvas === null) throw new Error('Missing #scene canvas');

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
if (gl === null) {
  document.body.textContent = 'This conservatory needs WebGL2, which this browser does not have.';
  throw new Error('WebGL2 unavailable');
}

const compile = (type: number, src: string): WebGLShader => {
  const sh = gl.createShader(type);
  if (sh === null) throw new Error('createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (gl.getShaderParameter(sh, gl.COMPILE_STATUS) !== true) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown';
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
};

const prog = gl.createProgram();
if (prog === null) throw new Error('createProgram failed');
gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
gl.linkProgram(prog);
if (gl.getProgramParameter(prog, gl.LINK_STATUS) !== true) {
  throw new Error(`Program link error: ${gl.getProgramInfoLog(prog) ?? 'unknown'}`);
}
gl.useProgram(prog);

const u = (name: string): WebGLUniformLocation | null =>
  gl.getUniformLocation(prog, name) ?? gl.getUniformLocation(prog, `${name}[0]`);
const loc = {
  resolution: u('u_resolution'),
  time: u('u_time'),
  season: u('u_season'),
  steps: u('u_steps'),
  potPos: u('u_potPos'),
  kind: u('u_kind'),
  par: u('u_par'),
  par2: u('u_par2'),
  palA: u('u_palA'),
  palB: u('u_palB'),
  palC: u('u_palC'),
  ro: u('u_ro'),
  fw: u('u_fw'),
};

// One entry per pot, left to right on the bench. kind: 0 Mandelbulb, 1 Mandelbox,
// 2 Menger sponge, 3 L-system tree, 4 fern. par.x is the shape slider, par2.x the growth.

// Flat upload buffers, refilled each frame from `pots`.
const fPotPos = new Float32Array(15);
for (let i = 0; i < 5; i++) fPotPos.set(potPos[i]!, i * 3);
const iKind = new Int32Array(5);
const fPar = new Float32Array(20);
const fPar2 = new Float32Array(20);
const fPalA = new Float32Array(15);
const fPalB = new Float32Array(15);
const fPalC = new Float32Array(15);

const fillUploads = (): void => {
  for (let i = 0; i < 5; i++) {
    const pot = pots[i]!;
    fPotPos.set(potPos[i]!, i * 3);
    iKind[i] = pot.kind;
    fPar.set(pot.par, i * 4);
    fPar2[i * 4] = growthOf(pot);
    const pal = displayPalette(pot);
    fPalA.set(pal.a, i * 3);
    fPalB.set(pal.b, i * 3);
    fPalC.set(pal.c, i * 3);
  }
};

// Quality tiers: a frame-time EMA drops the resolution scale (and the march budget)
// when frames run long, and climbs back when there is headroom. Day 5's lesson: phones
// are the target, so the tier has to exist before the first push, not after the report.
const quality = { scale: 1.0, ema: 16, last: 0, frames: 0 };

const resize = (): void => {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75) * quality.scale;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
  }
};
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);
resize();

const start = performance.now();

// The pad wakes on the first gesture, as browsers demand.
window.addEventListener('pointerdown', () => initAudio(), { once: true });

buildUI(canvas);

const frame = (now: number): void => {
  requestAnimationFrame(frame);
  try {
    // Frame-time EMA -> quality tier, checked once every 45 frames.
    if (quality.last > 0) {
      quality.ema = quality.ema * 0.92 + Math.min(200, now - quality.last) * 0.08;
    }
    quality.last = now;
    quality.frames++;
    if (quality.frames % 45 === 0) {
      if (quality.ema > 34 && quality.scale > 0.6) {
        quality.scale = Math.max(0.6, quality.scale - 0.25);
        resize();
      } else if (quality.ema < 17 && quality.scale < 1) {
        quality.scale = Math.min(1, quality.scale + 0.25);
        resize();
      }
    }
    resize();
    fillUploads();
    gl.uniform2f(loc.resolution, canvas.width, canvas.height);
    gl.uniform1f(loc.time, (now - start) / 1000);
    gl.uniform1f(loc.season, season.value);
    gl.uniform1i(loc.steps, quality.scale < 0.8 ? 70 : 110);
    gl.uniform3fv(loc.potPos, fPotPos);
    gl.uniform1iv(loc.kind, iKind);
    gl.uniform4fv(loc.par, fPar);
    gl.uniform4fv(loc.par2, fPar2);
    gl.uniform3fv(loc.palA, fPalA);
    gl.uniform3fv(loc.palB, fPalB);
    gl.uniform3fv(loc.palC, fPalC);
    // The orbit camera, computed from the canvas box so the DOM overlay and the
    // raymarcher always agree on ro/fw.
    const cam = camera(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    gl.uniform3f(loc.ro!, cam.ro[0], cam.ro[1], cam.ro[2]);
    gl.uniform3f(loc.fw!, cam.fw[0], cam.fw[1], cam.fw[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    tickUI();
    updateAudio();
  } catch (err) {
    // A throw before requestAnimationFrame would kill the loop silently; keep it alive.
    (window as unknown as Record<string, unknown>).lastFrameError = err instanceof Error ? err.stack : String(err);
  }
};
requestAnimationFrame(frame);

// Debug handle for headless tests and the coming UI rounds.
(window as unknown as Record<string, unknown>).foliage = {
  gl,
  canvas,
  pots,
  potPos,
  quality,
  view,
  setSeason(v: number): void {
    season.value = Math.min(1, Math.max(0, v));
  },
  ready: true,
};
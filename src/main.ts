// The page starts here: one WebGL2 canvas, one fullscreen triangle, one raymarch.
import { FRAG, VERT } from './shaders/conservatory';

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

const u = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(prog, name);
const loc = {
  resolution: u('u_resolution'),
  time: u('u_time'),
  season: u('u_season'),
  power: u('u_power'),
  palA: u('u_palA'),
  palB: u('u_palB'),
  palC: u('u_palC'),
};

// State the UI will drive later; round 1 keeps it to one specimen and a fixed season.
const state = {
  season: 0.35,
  power: 8.0,
  palA: [0.13, 0.30, 0.16] as [number, number, number],
  palB: [0.35, 0.62, 0.28] as [number, number, number],
  palC: [0.75, 0.90, 0.45] as [number, number, number],
};

// Size from the CSS box, never from 100vh: the mobile-viewport bug of day 1 taught us this.
const resize = (): void => {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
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
let season = state.season;

const frame = (now: number): void => {
  requestAnimationFrame(frame);
  try {
    resize();
    gl.uniform2f(loc.resolution, canvas.width, canvas.height);
    gl.uniform1f(loc.time, (now - start) / 1000);
    gl.uniform1f(loc.season, season);
    gl.uniform1f(loc.power, state.power);
    gl.uniform3f(loc.palA, ...state.palA);
    gl.uniform3f(loc.palB, ...state.palB);
    gl.uniform3f(loc.palC, ...state.palC);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
  state,
  setSeason(v: number): void {
    season = Math.min(1, Math.max(0, v));
  },
  ready: true,
};
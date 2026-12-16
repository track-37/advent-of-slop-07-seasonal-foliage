// The DOM layer over the canvas: brass nameplates on the bench, a specimen card with
// the sliders under the selected pot, and the season dial. Everything is positioned
// from the same camera maths the shader uses, so plates sit on pots at any size.

import { camera, pots, potPos, project, season, seasonName, view } from './state';
import { schemes, specimens } from './specimens';
import { chime } from './audio';

const css = `
  .ui { position: fixed; inset: 0; pointer-events: none; z-index: 10; font: 14px/1.45 system-ui, sans-serif; }
  .plate {
    position: absolute;
    transform: translate(-50%, -50%);
    pointer-events: auto;
    padding: 0.28rem 0.6rem;
    border: 1px solid #6d5220;
    border-radius: 3px;
    background: linear-gradient(#e3c06a, #b98d33 55%, #8f6a24);
    box-shadow: 0 1px 0 #f4dc9a inset, 0 2px 6px rgba(0, 0, 0, 0.45);
    color: #33240d;
    font: 700 0.72rem/1.1 Georgia, 'Times New Roman', serif;
    letter-spacing: 0.04em;
    cursor: pointer;
    white-space: nowrap;
  }
  .plate[aria-pressed='true'] { filter: brightness(1.15); outline: 2px solid #f4dc9a; }
  .card {
    position: absolute;
    width: min(320px, calc(100vw - 24px));
    pointer-events: auto;
    background: rgba(24, 27, 30, 0.92);
    border: 1px solid rgba(227, 192, 106, 0.55);
    border-radius: 10px;
    padding: 0.8rem 0.9rem 0.9rem;
    color: #e8e4da;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(6px);
  }
  .card[hidden] { display: none; }
  .card header { display: flex; align-items: baseline; gap: 0.5rem; }
  .card h2 { margin: 0; font: 700 1.05rem/1.2 Georgia, serif; color: #e3c06a; flex: 1; }
  .card .close { border: 0; background: none; color: #9aa0a6; font: 700 1rem/1 system-ui; cursor: pointer; }
  .card .meta { margin: 0.15rem 0 0.5rem; color: #9aa0a6; font-size: 0.78rem; }
  .card .math { margin: 0 0 0.5rem; font-size: 0.82rem; color: #cfd4d8; }
  .card .wiki { color: #e3c06a; font-size: 0.8rem; }
  .card label { display: block; margin-top: 0.55rem; font-size: 0.78rem; color: #9aa0a6; }
  .card label output { float: right; color: #e8e4da; font-variant-numeric: tabular-nums; }
  .card input[type='range'] { width: 100%; margin: 0.2rem 0 0; accent-color: #e3c06a; }
  .card select {
    width: 100%;
    margin-top: 0.2rem;
    background: #22262a;
    color: #e8e4da;
    border: 1px solid #3a4046;
    border-radius: 6px;
    padding: 0.3rem 0.4rem;
    font: inherit;
    font-size: 0.8rem;
  }
  .seasonbar {
    position: absolute;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.9rem;
    background: rgba(24, 27, 30, 0.85);
    border: 1px solid rgba(227, 192, 106, 0.4);
    border-radius: 999px;
    color: #e8e4da;
    backdrop-filter: blur(6px);
  }
  .seasonbar .name { font: 700 0.75rem/1 Georgia, serif; color: #e3c06a; min-width: 6.5em; text-align: center; }
  .seasonbar input { width: min(38vw, 300px); accent-color: #e3c06a; }
  @media (max-width: 700px) {
    .card { left: 12px !important; right: 12px; top: auto !important; bottom: 64px; width: auto; }
    .seasonbar input { width: 44vw; }
    /* Five plates must fit a phone's width: smaller type, tighter padding. */
    .plate { font-size: 0.62rem; padding: 0.22rem 0.4rem; }
  }
`;

let selected = -1;
let card: HTMLElement | null = null;
let plates: HTMLButtonElement[] = [];
let seasonLabel: HTMLElement | null = null;

const el = <T extends HTMLElement>(tag: string, cls?: string): T => {
  const made = document.createElement(tag) as T;
  if (cls !== undefined) made.className = cls;
  return made;
};

const slider = (label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void): HTMLElement => {
  const wrap = el<HTMLLabelElement>('label');
  const out = el('output');
  const range = el<HTMLInputElement>('input');
  range.type = 'range';
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.value = String(value);
  out.textContent = value.toFixed(2);
  range.addEventListener('input', () => {
    const v = Number(range.value);
    out.textContent = v.toFixed(2);
    onInput(v);
  });
  wrap.append(label, ' ', out, range);
  return wrap;
};

const openCard = (i: number): void => {
  if (card === null) return;
  const spec = specimens[i]!;
  const pot = pots[i]!;
  card.replaceChildren();

  const header = el('header');
  const h2 = el('h2');
  h2.textContent = spec.name;
  const close = el<HTMLButtonElement>('button', 'close');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => select(-1));
  header.append(h2, close);

  const meta = el('p', 'meta');
  meta.textContent = `${spec.foundBy} · ${spec.year}`;

  const math = el('p', 'math');
  math.innerHTML = spec.math;

  const wiki = el<HTMLAnchorElement>('a', 'wiki');
  wiki.href = spec.wiki;
  wiki.target = '_blank';
  wiki.rel = 'noopener';
  wiki.textContent = 'Read on Wikipedia ↗';

  card.append(header, meta, math, wiki);

  card.append(
    slider(spec.shapeLabel, spec.shapeMin, spec.shapeMax, spec.shapeStep, pot.par[0], (v) => {
      pot.par[0] = v;
    }),
    slider('Growth', 0, i >= 3 ? 2.4 : 1.2, 0.01, pot.growth, (v) => {
      pot.growth = v;
    }),
  );

  const pal = el<HTMLLabelElement>('label');
  pal.append('Palette');
  const sel = el<HTMLSelectElement>('select');
  schemes.forEach((s, k) => {
    const opt = document.createElement('option');
    opt.value = String(k);
    opt.textContent = s.name;
    sel.append(opt);
  });
  sel.value = String(pot.scheme);
  sel.addEventListener('change', () => {
    pot.scheme = Number(sel.value);
    applyScheme(i);
  });
  pal.append(sel);
  card.append(pal);

  card.hidden = false;
};

export function applyScheme(i: number): void {
  const s = schemes[pots[i]!.scheme]!;
  const pot = pots[i]!;
  pot.palA = s.a;
  pot.palB = s.b;
  pot.palC = s.c;
}

const select = (i: number): void => {
  selected = i;
  plates.forEach((p, k) => p.setAttribute('aria-pressed', String(k === i)));
  if (i < 0) {
    if (card !== null) card.hidden = true;
    return;
  }
  openCard(i);
  placeCard();
  chime();
};

const placeCard = (): void => {
  if (card === null || selected < 0 || window.matchMedia('(max-width: 700px)').matches) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pos = potPos[selected]!;
  const at = project([pos[0], pos[1] - 0.05, pos[2]], camera(w / h), w, h);
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const x = Math.min(Math.max(at.x - cw / 2, 10), w - cw - 10);
  const y = Math.min(at.y + 46, h - ch - 60);
  card.style.left = `${Math.max(10, x)}px`;
  card.style.top = `${Math.max(10, y)}px`;
};

export function buildUI(canvas: HTMLCanvasElement): void {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);

  const ui = el('div', 'ui');
  document.body.append(ui);

  plates = specimens.map((spec, i) => {
    const b = el<HTMLButtonElement>('button', 'plate');
    b.type = 'button';
    b.textContent = spec.plate;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => select(selected === i ? -1 : i));
    ui.append(b);
    return b;
  });

  card = el('div', 'card');
  card.hidden = true;
  ui.append(card);

  const bar = el('div', 'seasonbar');
  const name = el('span', 'name');
  name.textContent = seasonName(season.value);
  seasonLabel = name;
  const dial = el<HTMLInputElement>('input');
  dial.type = 'range';
  dial.min = '0';
  dial.max = '1';
  dial.step = '0.001';
  dial.value = String(season.value);
  dial.setAttribute('aria-label', 'Season');
  dial.addEventListener('input', () => {
    season.value = Number(dial.value);
    name.textContent = seasonName(season.value);
  });
  bar.append(name, dial);
  ui.append(bar);

  // Canvas gestures: drag orbits the bench, wheel or pinch zooms, double-click
  // resets, and a tap that never became a drag still picks the nearest pot.
  const pointers = new Map<number, { x: number; y: number }>();
  let dragDist = 0;
  let lastX = 0;
  let lastY = 0;
  let pinchDist = 0;

  const clampView = (): void => {
    view.yaw = Math.min(1.25, Math.max(-1.25, view.yaw));
    view.pitch = Math.min(0.6, Math.max(-0.45, view.pitch));
    view.zoom = Math.min(2.4, Math.max(0.55, view.zoom));
  };

  const pickPot = (clientX: number, clientY: number): void => {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const cam = camera(rect.width / rect.height);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < 5; i++) {
      const pos = potPos[i]!;
      const at = project([pos[0], pos[1] + 0.42, pos[2]], cam, rect.width, rect.height);
      const d = Math.hypot(at.x - x, at.y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const threshold = Math.max(70, rect.height * 0.14);
    select(bestD < threshold ? best : -1);
  };

  canvas.addEventListener('pointerdown', (ev) => {
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Inactive pointers throw; the gesture just stays on the canvas.
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) {
      dragDist = 0;
      lastX = ev.clientX;
      lastY = ev.clientY;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = a !== undefined && b !== undefined ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }
  });

  canvas.addEventListener('pointermove', (ev) => {
    const p = pointers.get(ev.pointerId);
    if (p === undefined) return;
    p.x = ev.clientX;
    p.y = ev.clientY;
    if (pointers.size === 1) {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      dragDist += Math.hypot(dx, dy);
      if (dragDist > 6) {
        // The scene follows the finger: drag right pulls the front face right.
        view.yaw -= dx * 0.005;
        view.pitch += dy * 0.005;
        clampView();
      }
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (a !== undefined && b !== undefined) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0 && d > 0) {
          view.zoom *= d / pinchDist;
          clampView();
        }
        pinchDist = d;
      }
      dragDist = 99; // a pinch is never a tap
    }
  });

  const endPointer = (ev: PointerEvent): void => {
    if (!pointers.delete(ev.pointerId)) return;
    if (pointers.size === 0) {
      if (dragDist <= 6 && ev.type === 'pointerup') pickPot(ev.clientX, ev.clientY);
      pinchDist = 0;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      view.zoom *= Math.exp(-ev.deltaY * 0.001);
      clampView();
    },
    { passive: false },
  );

  canvas.addEventListener('dblclick', () => {
    view.yaw = 0;
    view.pitch = 0;
    view.zoom = 1;
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') select(-1);
  });
  window.addEventListener('resize', placeCard);
}

// Called every frame: keep the plates glued to their pots and the card under its pot.
export function tickUI(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cam = camera(w / h);
  const narrow = w < 700;
  for (let i = 0; i < 5; i++) {
    const pos = potPos[i]!;
    // Plates sit on the surface in front of each pot: shelf lip for the back row,
    // table lip for the front row.
    const at = project([pos[0], pos[1] + 0.015, pos[2] + (i < 3 ? 0.44 : 0.5)], cam, w, h);
    const b = plates[i];
    if (b !== undefined) {
      b.style.left = `${at.x}px`;
      b.style.top = `${at.y}px`;
      // Five full names cannot share a phone's width; the card carries the full one.
      const label = narrow ? specimens[i]!.short : specimens[i]!.plate;
      if (b.textContent !== label) b.textContent = label;
    }
  }
  if (card !== null && selected >= 0 && !card.hidden) placeCard();
}
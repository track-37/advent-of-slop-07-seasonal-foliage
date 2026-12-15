// A small WebAudio pad for the conservatory: four detuned sines through a slowly
// breathing lowpass. It wakes on the first gesture (browsers require one), thickens
// with the season envelope, and thins toward dormancy. Selecting a pot rings a chime.
//
// Nothing here can trip an input (day 14's lesson runs the other way here: we have no
// mic input, but the pad stays quiet enough to be a room tone, not a performance).

import { envelope, season } from './state';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let padGain: GainNode | null = null;
let filter: BiquadFilterNode | null = null;

export function initAudio(): void {
  if (ctx !== null) return;
  const AC: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (AC === undefined) return;
  ctx = new AC();

  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  filter.Q.value = 0.7;
  filter.connect(master);

  padGain = ctx.createGain();
  padGain.gain.value = 0.4;
  padGain.connect(filter);

  // A#-minor-ish stack: quiet root and fifth, softer octaves above.
  for (const [freq, amp] of [
    [110, 0.5],
    [164.81, 0.35],
    [220, 0.22],
    [329.63, 0.12],
  ] as [number, number][]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = amp;
    o.connect(g);
    g.connect(padGain);
    o.start();
  }

  // One very slow LFO on the cutoff: the room breathes.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.06;
  const lg = ctx.createGain();
  lg.gain.value = 160;
  lfo.connect(lg);
  lg.connect(filter.frequency);
  lfo.start();

  master.gain.linearRampToValueAtTime(0.1, ctx.currentTime + 2.5);
}

export function updateAudio(): void {
  if (ctx === null || filter === null || padGain === null) return;
  const full = envelope(season.value);
  filter.frequency.setTargetAtTime(280 + 950 * full, ctx.currentTime, 0.6);
  padGain.gain.setTargetAtTime(0.22 + 0.45 * full, ctx.currentTime, 0.9);
}

export function chime(): void {
  if (ctx === null || master === null) return;
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = 620 + Math.random() * 240;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.1);
  o.connect(g);
  g.connect(master);
  o.start();
  o.stop(ctx.currentTime + 1.2);
}
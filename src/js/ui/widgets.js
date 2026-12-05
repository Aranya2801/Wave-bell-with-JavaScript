// Knobs, the on-screen keyboard and the toast.

import { NOTE_NAMES } from '../dsp/notes.js';

// --- knob ----------------------------------------------------------------
// <div class="knob" data-min data-max data-val [data-log]>. Drag up/down
// (shift for fine), wheel, arrow keys when focused, double click to reset.
export function makeKnob(el, onChange) {
  const min = parseFloat(el.dataset.min);
  const max = parseFloat(el.dataset.max);
  const initial = parseFloat(el.dataset.val);
  // time-like params feel better on a log scale
  const log = el.dataset.log !== undefined || (min > 0 && max / min >= 100);
  let value = initial;

  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-valuemin', min);
  el.setAttribute('aria-valuemax', max);
  el.innerHTML = '<div class="knob__dial"><div class="knob__tick"></div></div>';
  const dial = el.firstChild;

  const toNorm = v => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromNorm = n => {
    n = Math.max(0, Math.min(1, n));
    return log ? min * Math.pow(max / min, n) : min + n * (max - min);
  };

  function set(v, fire = true) {
    value = Math.max(min, Math.min(max, v));
    dial.style.transform = `rotate(${-135 + toNorm(value) * 270}deg)`;
    el.style.setProperty('--fill', toNorm(value));
    el.setAttribute('aria-valuenow', value);
    if (fire) onChange(value);
  }

  let startY = 0, startN = 0;
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    startY = e.clientY;
    startN = toNorm(value);
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', e => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    const range = e.shiftKey ? 800 : 180;
    set(fromNorm(startN + (startY - e.clientY) / range));
  });
  el.addEventListener('pointerup', () => el.classList.remove('dragging'));
  el.addEventListener('wheel', e => {
    e.preventDefault();
    set(fromNorm(toNorm(value) - Math.sign(e.deltaY) * 0.02));
  }, { passive: false });
  el.addEventListener('keydown', e => {
    const step = e.shiftKey ? 0.005 : 0.03;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(fromNorm(toNorm(value) + step)); e.preventDefault(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(fromNorm(toNorm(value) - step)); e.preventDefault(); }
  });
  el.addEventListener('dblclick', () => set(initial));

  set(initial, false);
  return { set, get: () => value };
}

// --- keyboard ------------------------------------------------------------
// QWERTY layout like most DAWs: home row = white keys, row above = black
export const QWERTY_MAP = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
  k: 12, o: 13, l: 14, p: 15, ';': 16,
};

const BLACK = new Set([1, 3, 6, 8, 10]);

export class Keyboard {
  constructor(container, { lowest = 36, highest = 96, onDown, onUp }) {
    this.container = container;
    this.onDown = onDown;
    this.onUp = onUp;
    this.keys = new Map();
    this.pointerNotes = new Map();
    container.innerHTML = '';

    const whiteCount = [...Array(highest - lowest + 1).keys()].filter(i => !BLACK.has((lowest + i) % 12)).length;
    let whiteIndex = 0;
    for (let m = lowest; m <= highest; m++) {
      const k = document.createElement('div');
      const black = BLACK.has(m % 12);
      k.className = 'key ' + (black ? 'key--black' : 'key--white');
      k.dataset.midi = m;
      if (black) {
        k.style.left = `calc(${(whiteIndex / whiteCount) * 100}% - var(--black-w) / 2)`;
      } else {
        k.style.left = `${(whiteIndex / whiteCount) * 100}%`;
        k.style.width = `${100 / whiteCount}%`;
        whiteIndex++;
      }
      if (m % 12 === 0) k.innerHTML = `<span class="key__c">C${m / 12 - 1}</span>`;
      const label = document.createElement('span');
      label.className = 'key__qwerty';
      k.appendChild(label);
      container.appendChild(k);
      this.keys.set(m, k);
    }

    // pointer play, with glissando when dragging across keys
    container.addEventListener('pointerdown', e => {
      const k = e.target.closest('.key');
      if (!k) return;
      container.setPointerCapture(e.pointerId);
      this._pointerTo(e.pointerId, +k.dataset.midi);
    });
    container.addEventListener('pointermove', e => {
      if (!this.pointerNotes.has(e.pointerId)) return;
      const k = document.elementFromPoint(e.clientX, e.clientY)?.closest('.key');
      if (k && +k.dataset.midi !== this.pointerNotes.get(e.pointerId)) this._pointerTo(e.pointerId, +k.dataset.midi);
    });
    const end = e => {
      const m = this.pointerNotes.get(e.pointerId);
      if (m != null) { this.onUp(m); this.pointerNotes.delete(e.pointerId); }
    };
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
  }

  _pointerTo(id, midi) {
    const prev = this.pointerNotes.get(id);
    if (prev != null) this.onUp(prev);
    this.pointerNotes.set(id, midi);
    this.onDown(midi);
  }

  setActive(midi, on) {
    this.keys.get(midi)?.classList.toggle('active', on);
  }

  // show which computer keys map where for the current octave
  labelOctave(baseMidi) {
    for (const k of this.keys.values()) k.querySelector('.key__qwerty').textContent = '';
    for (const [ch, off] of Object.entries(QWERTY_MAP)) {
      const k = this.keys.get(baseMidi + off);
      if (k) k.querySelector('.key__qwerty').textContent = ch.toUpperCase();
    }
    const first = this.keys.get(baseMidi);
    if (first) {
      const c = this.container.parentElement;
      c.scrollTo({ left: first.offsetLeft - 40, behavior: 'smooth' });
    }
  }
}

export function noteLabel(midi) {
  return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
}

// --- toast ---------------------------------------------------------------
let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// --- small helpers -------------------------------------------------------
export const $ = sel => document.querySelector(sel);
export const $$ = sel => [...document.querySelectorAll(sel)];

export function fmtTime(s) {
  if (s < 1) return Math.round(s * 1000) + 'ms';
  return s.toFixed(s < 10 ? 2 : 1) + 's';
}

export const storage = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('wavebell:' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('wavebell:' + key, JSON.stringify(value)); } catch { /* private mode etc. */ }
  },
};

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

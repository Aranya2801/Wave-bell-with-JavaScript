// Wires the DOM to the audio code. Nothing in here does DSP.

import { AudioGraph } from './audio/graph.js';
import { Synth } from './audio/synth.js';
import { strikeBell, renderBell } from './audio/bell-voice.js';
import { MicRecorder } from './audio/recorder.js';
import { EQ_FREQS, EQ_PRESETS } from './audio/eq.js';
import { BELL_PRESETS, computeModes, t60 } from './dsp/bell.js';
import { midiToFreq, midiToName, freqToNote } from './dsp/notes.js';
import { audioBufferToWav } from './dsp/wav.js';
import { levels, averageSpectrum, pitchTrack, median } from './dsp/analysis.js';
import { fit, palette, readPalette, freqToX, drawFreqGrid } from './ui/canvas.js';
import { Visualizer, Spectrogram } from './ui/visualizer.js';
import { FftView, Goniometer, Tuner } from './ui/analyzer.js';
import { makeKnob, Keyboard, QWERTY_MAP, toast, $, $$, fmtTime, storage, download } from './ui/widgets.js';

let graph, synth, recorder, viz, fftView, gonio, tuner, keyboard, bellSpectro;
let tab = 'synth';
let octave = 4;

// ---------------------------------------------------------------- startup

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeBtn').textContent = theme === 'dark' ? 'Light' : 'Dark';
  readPalette();
  storage.set('theme', theme);
}
applyTheme(storage.get('theme', 'dark'));

let started = false;
async function start() {
  if (started) return;
  started = true;
  try {
    graph = new AudioGraph();
    await graph.ctx.resume();
  } catch (err) {
    console.error(err);
    $('#loaderHint').textContent = 'Could not start Web Audio in this browser: ' + err.message;
    started = false;
    return;
  }
  synth = new Synth(graph.ctx, graph.synthBus);
  recorder = new MicRecorder(graph);
  viz = new Visualizer($('#mainCanvas'), graph);
  fftView = new FftView($('#fftCanvas'), graph.fftAnalyser);
  gonio = new Goniometer($('#phaseCanvas'), graph);
  tuner = new Tuner(graph);
  bellSpectro = new Spectrogram($('#bellSpecCanvas'), graph.analyser, { fMin: 0, fMax: 8000, log: false });

  setupTabs();
  setupHeader();
  setupSynth();
  setupBells();
  setupRecorder();
  setupEq();
  setupFx();
  setupAnalyzer();
  setupComputerKeyboard();

  $('#srMeter').textContent = (graph.ctx.sampleRate / 1000).toFixed(1) + ' kHz';
  $('#loader').classList.add('hidden');
  requestAnimationFrame(loop);
}

$('#startBtn').addEventListener('click', start);
$('#loader').addEventListener('pointerdown', e => { if (e.target.id !== 'startBtn') start(); });
window.addEventListener('keydown', () => { if (!started) start(); }, { once: true });

// ---------------------------------------------------------------- header / tabs

function setupTabs() {
  for (const btn of $$('.nav-tab')) {
    btn.addEventListener('click', () => {
      tab = btn.dataset.tab;
      $$('.nav-tab').forEach(b => b.classList.toggle('active', b === btn));
      $$('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tab));
      $('#kbMode').textContent = tab === 'bells' ? 'keys strike the bell' : 'keys play the synth';
      if (tab === 'eq') drawEqCurve();
      if (tab === 'bells') drawBellEnv();
      if (tab === 'synth') drawAdsr();
    });
  }
  for (const btn of $$('.viz-mode-btn')) {
    btn.addEventListener('click', () => {
      $$('.viz-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      viz.setMode(btn.dataset.mode);
    });
  }
}

function setupHeader() {
  $('#themeBtn').addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    drawAdsr(); drawEqCurve(); drawBellEnv();
  });
  $('#fullscreenBtn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('Fullscreen not allowed here'));
  });
  $('#panicBtn').addEventListener('click', panic);
}

function panic() {
  synth.allOff();
  // bells have no note-off, so swap the bus: fade the old one out and
  // let new strikes go to a fresh one
  const old = graph.bellBus;
  old.gain.setTargetAtTime(0, graph.ctx.currentTime, 0.02);
  setTimeout(() => old.disconnect(), 200);
  graph.bellBus = graph.ctx.createGain();
  graph.bellBus.connect(graph.input);
  lastStrike = null;
  stopPlayback();
  for (const k of document.querySelectorAll('.key.active')) k.classList.remove('active');
  heldKeys.clear();
}

// small helper: wire a range input to a label and a callback
function slider(id, fmt, onInput) {
  const el = $('#' + id);
  const out = $('#' + id + 'Val');
  const update = () => {
    const v = parseFloat(el.value);
    if (out) out.textContent = fmt(v);
    onInput(v);
  };
  el.addEventListener('input', update);
  update();
  return el;
}

// ---------------------------------------------------------------- synth

function setupSynth() {
  renderOscList();
  $('#addOscBtn').addEventListener('click', () => {
    if (synth.bank.length >= 6) return toast('Six oscillators per voice is the limit');
    synth.bank.push({ type: 'triangle', octave: 0, detune: 0, level: 0.3 });
    renderOscList();
  });

  for (const el of $$('.knob')) {
    const p = el.dataset.param;
    const label = $('#kv-' + p);
    makeKnob(el, v => {
      synth.env[p] = v;
      label.textContent = p === 'sustain' ? Math.round(v * 100) + '%' : fmtTime(v);
      drawAdsr();
    });
  }
  drawAdsr();

  slider('masterVol', v => Math.round(v * 100) + '%', v => graph.setVolume(v));
  slider('masterPitch', v => (v > 0 ? '+' : '') + v + ' st', v => synth.setPitch(v));
  slider('lfoRate', v => v.toFixed(1) + ' Hz', v => synth.setLfo({ rate: v }));
  slider('lfoDepth', v => String(v), v => synth.setLfo({ depth: v }));
  $('#lfoTarget').addEventListener('change', e => synth.setLfo({ target: e.target.value }));

  keyboard = new Keyboard($('#keyboard'), {
    lowest: 36, highest: 96,
    onDown: m => noteDown(m),
    onUp: m => noteUp(m),
  });
  $('#octDown').addEventListener('click', () => setOctave(octave - 1));
  $('#octUp').addEventListener('click', () => setOctave(octave + 1));
  setOctave(4);
}

function renderOscList() {
  const list = $('#oscList');
  list.innerHTML = '';
  synth.bank.forEach((o, i) => {
    const row = document.createElement('div');
    row.className = 'osc-row';
    row.innerHTML = `
      <select data-k="type" aria-label="Waveform">
        ${['sine', 'triangle', 'sawtooth', 'square'].map(t => `<option ${t === o.type ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
      <select data-k="octave" aria-label="Octave">
        ${[-2, -1, 0, 1, 2].map(n => `<option value="${n}" ${n === o.octave ? 'selected' : ''}>${n > 0 ? '+' : ''}${n} oct</option>`).join('')}
      </select>
      <label>det <input type="range" data-k="detune" min="-50" max="50" step="1" value="${o.detune}"><span>${o.detune}¢</span></label>
      <label>lvl <input type="range" data-k="level" min="0" max="1" step="0.01" value="${o.level}"><span>${Math.round(o.level * 100)}</span></label>
      <button class="icon-btn icon-btn--sm" title="Remove" ${synth.bank.length < 2 ? 'disabled' : ''}>×</button>`;
    row.addEventListener('input', e => {
      const k = e.target.dataset.k;
      if (!k) return;
      const v = k === 'type' ? e.target.value : parseFloat(e.target.value);
      o[k] = v;
      const span = e.target.nextElementSibling;
      if (k === 'detune') span.textContent = v + '¢';
      if (k === 'level') span.textContent = Math.round(v * 100);
    });
    row.querySelector('button').addEventListener('click', () => {
      synth.bank.splice(i, 1);
      renderOscList();
    });
    list.appendChild(row);
  });
}

function drawAdsr() {
  const c = $('#adsrCanvas');
  if (!c || !synth || !c.clientWidth) return;
  const { g, w, h } = fit(c);
  const { attack, decay, sustain, release } = synth.env;
  g.fillStyle = palette.surface2;
  g.fillRect(0, 0, w, h);
  const hold = 0.4; // seconds of sustain shown
  const total = attack + decay + hold + release;
  const sx = t => 8 + (t / total) * (w - 16);
  const sy = v => h - 8 - v * (h - 16);
  g.beginPath();
  g.moveTo(sx(0), sy(0));
  g.lineTo(sx(attack), sy(1));
  // exponential decay segment, drawn as the actual curve
  for (let i = 1; i <= 20; i++) {
    const t = (i / 20) * decay;
    g.lineTo(sx(attack + t), sy(sustain + (1 - sustain) * Math.exp(-3 * t / decay)));
  }
  g.lineTo(sx(attack + decay + hold), sy(sustain));
  for (let i = 1; i <= 20; i++) {
    const t = (i / 20) * release;
    g.lineTo(sx(attack + decay + hold + t), sy(sustain * Math.exp(-4 * t / release)));
  }
  g.strokeStyle = palette.accent;
  g.lineWidth = 2;
  g.stroke();
  g.lineTo(sx(total), sy(0));
  g.lineTo(sx(0), sy(0));
  g.globalAlpha = 0.15; g.fillStyle = palette.accent; g.fill(); g.globalAlpha = 1;
  g.fillStyle = palette.muted;
  g.font = '10px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(`total ${fmtTime(total)}`, w - 80, 14);
}

const sounding = new Set();
function noteDown(m) {
  if (tab === 'bells') {
    strikeCurrentBell(midiToFreq(m));
  } else {
    synth.noteOn(m);
  }
  sounding.add(m);
  keyboard.setActive(m, true);
  $('#activeNote').textContent = [...sounding].map(midiToName).join(' ');
}
function noteUp(m) {
  synth.noteOff(m);
  sounding.delete(m);
  keyboard.setActive(m, false);
  $('#activeNote').textContent = [...sounding].map(midiToName).join(' ') || '–';
}

function setOctave(o) {
  octave = Math.max(2, Math.min(7, o));
  $('#octDisplay').textContent = octave;
  keyboard.labelOctave((octave + 1) * 12);
}

const heldKeys = new Map(); // key -> midi, so an octave change mid-note still releases the right note
function setupComputerKeyboard() {
  window.addEventListener('keydown', e => {
    if (e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') return panic();
    if (e.repeat) return;
    if (k === 'z') return setOctave(octave - 1);
    if (k === 'x') return setOctave(octave + 1);
    if (k in QWERTY_MAP && !heldKeys.has(k)) {
      const m = (octave + 1) * 12 + QWERTY_MAP[k];
      heldKeys.set(k, m);
      noteDown(m);
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (heldKeys.has(k)) {
      noteUp(heldKeys.get(k));
      heldKeys.delete(k);
    }
  });
  // don't leave notes hanging if the window loses focus
  window.addEventListener('blur', () => {
    for (const m of heldKeys.values()) noteUp(m);
    heldKeys.clear();
  });
}

// ---------------------------------------------------------------- bells

let bell = structuredClone(BELL_PRESETS[0]);
let lastStrike = null; // { at, f0 }

function allBellPresets() {
  return [...BELL_PRESETS, ...storage.get('bellPresets', [])];
}

function setupBells() {
  renderBellPresets();
  loadBell(BELL_PRESETS[0]);

  slider('bellNote', v => midiToName(v), v => { bell.note = v; bellChanged(); });
  slider('bellDecay', v => v.toFixed(1) + ' s', v => { bell.decay = v; bellChanged(); });
  slider('bellDamping', v => v.toFixed(2), v => { bell.damping = v; bellChanged(); });
  slider('inharmonicity', v => v.toFixed(3), v => { bell.inharmonicity = v; bellChanged(); });
  slider('bellBeat', v => v.toFixed(1), v => { bell.beat = v; });
  slider('fmRatio', v => v.toFixed(2), v => { bell.fmRatio = v; });
  slider('fmIndex', v => v.toFixed(1), v => { bell.fmIndex = v; });
  slider('fmMix', v => Math.round(v * 100) + '%', v => { bell.fmMix = v; });

  $('#strikeBellBtn').addEventListener('click', () => strikeCurrentBell());
  $('#addPartialBtn').addEventListener('click', () => {
    if (bell.partials.length >= 16) return toast('16 modes max');
    const last = bell.partials[bell.partials.length - 1];
    bell.partials.push({ r: +(last ? last.r * 1.5 : 1).toFixed(3), a: 0.2 });
    renderPartials();
    bellChanged();
  });

  $('#saveBellPresetBtn').addEventListener('click', () => {
    const user = storage.get('bellPresets', []);
    const name = prompt('Preset name', `${bell.name.replace(/ \(edited\)$/, '')} ${user.length + 1}`);
    if (!name) return;
    const p = structuredClone(bell);
    p.name = name;
    p.user = true;
    user.push(p);
    storage.set('bellPresets', user);
    renderBellPresets();
    toast(`Saved "${name}"`);
  });

  $('#exportBellBtn').addEventListener('click', async () => {
    const btn = $('#exportBellBtn');
    btn.disabled = true;
    btn.textContent = 'Rendering…';
    try {
      const buf = await renderBell(bell, midiToFreq(bell.note), graph.ctx.sampleRate);
      download(new Blob([audioBufferToWav(buf)], { type: 'audio/wav' }), slug(bell.name) + '.wav');
    } catch (err) {
      console.error(err);
      toast('Export failed: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Export WAV';
    }
  });

  $('#exportBellJsonBtn').addEventListener('click', () => {
    const { user, ...clean } = bell;
    download(new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' }), slug(bell.name) + '.json');
  });

  $('#importBellJson').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const p = JSON.parse(await file.text());
      if (!Array.isArray(p.partials) || !p.partials.every(x => x.r > 0 && x.a >= 0)) throw new Error('needs a "partials" list of {r, a}');
      const merged = { ...structuredClone(BELL_PRESETS[0]), ...p, name: p.name || file.name.replace(/\.json$/, '') };
      loadBell(merged);
      toast(`Loaded "${merged.name}"`);
    } catch (err) {
      toast('Not a bell preset: ' + err.message);
    }
  });
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bell';

function renderBellPresets() {
  const list = $('#bellPresets');
  list.innerHTML = '';
  for (const p of allBellPresets()) {
    const b = document.createElement('button');
    b.className = 'preset-btn' + (p.name === bell.name ? ' active' : '');
    b.innerHTML = `<span>${escapeHtml(p.name)}</span><small>${p.partials.length} modes · ${midiToName(p.note)}</small>`;
    b.addEventListener('click', () => {
      loadBell(p);
      strikeCurrentBell();
    });
    if (p.user) {
      const del = document.createElement('span');
      del.className = 'preset-del';
      del.title = 'Delete preset';
      del.textContent = '×';
      del.addEventListener('click', e => {
        e.stopPropagation();
        storage.set('bellPresets', storage.get('bellPresets', []).filter(x => x.name !== p.name));
        renderBellPresets();
      });
      b.appendChild(del);
    }
    list.appendChild(b);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function loadBell(p) {
  bell = structuredClone(p);
  bell.damping ??= 0.8;
  bell.beat ??= 0;
  bell.fmMix ??= 0.2;
  const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input')); };
  set('bellNote', bell.note);
  set('bellDecay', bell.decay);
  set('bellDamping', bell.damping);
  set('inharmonicity', bell.inharmonicity || 0);
  set('bellBeat', bell.beat);
  set('fmRatio', bell.fmRatio);
  set('fmIndex', bell.fmIndex);
  set('fmMix', bell.fmMix);
  renderPartials();
  $$('.preset-btn').forEach(b => b.classList.toggle('active', b.querySelector('span').textContent === bell.name));
  bellChanged();
}

function renderPartials() {
  const list = $('#partialsList');
  list.innerHTML = '';
  bell.partials.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'partial-row';
    row.innerHTML = `
      <span class="partial-idx">${i + 1}</span>
      <input type="number" min="0.05" max="40" step="0.001" value="${p.r}" aria-label="Ratio of mode ${i + 1}">
      <input type="range" min="0" max="1" step="0.01" value="${p.a}" aria-label="Amplitude of mode ${i + 1}">
      <button class="icon-btn icon-btn--sm" title="Remove mode" ${bell.partials.length < 2 ? 'disabled' : ''}>×</button>`;
    const [ratio, amp] = row.querySelectorAll('input');
    ratio.addEventListener('change', () => {
      const v = parseFloat(ratio.value);
      if (v > 0) { p.r = v; bellChanged(); } else ratio.value = p.r;
    });
    amp.addEventListener('input', () => { p.a = parseFloat(amp.value); bellChanged(); });
    row.querySelector('button').addEventListener('click', () => {
      bell.partials.splice(i, 1);
      renderPartials();
      bellChanged();
    });
    list.appendChild(row);
  });
}

function bellChanged() {
  drawBellEnv();
  renderModeTable();
}

function strikeCurrentBell(f0 = midiToFreq(bell.note)) {
  const { duration } = strikeBell(graph.ctx, graph.bellBus, bell, f0);
  lastStrike = { at: graph.ctx.currentTime, f0, duration };
}

function currentModes() {
  return computeModes(bell, midiToFreq(bell.note), graph ? graph.ctx.sampleRate / 2 : 24000);
}

function drawBellEnv() {
  const c = $('#bellEnvCanvas');
  if (!c.clientWidth || !graph) return;
  const { g, w, h } = fit(c);
  g.fillStyle = palette.surface2;
  g.fillRect(0, 0, w, h);
  const modes = currentModes();
  if (!modes.length) return;
  const tMax = Math.min(20, Math.max(...modes.map(m => t60(m.tau))));
  const ampMax = Math.max(...modes.map(m => m.amp));
  const pad = 28;
  const sx = t => pad + (t / tMax) * (w - pad - 6);
  const sy = db => 6 + (-db / 60) * (h - 24);

  g.strokeStyle = palette.grid;
  g.fillStyle = palette.muted;
  g.font = '10px ui-monospace, Menlo, Consolas, monospace';
  for (let db = 0; db >= -60; db -= 20) {
    const y = Math.round(sy(db)) + 0.5;
    g.beginPath(); g.moveTo(pad, y); g.lineTo(w, y); g.stroke();
    g.fillText(db, 2, y + 3);
  }
  const step = tMax > 10 ? 5 : tMax > 4 ? 2 : tMax > 1.5 ? 0.5 : 0.25;
  for (let t = 0; t <= tMax + 1e-9; t += step) {
    g.fillText(t + 's', sx(t) - 6, h - 4);
  }

  // amplitude in dB of mode k at time t: 20log10(a/aMax) - 8.686 t / tau
  modes.forEach((m, i) => {
    g.beginPath();
    for (let x = 0; x <= 80; x++) {
      const t = (x / 80) * tMax;
      const db = 20 * Math.log10(m.amp / ampMax) - (20 / Math.LN10) * (t / m.tau);
      if (db < -60) { g.lineTo(sx(t), sy(-60)); break; }
      x ? g.lineTo(sx(t), sy(db)) : g.moveTo(sx(t), sy(db));
    }
    g.strokeStyle = `hsl(${200 + (i * 160) / modes.length}, 75%, 60%)`;
    g.lineWidth = 1.5;
    g.stroke();
  });

  if (lastStrike) {
    const el = graph.ctx.currentTime - lastStrike.at;
    if (el >= 0 && el <= tMax) {
      g.strokeStyle = palette.text;
      g.globalAlpha = 0.6;
      g.beginPath(); g.moveTo(sx(el), 0); g.lineTo(sx(el), h - 14); g.stroke();
      g.globalAlpha = 1;
    }
  }
}

function renderModeTable() {
  const modes = currentModes();
  $('#modeTable').innerHTML = `
    <thead><tr><th>#</th><th>ratio</th><th>Hz</th><th>amp</th><th>τ</th><th>T60</th></tr></thead>
    <tbody>${modes.map((m, i) => `<tr>
      <td>${i + 1}</td><td>${m.ratio.toFixed(3)}</td><td>${m.freq.toFixed(1)}</td>
      <td>${m.amp.toFixed(2)}</td><td>${m.tau.toFixed(2)}s</td><td>${t60(m.tau).toFixed(1)}s</td>
    </tr>`).join('')}</tbody>`;
}

function drawBellSpectro() {
  const { g, w, h } = bellSpectro.draw();
  // tick marks where the model says the modes are
  g.fillStyle = palette.accent2;
  g.font = '9px ui-monospace, Menlo, Consolas, monospace';
  const f0 = lastStrike?.f0 ?? midiToFreq(bell.note);
  const modes = computeModes(bell, f0, graph.ctx.sampleRate / 2);
  for (const m of modes) {
    if (m.freq > 8000) continue;
    const y = h - (m.freq / 8000) * h;
    g.fillRect(w - 10, y - 0.5, 10, 1.5);
  }
  g.fillStyle = 'rgba(255,255,255,0.6)';
  for (const f of [1000, 2000, 4000, 6000]) g.fillText(f / 1000 + 'k', 3, h - (f / 8000) * h + 3);
}

// ---------------------------------------------------------------- recorder

const takes = [];
let selected = null;
let playing = null;
const recHistory = [];

function setupRecorder() {
  $('#recBtn').addEventListener('click', async () => {
    try {
      await recorder.start();
    } catch (err) {
      console.error(err);
      toast(err.name === 'NotAllowedError' ? 'Microphone permission was denied' : 'Could not open the microphone: ' + err.message, 4000);
      return;
    }
    recHistory.length = 0;
    $('#recBtn').disabled = true;
    $('#recBtn').classList.add('recording');
    $('#stopBtn').disabled = false;
  });

  $('#stopBtn').addEventListener('click', async () => {
    $('#stopBtn').disabled = true;
    try {
      const buffer = await recorder.stop();
      const take = { id: Date.now(), name: `Take ${takes.length + 1}`, buffer };
      takes.push(take);
      renderTakes();
      selectTake(take);
    } catch (err) {
      console.error(err);
      toast('Recording failed: ' + err.message);
    } finally {
      $('#recBtn').disabled = false;
      $('#recBtn').classList.remove('recording');
    }
  });

  $('#playRecBtn').addEventListener('click', () => selected && togglePlay(selected));
  $('#downloadBtn').addEventListener('click', () => selected && downloadTake(selected));
}

function renderTakes() {
  const list = $('#recList');
  if (!takes.length) {
    list.innerHTML = '<p class="empty">No takes yet.</p>';
    return;
  }
  list.innerHTML = '';
  for (const t of takes) {
    const row = document.createElement('div');
    row.className = 'take' + (t === selected ? ' selected' : '');
    row.innerHTML = `
      <span class="take__name">${t.name}</span>
      <span class="take__meta">${t.buffer.duration.toFixed(2)} s · ${t.buffer.numberOfChannels} ch</span>
      <button class="btn btn--sm btn--outline" data-a="play">${playing?.take === t ? 'Stop' : 'Play'}</button>
      <button class="btn btn--sm btn--outline" data-a="wav">WAV</button>
      <button class="icon-btn icon-btn--sm" data-a="del" title="Delete">×</button>`;
    row.addEventListener('click', e => {
      const a = e.target.dataset.a;
      if (a === 'play') togglePlay(t);
      else if (a === 'wav') downloadTake(t);
      else if (a === 'del') {
        if (playing?.take === t) stopPlayback();
        takes.splice(takes.indexOf(t), 1);
        if (selected === t) selectTake(null);
        renderTakes();
      } else selectTake(t);
    });
    list.appendChild(row);
  }
}

function selectTake(t) {
  selected = t;
  $('#playRecBtn').disabled = $('#downloadBtn').disabled = !t;
  renderTakes();
  analyseTake(t);
}

// takes go through the master chain, so EQ/FX apply on playback
function togglePlay(t) {
  if (playing?.take === t) return stopPlayback();
  stopPlayback();
  const src = graph.ctx.createBufferSource();
  src.buffer = t.buffer;
  src.connect(graph.input);
  src.onended = () => { if (playing?.src === src) { playing = null; renderTakes(); updatePlayBtn(); } };
  src.start();
  playing = { take: t, src };
  renderTakes();
  updatePlayBtn();
}

function stopPlayback() {
  if (!playing) return;
  const p = playing;
  playing = null;
  try { p.src.stop(); } catch { /* already stopped */ }
  renderTakes();
  updatePlayBtn();
}

function updatePlayBtn() {
  $('#playRecBtn').textContent = playing && playing.take === selected ? 'Stop' : 'Play';
}

function downloadTake(t) {
  download(new Blob([audioBufferToWav(t.buffer)], { type: 'audio/wav' }), `wavebell-${slug(t.name)}.wav`);
}

function monoOf(buffer) {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += d[i] / buffer.numberOfChannels;
  }
  return out;
}

function analyseTake(t) {
  const c = $('#recSpecCanvas');
  const { g, w, h } = fit(c);
  g.fillStyle = palette.surface2;
  g.fillRect(0, 0, w, h);
  if (!t) {
    $('#recStats').innerHTML = '<p class="empty">Select a take.</p>';
    return;
  }
  const x = monoOf(t.buffer);
  const sr = t.buffer.sampleRate;
  const lv = levels(x);
  const spec = averageSpectrum(x, 4096);
  const track = pitchTrack(x, sr);
  const voiced = track.filter(p => p.freq > 0).map(p => p.freq);
  const med = median(voiced);
  const note = med ? freqToNote(med) : null;

  const dbMin = -110, dbMax = -10;
  drawFreqGrid(g, w, h, { dbMin, dbMax });
  const binHz = sr / 4096;
  g.beginPath();
  for (let px = 0; px < w; px++) {
    const f = 20 * Math.pow(1000, px / w);
    const v = spec[Math.min(spec.length - 1, Math.round(f / binHz))];
    const db = 20 * Math.log10(v + 1e-12);
    const y = ((dbMax - Math.max(dbMin, db)) / (dbMax - dbMin)) * h;
    px ? g.lineTo(px, y) : g.moveTo(px, y);
  }
  g.strokeStyle = palette.accent;
  g.lineWidth = 1.5;
  g.stroke();
  if (med) {
    const xm = freqToX(med, w);
    g.strokeStyle = palette.warn;
    g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(xm, 0); g.lineTo(xm, h); g.stroke();
    g.setLineDash([]);
  }

  const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  $('#recStats').innerHTML =
    row('Duration', t.buffer.duration.toFixed(2) + ' s') +
    row('Sample rate', sr + ' Hz') +
    row('Peak', lv.peakDb.toFixed(1) + ' dBFS') +
    row('RMS', lv.rmsDb.toFixed(1) + ' dBFS') +
    row('Crest factor', lv.crestDb.toFixed(1) + ' dB') +
    row('Voiced frames', track.length ? Math.round((100 * voiced.length) / track.length) + '%' : '–') +
    row('Median pitch', note ? `${med.toFixed(1)} Hz (${note.name} ${note.cents >= 0 ? '+' : ''}${note.cents}¢)` : '–');
}

function drawRecLive() {
  const c = $('#recCanvas');
  const { g, w, h } = fit(c);
  g.fillStyle = palette.surface2;
  g.fillRect(0, 0, w, h);
  const mid = h / 2;
  if (recorder.recording) {
    const buf = new Float32Array(recorder.analyser.fftSize);
    recorder.analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (const s of buf) peak = Math.max(peak, Math.abs(s));
    recHistory.push(peak);
    const ms = recorder.elapsedMs();
    const mm = Math.floor(ms / 60000), ss = Math.floor((ms % 60000) / 1000), mss = Math.floor(ms % 1000);
    $('#recTimer').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(mss).padStart(3, '0')}`;
  }
  // rolling peak envelope, newest on the right, 2 px per frame
  const cols = Math.floor(w / 2);
  const start = Math.max(0, recHistory.length - cols);
  g.fillStyle = recorder.recording ? palette.warn : palette.muted;
  for (let i = start; i < recHistory.length; i++) {
    const x = (i - start) * 2;
    const a = Math.min(1, recHistory[i]) * mid * 0.95;
    g.fillRect(x, mid - a, 1.5, Math.max(1, a * 2));
  }
  g.strokeStyle = palette.grid;
  g.beginPath(); g.moveTo(0, mid + 0.5); g.lineTo(w, mid + 0.5); g.stroke();
}

// ---------------------------------------------------------------- EQ / FX

function setupEq() {
  const wrap = $('#eqBands');
  EQ_FREQS.forEach((f, i) => {
    const band = document.createElement('div');
    band.className = 'eq-band';
    band.innerHTML = `
      <span class="eq-db">0</span>
      <input type="range" min="-12" max="12" step="0.5" value="0" aria-label="${f} Hz">
      <span class="eq-f">${f >= 1000 ? f / 1000 + 'k' : f}</span>`;
    const input = band.querySelector('input');
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      band.querySelector('.eq-db').textContent = (v > 0 ? '+' : '') + v;
      graph.eq.setBand(i, v);
      setTimeout(drawEqCurve, 80); // after the param ramp settles
    });
    input.addEventListener('dblclick', () => { input.value = 0; input.dispatchEvent(new Event('input')); });
    wrap.appendChild(band);
  });
  for (const b of $$('[data-eq]')) {
    b.addEventListener('click', () => {
      const vals = EQ_PRESETS[b.dataset.eq];
      $$('.eq-band input').forEach((input, i) => {
        input.value = vals[i];
        input.dispatchEvent(new Event('input'));
      });
    });
  }
}

function drawEqCurve() {
  const c = $('#eqCurve');
  if (!c.clientWidth || !graph) return;
  const { g, w, h } = fit(c);
  g.fillStyle = palette.surface2;
  g.fillRect(0, 0, w, h);
  drawFreqGrid(g, w, h, { labels: false });
  const freqs = [];
  for (let x = 0; x < w; x += 2) freqs.push(20 * Math.pow(1000, x / w));
  const resp = graph.eq.response(freqs);
  const y = db => h / 2 - (db / 15) * (h / 2);
  g.strokeStyle = palette.grid;
  g.beginPath(); g.moveTo(0, h / 2 + 0.5); g.lineTo(w, h / 2 + 0.5); g.stroke();
  g.beginPath();
  resp.forEach((db, i) => (i ? g.lineTo(i * 2, y(db)) : g.moveTo(0, y(db))));
  g.strokeStyle = palette.accent;
  g.lineWidth = 2;
  g.stroke();
}

function setupFx() {
  const { comp, filter, dist, delay, reverb, chorus } = graph.fx;
  const toggle = (id, slot) => {
    const el = $('#' + id);
    el.addEventListener('change', () => slot.setActive(el.checked));
    slot.setActive(el.checked);
  };

  slider('compThresh', v => v + ' dB', v => { comp.threshold = v; });
  slider('compRatio', v => v + ':1', v => { comp.ratio = v; });
  toggle('compOn', comp);

  $('#filterType').addEventListener('change', e => { filter.type = e.target.value; });
  const logF = v => 20 * Math.pow(1000, v);
  slider('filterFreq', v => Math.round(logF(v)) + ' Hz', v => { filter.frequency = logF(v); });
  slider('filterQ', v => v.toFixed(1), v => { filter.q = v; });
  toggle('filterOn', filter);

  slider('distAmount', v => String(v), v => { dist.amount = v; });
  slider('distWet', v => Math.round(v * 100) + '%', v => { dist.mix = v; });
  toggle('distOn', dist);

  slider('delayTime', v => Math.round(v * 1000) + ' ms', v => { delay.time = v; });
  slider('delayFb', v => Math.round(v * 100) + '%', v => { delay.feedback = v; });
  toggle('delayOn', delay);

  slider('reverbWet', v => Math.round(v * 100) + '%', v => { reverb.mix = v; });
  slider('reverbSize', v => v.toFixed(1) + ' s', v => { reverb.size = v; });
  toggle('reverbOn', reverb);

  slider('chorusDepth', v => (v * 1000).toFixed(1) + ' ms', v => { chorus.depth = v; });
  slider('chorusRate', v => v.toFixed(1) + ' Hz', v => { chorus.rate = v; });
  toggle('chorusOn', chorus);
}

// ---------------------------------------------------------------- analyzer

function setupAnalyzer() {
  $('#fftSize').addEventListener('change', e => {
    const n = parseInt(e.target.value, 10);
    fftView.setSize(n);
    $('#fftInfo').textContent = `${n} points · ${(1000 * n / graph.ctx.sampleRate).toFixed(0)} ms`;
  });
  $('#fftSize').dispatchEvent(new Event('change'));
  $('#fftWindow').addEventListener('change', e => { fftView.window = e.target.value; });
  $('#fftScale').addEventListener('change', e => { fftView.scale = e.target.value; });
}

function showPitch(p) {
  $('#statNote').textContent = p ? `${p.name} ${p.cents >= 0 ? '+' : ''}${p.cents}¢` : '–';
  if (tab !== 'analyzer') return;
  $('#pitchNote').textContent = p ? p.name : '–';
  $('#pitchCents').textContent = p ? `${p.cents >= 0 ? '+' : ''}${p.cents}¢` : '0¢';
  $('#pitchFreq').textContent = p ? `${p.freq.toFixed(2)} Hz` : '– Hz';
  const needle = $('#pitchNeedle');
  needle.style.left = p ? `${50 + p.cents}%` : '50%';
  needle.classList.toggle('in-tune', !!p && Math.abs(p.cents) <= 5);
}

// ---------------------------------------------------------------- main loop

let lastStats = 0, lastPitch = 0, lastHeavy = 0;
const fmtDb = v => (v > 1e-6 ? (20 * Math.log10(v)).toFixed(1) + ' dB' : '-∞');

function loop(now) {
  const t0 = performance.now();
  const st = viz.frame();

  if (now - lastStats > 120) {
    lastStats = now;
    $('#statFreq').textContent = st.domHz ? st.domHz.toFixed(1) + ' Hz' : '–';
    $('#statAmp').textContent = fmtDb(st.peak);
    $('#statRMS').textContent = fmtDb(st.rms);
    const lat = graph.latencyMs();
    $('#latencyMeter').textContent = lat ? `latency ${lat.toFixed(1)} ms` : 'latency n/a';
  }

  if (now - lastPitch > 50) {
    lastPitch = now;
    showPitch(tuner.update());
  }

  if (tab === 'analyzer') {
    // the big FFT sizes are the expensive part, so ~30 fps is plenty
    if (now - lastHeavy > 33) {
      lastHeavy = now;
      fftView.draw();
    }
    gonio.draw();
    tuner.drawHistory($('#pitchCanvas'));
  } else if (tab === 'bells') {
    drawBellSpectro();
    if (lastStrike && graph.ctx.currentTime - lastStrike.at < 20) drawBellEnv();
  } else if (tab === 'recorder') {
    drawRecLive();
  } else if (tab === 'eq') {
    $('#compGR').textContent = graph.fx.comp.reduction.toFixed(1) + ' dB';
  }

  $('#cpuMeter').textContent = `draw ${(performance.now() - t0).toFixed(1)} ms`;
  requestAnimationFrame(loop);
}

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!graph) return;
    drawAdsr(); drawEqCurve(); drawBellEnv();
    if (selected) analyseTake(selected);
  }, 150);
});

// handy for poking at the node graph from devtools
window.wavebell = { get graph() { return graph; }, get synth() { return synth; } };

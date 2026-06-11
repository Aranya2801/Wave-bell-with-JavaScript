# 🔔 WaveBell — Advanced Audio Synthesizer & Real-Time Visualizer

<p align="center">
  <img src="favicon.svg" width="80" alt="WaveBell Logo"/>
  <br/>
  <strong>A research-grade, zero-dependency Web Audio synthesizer built entirely in vanilla JavaScript.</strong>
  <br/><br/>
  <img src="https://img.shields.io/badge/License-MIT-6c63ff?style=for-the-badge" />
  <img src="https://img.shields.io/badge/JavaScript-ES2022-f7c566?style=for-the-badge&logo=javascript" />
  <img src="https://img.shields.io/badge/Web%20Audio%20API-Level%202-43e6cb?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Zero-Dependencies-ff6584?style=for-the-badge" />
  <img src="https://img.shields.io/badge/PRs-Welcome-success?style=for-the-badge" />
</p>

---

## 🎯 What Is WaveBell?

WaveBell is a **production-quality, browser-based digital audio workstation** that demonstrates the full capability of the Web Audio API. It was designed to be used *daily* — as a sound design playground, music creation tool, audio analysis suite, and teaching instrument for DSP concepts.

Unlike most web-audio demos, WaveBell is:
- **Zero dependencies** — no npm, no bundler, no framework
- **Research-grade DSP** — implements YIN pitch detection, FM+additive bell synthesis, convolution reverb
- **Real-time everything** — all visualizations run at 60fps using `requestAnimationFrame`
- **Production-ready UI** — dark/light theme, responsive layout, keyboard accessible

---

## ✨ Features

### 🎵 Synthesizer Engine
| Feature | Details |
|---|---|
| Oscillator Bank | Stack unlimited oscillators: sine, square, sawtooth, triangle |
| ADSR Envelope | Attack / Decay / Sustain / Release with visual canvas preview |
| LFO | Modulate pitch (vibrato), volume (tremolo), or filter frequency (wah) |
| Virtual Keyboard | 5-octave mouse/touch piano + QWERTY keyboard mapping |
| Polyphony | True per-note voice allocation, multiple simultaneous notes |
| Pitch Shifting | ±24 semitones real-time master pitch |

### 🔔 Bell Synthesis Studio
| Feature | Details |
|---|---|
| FM Synthesis | Carrier + modulator with configurable ratio and index |
| Additive Partials | N-partial stack with individual ratio tuning |
| Inharmonicity | Physical-model inharmonicity coefficient |
| 8 Factory Presets | Church Bell, Tubular Bell, Crystal Glass, Steel Drum, Wind Chime, Tibetan Bowl, Cow Bell, Gong |
| Save Custom Presets | Save unlimited user presets in-session |
| Decay Envelope Viewer | Live animated exponential decay visualizer |
| Real-time Spectrogram | FFT spectrogram of bell partials |

### 🎙️ Microphone Recorder
| Feature | Details |
|---|---|
| Live Mic Capture | Browser MediaRecorder API with live waveform |
| Millisecond Timer | HH:MM:SS.mmm precision recording timer |
| Multi-take Library | All recordings kept in session list with playback |
| Download | Export as WebM audio file |
| Live Waveform | Real-time mic waveform drawn during recording |

### 🎚️ 6-Slot FX Chain
| Effect | Parameters |
|---|---|
| Convolution Reverb | Wet mix, Room size (generates impulse response) |
| Stereo Delay | Time, Feedback, with anti-feedback limiter |
| Waveshaper Distortion | Drive amount, Wet/Dry mix |
| Chorus / Flanger | Depth, Rate via LFO modulation |
| Biquad Filter | Low/High/Band/Notch/Peaking, Frequency, Q |
| Dynamics Compressor | Threshold, Ratio, Attack, Release |

### 🎛️ 10-Band Graphic EQ
- Bands: 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16kHz
- ±12 dB per band via vertical sliders
- One-click presets: **Flat**, **Bass Boost**, **Vocal**, **Presence**, **Warmth**

### 📊 Analysis Suite
| Tool | Details |
|---|---|
| Waveform | Anti-aliased time-domain with gradient fill + mirror |
| Spectrum | Frequency-colored bar chart with log frequency axis |
| Spectrogram | Scrolling waterfall with HSL color mapping |
| Circular | Oscilloscope polar transform |
| 3D Surface | Rotating perspective frequency surface |
| Lissajous / X-Y | Stereo phase correlation plot |
| FFT Analyzer | Up to 16384-point FFT, switchable window functions |
| Phase Correlation | Stereo goniometer in real time |
| YIN Pitch Detector | Autocorrelation-based pitch tracking with cent accuracy |

---

## 🚀 Quick Start

### Option 1 — GitHub Pages (Live Demo)
```
https://aranya2801.github.io/Wave-bell-with-JavaScript/
```

### Option 2 — Local (no build step needed)
```bash
git clone https://github.com/Aranya2801/Wave-bell-with-JavaScript.git
cd Wave-bell-with-JavaScript

# Any local web server works — here are three options:
python3 -m http.server 8080
# OR
npx serve .
# OR
npx live-server

# Then open: http://localhost:8080
```

> **Note:** Browsers block AudioContext without a user gesture. Click anywhere or press any key to initialise the audio engine.

---

## ⌨️ Keyboard Reference

| Key | Note | | Key | Note |
|---|---|---|---|---|
| `A` | C | | `W` | C# |
| `S` | D | | `E` | D# |
| `D` | E | | `F` | F  |
| `T` | F# | | `G` | G  |
| `Y` | G# | | `H` | A  |
| `U` | A# | | `J` | B  |
| `K` | C+1 | | `L` | D+1 |

Use `Z` / `X` or the on-screen buttons to shift octaves.

---

## 🏗️ Architecture

```
Wave-bell-with-JavaScript/
├── index.html              ← App shell (no framework)
├── src/
│   ├── engine.js           ← All audio & UI logic (~900 lines)
│   └── styles.css          ← Full CSS design system (~600 lines)
├── assets/
│   └── icons/
│       └── favicon.svg
├── docs/
│   └── DSP_NOTES.md        ← Algorithm documentation
├── .github/
│   └── workflows/
│       └── deploy.yml      ← GitHub Pages auto-deploy
├── LICENSE                 ← MIT
└── README.md
```

### Module Breakdown (`engine.js`)

```
AudioEngine     — AudioContext lifecycle, node graph backbone
EQ              — 10 BiquadFilter nodes chained in series
FXChain         — Parallel wet/dry buses for each effect
Synthesizer     — Voice allocation, ADSR, LFO routing
BellEngine      — FM carrier/modulator + N-partial additive stack
Recorder        — MediaRecorder wrapper + WAV export
PitchDetector   — YIN autocorrelation algorithm (O(N) optimised)
Visualizer      — 6 real-time render modes via Canvas 2D API
UIController    — DOM wiring, knob drag handlers, animation loops
```

### Signal Flow
```
[Oscillators / Bell / Mic]
        ↓
  [Master Gain]
        ↓
  [10-Band EQ]
        ↓
  [FX Chain: Compressor → Filter → Distortion → Delay → Reverb → Chorus]
        ↓
  [Analyser (FFT/Waveform data)]  ←── all visualizers read from here
        ↓
  [Stereo Splitter] → [Analyser L] + [Analyser R]  ←── phase meter
        ↓
  [AudioContext.destination]  ←── speakers
```

---

## 🧪 DSP Algorithms

### YIN Pitch Detection
The pitch detector implements the **YIN algorithm** (de Cheveigné & Kawahara, 2002):
1. Compute squared difference function over lag values `τ`
2. Apply cumulative mean normalisation to flatten the curve
3. Find first minimum below threshold `θ = 0.1`
4. Refine using parabolic interpolation for sub-bin accuracy

### FM Bell Synthesis
Based on Chowning's FM synthesis (1973):
```
output(t) = A(t) · sin(2π·fc·t + I · sin(2π·fm·t))
```
Where:
- `fc` = carrier frequency (fundamental)
- `fm` = modulator frequency = `fc × ratio`  
- `I` = FM index (controls brightness / number of sidebands)
- `A(t)` = exponential decay envelope

### Convolution Reverb IR
The impulse response is generated algorithmically:
```javascript
IR[i] = rand(-1,1) × (1 - i/length)^decay
```
This approximates a diffuse reverb tail without loading external audio files.

---

## 📐 Browser Support

| Browser | Support | Notes |
|---|---|---|
| Chrome 94+ | ✅ Full | Recommended |
| Firefox 89+ | ✅ Full | |
| Safari 15.4+ | ✅ Full | Requires explicit user gesture |
| Edge 94+ | ✅ Full | |
| Mobile Chrome | ✅ Good | Tap to initialise |
| Mobile Safari | ⚠️ Partial | AudioWorklet limited |

---

## 🔧 Configuration

All tunable constants are at the top of `engine.js`:

```javascript
// Bell presets — add your own!
const BELL_PRESETS = [
  { name:'My Bell', fmRatio:2.5, fmIndex:7, decay:4, inharmonicity:0.015, partials:[1,2,3.2] },
  ...
];

// EQ centre frequencies (Hz)
const EQ_FREQS = [32,64,125,250,500,1000,2000,4000,8000,16000];

// QWERTY → note mapping
const QWERTY_MAP = { 'a':'C', 'w':'C#', 's':'D', ... };
```

---

## 🗺️ Roadmap

- [ ] **MIDI support** — Web MIDI API input/output
- [ ] **AudioWorklet DSP** — Move synthesis to dedicated thread
- [ ] **Wavetable synthesis** — Custom waveform drawing via canvas
- [ ] **Chord mode** — One-key chord inversions
- [ ] **Export to WAV** — Offline rendering via OfflineAudioContext
- [ ] **Preset sharing** — Export/import JSON preset files
- [ ] **Arpeggiator** — BPM-synced note sequencer
- [ ] **Step Sequencer** — 16-step pattern editor

---

## 🤝 Contributing

Pull requests are warmly welcome. For major changes, please open an issue first.

```bash
# Fork the repo, then:
git checkout -b feature/your-feature
# Make your changes
git commit -m "feat: describe your change"
git push origin feature/your-feature
# Open a PR!
```

**Coding style:** vanilla ES2022, no linter config needed, keep files self-contained.

---

## 📚 References & Acknowledgements

- [Web Audio API Spec — W3C](https://www.w3.org/TR/webaudio/)
- Chowning, J. (1973). *The Synthesis of Complex Audio Spectra by Means of Frequency Modulation.* JAES.
- de Cheveigné, A. & Kawahara, H. (2002). *YIN, a fundamental frequency estimator for speech and music.* JASA.
- Risset, J.C. (1969). *An Introductory Catalog of Computer-Synthesized Sounds.* Bell Laboratories.
- [MDN Web Audio API Documentation](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)

---

## 📄 License

**MIT** © 2025 [Aranya2801](https://github.com/Aranya2801)

See [LICENSE](./LICENSE) for full text.

---

<p align="center">
  Built with 💜 and the Web Audio API &nbsp;·&nbsp; No frameworks. No build tools. Just JavaScript.
</p>

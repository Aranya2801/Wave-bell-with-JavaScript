// Window functions (periodic form, which is what you want for spectral analysis)

const builders = {
  rectangular: () => 1,
  hann: (i, n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n),
  hamming: (i, n) => 0.54 - 0.46 * Math.cos(2 * Math.PI * i / n),
  blackman: (i, n) =>
    0.42 - 0.5 * Math.cos(2 * Math.PI * i / n) + 0.08 * Math.cos(4 * Math.PI * i / n),
};

const cache = new Map();

export function makeWindow(name, n) {
  const key = name.toLowerCase() + ':' + n;
  if (cache.has(key)) return cache.get(key);
  const fn = builders[name.toLowerCase()];
  if (!fn) throw new Error('unknown window: ' + name);
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = fn(i, n);
  cache.set(key, w);
  return w;
}

export const WINDOW_NAMES = Object.keys(builders);

// Brings sound down to the 16 kHz the recogniser reads, whatever the sound
// card runs at. High frequencies are filtered out first: simply averaging or
// skipping samples would fold hiss and "s" sounds back over the speech.

const ZEROS = 12; // length of the filter; more is sharper and slower

const divisor = (a, b) => (b ? divisor(b, a % b) : a);

/** Returns a function taking blocks at `from` Hz and returning them at `to` Hz. */
export function resampler(from, to) {
  if (from === to) return (input) => Float32Array.from(input);
  const common = divisor(from, to);
  const up = to / common;
  const down = from / common;
  const cutoff = Math.min(1, to / from) * 0.94;
  const reach = Math.ceil(ZEROS / cutoff);
  const size = reach * 2;
  // One filter for each position an output sample can fall at between inputs.
  const filters = Array.from({ length: up }, (_, phase) => {
    const filter = new Float32Array(size);
    let sum = 0;
    for (let i = 0; i < size; i += 1) {
      const x = i - reach + 1 - phase / up;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
      filter[i] = sinc * Math.max(0, 0.5 + 0.5 * Math.cos((Math.PI * x) / reach));
      sum += filter[i];
    }
    return filter.map((value) => value / sum);
  });

  let kept = new Float32Array(reach - 1);
  let phase = 0;
  return (input) => {
    const data = new Float32Array(kept.length + input.length);
    data.set(kept);
    data.set(input, kept.length);
    const output = [];
    let start = 0;
    while (start + size <= data.length) {
      const filter = filters[phase];
      let sum = 0;
      for (let i = 0; i < size; i += 1) sum += data[start + i] * filter[i];
      output.push(sum);
      phase += down;
      start += Math.floor(phase / up);
      phase %= up;
    }
    kept = data.slice(start);
    return Float32Array.from(output);
  };
}

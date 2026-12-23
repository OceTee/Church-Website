// Streaming speech to text with a Zipformer transducer (the Kroko English
// community model, CC-BY-SA), run by onnxruntime-web. This file is everything
// around the neural network: turning sound into the log-mel picture it reads,
// carrying its memory from step to step, and turning its output into words.
// It has no browser dependencies, so it can be tested in Node.
//
// It listens continuously in steps of 1.28 s. Nothing is cut at pauses or
// gated by a "is someone speaking" detector: on the church's recordings, both
// lost the words around the cuts, often the "Genesis chapter twelve".

export const SAMPLE_RATE = 16000;
const WINDOW = 400; // 25 ms
const HOP = 160; // 10 ms
const N_FFT = 512;
export const MELS = 80;
const LOW_HZ = 20;
const HIGH_HZ = 7600;
const PREEMPHASIS = 0.97;
const LOG_FLOOR = 1.1920929e-7;

const BLANK = 0;
const UNKNOWN = 2;
const FRAME_SECONDS = 0.04; // of the model's output
// A phrase is finished after this much quiet, or when it gets this long.
const QUIET_FRAMES = Math.round(1.0 / FRAME_SECONDS);
const LONGEST_PHRASE_FRAMES = Math.round(18 / FRAME_SECONDS);

const mel = (hz) => 1127 * Math.log(1 + hz / 700);

function melFilters() {
  const low = mel(LOW_HZ);
  const step = (mel(HIGH_HZ) - low) / (MELS + 1);
  return Array.from({ length: MELS }, (_, m) => {
    const left = low + m * step;
    const centre = left + step;
    const right = centre + step;
    let start = -1;
    const weights = [];
    for (let k = 0; k < N_FFT / 2; k += 1) {
      const at = mel((k * SAMPLE_RATE) / N_FFT);
      if (at > left && at < right) {
        if (start < 0) start = k;
        weights.push(at <= centre ? (at - left) / step : (right - at) / step);
      }
    }
    return { start: Math.max(0, start), weights: Float32Array.from(weights) };
  });
}

const FILTERS = melFilters();
// The "Povey" window the model was trained with.
const SHAPE = Float32Array.from({ length: WINDOW }, (_, i) =>
  (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1))) ** 0.85
);
const COS = Float64Array.from({ length: N_FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N_FFT));
const SIN = Float64Array.from({ length: N_FFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N_FFT));

/** In-place radix-2 FFT of N_FFT complex values. */
function fft(re, im) {
  for (let i = 1, j = 0; i < N_FFT; i += 1) {
    let bit = N_FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= N_FFT; size <<= 1) {
    const half = size >> 1;
    const stride = N_FFT / size;
    for (let i = 0; i < N_FFT; i += size) {
      for (let j = 0; j < half; j += 1) {
        const c = COS[j * stride];
        const s = SIN[j * stride];
        const a = i + j;
        const b = a + half;
        const x = re[b] * c + im[b] * s;
        const y = im[b] * c - re[b] * s;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Turns a continuous stream of 16 kHz sound into log-mel frames, 100 a second. */
export class MelStream {
  constructor() {
    // The first frame is centred 5 ms in, so it needs a little before the start.
    this.samples = new Float32Array((WINDOW - HOP) / 2);
    this.re = new Float64Array(N_FFT);
    this.im = new Float64Array(N_FFT);
  }

  /** Adds sound; returns the frames that are now complete, each MELS values. */
  push(block) {
    const data = new Float32Array(this.samples.length + block.length);
    data.set(this.samples);
    data.set(block, this.samples.length);
    const frames = [];
    let from = 0;
    for (; from + WINDOW <= data.length; from += HOP) frames.push(this.frame(data, from));
    this.samples = data.slice(from);
    return frames;
  }

  frame(data, from) {
    const { re, im } = this;
    re.fill(0);
    im.fill(0);
    let mean = 0;
    for (let i = 0; i < WINDOW; i += 1) mean += data[from + i];
    mean /= WINDOW;
    let before = data[from] - mean;
    for (let i = 0; i < WINDOW; i += 1) {
      const now = data[from + i] - mean;
      re[i] = (now - PREEMPHASIS * before) * SHAPE[i];
      before = now;
    }
    fft(re, im);
    return Float32Array.from(FILTERS, ({ start, weights }) => {
      let sum = 0;
      for (let k = 0; k < weights.length; k += 1) {
        const bin = start + k;
        sum += weights[k] * (re[bin] * re[bin] + im[bin] * im[bin]);
      }
      return Math.log(Math.max(sum, LOG_FLOOR));
    });
  }
}

/** tokens.txt ("▁the 5" per line) as a list. */
export function parseTokens(text) {
  const tokens = [];
  for (const line of text.split("\n")) {
    const cut = line.lastIndexOf(" ");
    if (cut > 0) tokens[Number(line.slice(cut + 1))] = line.slice(0, cut);
  }
  return tokens;
}

const DIMS = [
  ["cached_key", (c) => [c.left, 1, c.queries]],
  ["cached_nonlin_attn", (c) => [1, 1, c.left, c.inner]],
  ["cached_val1", (c) => [c.left, 1, c.values]],
  ["cached_val2", (c) => [c.left, 1, c.values]],
  ["cached_conv1", (c) => [1, c.width, c.kernel]],
  ["cached_conv2", (c) => [1, c.width, c.kernel]],
];
// The model's own description of itself (from its metadata).
const LAYERS = [2, 2, 3, 4, 3, 2];
const LEFT = [256, 128, 64, 32, 64, 128];
const WIDTHS = [192, 256, 384, 512, 384, 256];
const HEADS = [4, 4, 4, 8, 4, 4];
const KERNELS = [31, 31, 15, 15, 15, 31];
const FRAMES_IN = 141;
const FRAMES_STEP = 128;
const EMBED_DIMS = [1, 128, 3, 19];

/**
 * Loads the recogniser. `ort` is onnxruntime-web; `files` holds the encoder,
 * decoder and joiner as bytes and the text of tokens.txt. (Leaning the
 * recogniser towards Bible book names was tried: it caught no more of them,
 * and began to invent them.)
 */
export async function loadStreamingModel(ort, files, options = {}) {
  const tokens = parseTokens(files.tokens);
  const encoder = await ort.InferenceSession.create(files.encoder, options);
  const decoder = await ort.InferenceSession.create(files.decoder, options);
  const joiner = await ort.InferenceSession.create(files.joiner, options);
  const floats = (dims, data) => new ort.Tensor("float32", data || new Float32Array(dims.reduce((a, b) => a * b, 1)), dims);

  function freshMemory() {
    const memory = {};
    let layer = 0;
    LAYERS.forEach((count, stack) => {
      const shape = {
        left: LEFT[stack],
        width: WIDTHS[stack],
        inner: (WIDTHS[stack] * 3) / 4,
        queries: HEADS[stack] * 32,
        values: HEADS[stack] * 12,
        kernel: Math.floor(KERNELS[stack] / 2),
      };
      for (let i = 0; i < count; i += 1, layer += 1) {
        for (const [name, dims] of DIMS) memory[`${name}_${layer}`] = floats(dims(shape));
      }
    });
    memory.embed_states = floats(EMBED_DIMS);
    memory.processed_lens = new ort.Tensor("int64", BigInt64Array.of(0n), [1]);
    return memory;
  }

  const guesses = new Map(); // the decoder only looks at two tokens, so its answers are reused
  async function guess(last) {
    const key = last[0] * 10000 + last[1];
    if (!guesses.has(key)) {
      if (guesses.size > 5000) guesses.clear();
      const y = new ort.Tensor("int64", BigInt64Array.from(last, BigInt), [1, 2]);
      guesses.set(key, (await decoder.run({ y })).decoder_out);
    }
    return guesses.get(key);
  }

  /** Starts listening afresh. onText(text, isFinal) is called as words are heard. */
  function createStream(onText) {
    const melStream = new MelStream();
    let frames = [];
    let memory = freshMemory();
    let last = [BLANK, BLANK];
    let heard = [];
    let quiet = 0;
    let length = 0;
    let shown = "";

    const text = () => heard.map((id) => tokens[id]).join("").replace(/▁/g, " ").trim();
    const finish = () => {
      const phrase = text();
      heard = [];
      last = [BLANK, BLANK];
      length = 0;
      shown = "";
      if (phrase) onText(phrase, true);
    };

    async function step() {
      const x = new Float32Array(FRAMES_IN * MELS);
      for (let i = 0; i < FRAMES_IN; i += 1) x.set(frames[i], i * MELS);
      frames = frames.slice(FRAMES_STEP);
      const out = await encoder.run({ x: floats([1, FRAMES_IN, MELS], x), ...memory });
      for (const name of Object.keys(memory)) memory[name] = out[`new_${name}`];

      const [, count, width] = out.encoder_out.dims;
      for (let t = 0; t < count; t += 1) {
        const frame = out.encoder_out.data.slice(t * width, (t + 1) * width);
        const { logit } = await joiner.run({ encoder_out: floats([1, width], frame), decoder_out: await guess(last) });
        const scores = logit.data;
        let best = 0;
        for (let i = 1; i < scores.length; i += 1) if (scores[i] > scores[best]) best = i;
        length += 1;
        if (best === BLANK || best === UNKNOWN) {
          quiet += 1;
        } else {
          quiet = 0;
          heard.push(best);
          last = [last[1], best];
        }
        if (heard.length && (quiet >= QUIET_FRAMES || length >= LONGEST_PHRASE_FRAMES)) finish();
        else if (!heard.length) length = 0;
      }
      const now = text();
      if (now && now !== shown) {
        shown = now;
        onText(now, false);
      }
    }

    return {
      /** Adds 16 kHz sound (any length) and works through it. */
      async push(samples) {
        frames.push(...melStream.push(samples));
        while (frames.length >= FRAMES_IN) await step();
      },
      /** Works through the last of the sound and finishes the phrase. */
      async end() {
        await this.push(new Float32Array(FRAMES_IN * HOP));
        finish();
      },
    };
  }

  return { createStream };
}

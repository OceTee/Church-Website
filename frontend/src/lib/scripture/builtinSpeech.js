// The built-in speech recogniser: Vosk (https://alphacephei.com/vosk), running
// inside the page as WebAssembly. Unlike the browser's own recogniser it
// works in any modern browser (Brave, Chromium, Firefox, Chrome, Edge),
// needs no Google service and no internet once loaded, and costs nothing.
// The English model (about 41 MB) is downloaded from this site once; the
// browser keeps it.
//
// Two recognisers share the one model:
//   - "references" only knows Bible words (book names, numbers, "chapter",
//     "verse"…), so "John three sixteen" comes out clean even through a PA,
//     and everything else is heard as nothing;
//   - "words" (only when "verses read aloud" is on) hears everything, for
//     matching verses read without a reference.
//
// It has the same shape as SpeechListener in speech.js, so the engine can use
// either.

import { BOOKS } from "./books.js";

const MODEL_URL = "/models/vosk-model-small-en-us-0.15.tar.gz";
const MODEL_TIMEOUT_MS = 5 * 60 * 1000;
const RECOGNISER_RATE = 16000;
// The most audio a recogniser may have waiting before new audio is skipped.
const MAX_BACKLOG_SECONDS = 1.5;
// Louder than this is clipping: the mixer is sending too hot a signal.
const CLIP_LEVEL = 0.98;
const CLIP_SHARE = 0.02;

const NUMBER_WORDS = [
  "zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty",
  "fifty", "sixty", "seventy", "eighty", "ninety", "hundred", "first", "second", "third", "fourth", "fifth",
];
const LINK_WORDS = [
  "chapter", "chapters", "verse", "verses", "to", "through", "and", "from", "book", "of", "the", "saint", "st",
  "read", "turn", "open", "psalm",
];

// Book names missing from the model's vocabulary can never be heard as
// themselves. These are words it does know that sound close, and what they
// stand for. (Checked against vosk-model-small-en-us-0.15: Galatians,
// Philippians, Colossians, Thessalonians, Habakkuk, Haggai and Zechariah are
// not in it.)
const SOUND_ALIKES = [
  [/\b(philippines|philippine|philippi)\b/g, "philippians"],
  [/\b(collisions|collision|colossal|colossus)\b/g, "colossians"],
  [/\b(galicians|galician)\b/g, "galatians"],
  [/\b(thessaloniki|salonika)\b/g, "thessalonians"],
  [/\b(zachariah|zacharias|zachary)\b/g, "zechariah"],
  [/\bhag (eye|guy|i)\b/g, "haggai"],
  [/\bhabit cook\b/g, "habakkuk"],
];
const SOUND_ALIKE_WORDS = [
  "philippines", "philippine", "philippi", "collisions", "collision", "colossal", "colossus", "galicians",
  "galician", "thessaloniki", "salonika", "zachariah", "zacharias", "zachary", "hag", "eye", "guy", "i",
  "habit", "cook",
];

// Names (and misspellings) the model doesn't know; left out of the grammar
// so the recogniser doesn't warn about them on every start.
const NOT_IN_MODEL = new Set([
  "deutronomy", "nehemia", "ecclesiastics", "canticles", "ezekial", "obadia", "habakkuk", "habakuk", "habbakuk",
  "zephania", "haggai", "zechariah", "zecharia", "galatians", "ephesian", "philippians", "phillipians",
  "philipians", "colossians", "colosians", "thessalonians",
]);

/** Turns sound-alikes back into the book names they stand for. */
export function restoreBookNames(text) {
  return SOUND_ALIKES.reduce((result, [pattern, name]) => result.replace(pattern, name), text);
}

/** Every word a Bible reference can be made of, for the "references" recogniser. */
export function referenceGrammar() {
  const words = new Set([...NUMBER_WORDS, ...LINK_WORDS, ...SOUND_ALIKE_WORDS]);
  for (const book of BOOKS) {
    for (const name of book.spoken) {
      for (const word of name.split(/\s+/)) if (/^[a-z]+$/.test(word) && !NOT_IN_MODEL.has(word)) words.add(word);
    }
  }
  // "[unk]" soaks up everything else, so ordinary talk is not forced into book names.
  return JSON.stringify([...words, "[unk]"]);
}

/**
 * Returns a function turning blocks of audio at `fromRate` into blocks at
 * `toRate` by averaging, carrying any remainder over to the next block.
 */
export function downsampler(fromRate, toRate) {
  const ratio = fromRate / toRate;
  if (ratio <= 1) return (input) => Float32Array.from(input);
  let carry = new Float32Array(0);
  let offset = 0; // where the next output sample starts, within `carry`
  return (input) => {
    const data = new Float32Array(carry.length + input.length);
    data.set(carry);
    data.set(input, carry.length);
    const count = Math.max(0, Math.floor((data.length - offset) / ratio));
    const output = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const from = Math.floor(offset + i * ratio);
      const to = Math.max(from + 1, Math.floor(offset + (i + 1) * ratio));
      let sum = 0;
      for (let j = from; j < to; j += 1) sum += data[j];
      output[i] = sum / (to - from);
    }
    const consumed = offset + count * ratio;
    const cut = Math.floor(consumed);
    carry = data.slice(cut);
    offset = consumed - cut;
    return output;
  };
}

/** Whether this browser can run the built-in recogniser. */
export function builtinSupported() {
  return (
    typeof window !== "undefined" &&
    typeof WebAssembly === "object" &&
    typeof Worker === "function" &&
    Boolean(window.AudioContext || window.webkitAudioContext) &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

const clean = (text) =>
  restoreBookNames(
    String(text || "")
      .replace(/\[unk\]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );

let modelPromise = null;

function loadModel() {
  if (!modelPromise) {
    const loading = import("vosk-browser").then(({ createModel }) =>
      createModel(new URL(MODEL_URL, window.location.origin).href, -1)
    );
    // A slow connection may take a few minutes the first time; past that,
    // something is wrong (blocked, or the page needs reloading).
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("timed out")), MODEL_TIMEOUT_MS)
    );
    modelPromise = Promise.race([loading, timeout])
      .catch((error) => {
        modelPromise = null; // try again next time
        throw error;
      });
  }
  return modelPromise;
}

export class BuiltinListener {
  /**
   * onText(text, isFinal, { stream }) where stream is "references" or "words".
   * onStatus({ state, message }) as SpeechListener; onError(code) for notes.
   */
  constructor({ onText, onStatus, onError = () => {}, quotes = true }) {
    this.onText = onText;
    this.onStatus = onStatus;
    this.onError = onError;
    this.quotes = quotes;
    this.wanted = false;
    this.parts = null; // { stream, context, source, processor, recognisers }
    this.lastPartial = { references: "", words: "" };
  }

  async start() {
    if (this.wanted) return;
    this.wanted = true;
    this.onStatus({
      state: "loading",
      message: "Getting the built-in recogniser ready. The first time, this downloads about 40 MB; after that it starts quickly.",
    });

    let model;
    try {
      model = await loadModel();
    } catch {
      this.wanted = false;
      this.onStatus({
        state: "error",
        message:
          "The built-in recogniser could not be loaded. Check the internet connection, then reload this page (Ctrl+Shift+R) and press Start again.",
      });
      this.onError("model-load-failed");
      return;
    }

    let stream;
    try {
      // The mixer feed is used as it is: no echo cancelling or automatic gain.
      // No sample rate is asked for, because Firefox cannot mix rates.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
        video: false,
      });
    } catch (error) {
      this.wanted = false;
      const blocked = error?.name === "NotAllowedError";
      this.onStatus({
        state: "error",
        message: blocked
          ? "Microphone access was blocked. Allow the microphone for this site (the icon in the address bar), then press Start again."
          : "No microphone or audio input was found. Check the cable from the mixer and the computer's sound input.",
      });
      this.onError(blocked ? "not-allowed" : "audio-capture");
      return;
    }
    if (!this.wanted) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const Context = window.AudioContext || window.webkitAudioContext;
    const context = new Context();
    const source = context.createMediaStreamSource(stream);
    // ScriptProcessorNode is old but works everywhere, including Firefox.
    const processor = context.createScriptProcessor(4096, 1, 1);

    // Audio goes to the recogniser at 16 kHz (what the model uses), a third of
    // the usual rate, so it has less to do.
    const toRecogniser = downsampler(context.sampleRate, RECOGNISER_RATE);

    // Each recogniser answers once per block it has worked through, so the
    // blocks not answered yet are its backlog. A slow PC must never build up
    // a queue (it would fall further and further behind), so past a limit
    // new audio is skipped until it catches up.
    const recognisers = {};
    const add = (name, grammar) => {
      const recogniser = grammar
        ? new model.KaldiRecognizer(RECOGNISER_RATE, grammar)
        : new model.KaldiRecognizer(RECOGNISER_RATE);
      const entry = { recogniser, pending: 0, skipped: 0 };
      recogniser.on("result", (message) => {
        entry.pending = Math.max(0, entry.pending - 1);
        const text = clean(message.result?.text);
        this.lastPartial[name] = "";
        if (text) this.onText(text, true, { stream: name });
      });
      recogniser.on("partialresult", (message) => {
        entry.pending = Math.max(0, entry.pending - 1);
        const text = clean(message.result?.partial);
        if (text && text !== this.lastPartial[name]) {
          this.lastPartial[name] = text;
          this.onText(text, false, { stream: name });
        }
      });
      recognisers[name] = entry;
    };
    add("references", referenceGrammar());
    if (this.quotes) add("words", null);

    let clipped = 0;
    let samples = 0;
    let clipWarned = false;
    let slowWarned = false;
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const block = toRecogniser(input);
      const maxPending = Math.ceil((MAX_BACKLOG_SECONDS * RECOGNISER_RATE) / Math.max(1, block.length));

      for (const [name, entry] of Object.entries(recognisers)) {
        if (entry.pending >= maxPending) {
          entry.skipped += 1;
          // The general recogniser is the heavy one: if it cannot keep up,
          // it is switched off so references keep working.
          if (name === "words" && entry.skipped > maxPending * 4) {
            delete recognisers.words;
            try {
              entry.recogniser.remove();
            } catch {
              // Already gone.
            }
            this.onStatus({
              state: "listening",
              message:
                "This computer can't keep up with recognising verses read aloud, so that has been switched off. Spoken references still work.",
            });
          } else if (name === "references" && entry.skipped > maxPending * 4 && !slowWarned) {
            slowWarned = true;
            this.onStatus({
              state: "listening",
              message: "This computer is struggling to keep up, so some speech is being skipped. Close other programs if you can.",
            });
          }
          continue;
        }
        try {
          entry.recogniser.acceptWaveformFloat(block, RECOGNISER_RATE);
          entry.pending += 1;
        } catch {
          // One bad block is not worth stopping for.
        }
      }

      // Watch for a signal so loud it is distorted, which ruins recognition.
      for (let i = 0; i < input.length; i += 8) {
        samples += 1;
        if (Math.abs(input[i]) >= CLIP_LEVEL) clipped += 1;
      }
      if (samples > 20000) {
        const share = clipped / samples;
        if (share > CLIP_SHARE && !clipWarned) {
          clipWarned = true;
          this.onStatus({
            state: "listening",
            message: "The sound from the mixer is too loud and is distorting, which makes speech hard to recognise. Turn down the mixer's output to this computer.",
          });
        } else if (share <= CLIP_SHARE && clipWarned) {
          clipWarned = false;
          this.onStatus({ state: "listening", message: "" });
        }
        clipped = 0;
        samples = 0;
      }
    };
    source.connect(processor);
    // Some browsers only run the processor while it is connected to the output;
    // a silent gain keeps the speakers quiet.
    const mute = context.createGain();
    mute.gain.value = 0;
    processor.connect(mute);
    mute.connect(context.destination);

    this.parts = { stream, context, source, processor, mute, recognisers };
    if (context.state === "suspended") context.resume().catch(() => {});
    this.onStatus({ state: "listening", message: "" });
  }

  stop() {
    this.wanted = false;
    const parts = this.parts;
    this.parts = null;
    if (parts) {
      parts.processor.onaudioprocess = null;
      try {
        parts.source.disconnect();
        parts.processor.disconnect();
        parts.mute.disconnect();
      } catch {
        // Already disconnected.
      }
      for (const { recogniser } of Object.values(parts.recognisers)) {
        try {
          recogniser.remove();
        } catch {
          // Already removed.
        }
      }
      parts.stream.getTracks().forEach((track) => track.stop());
      parts.context.close().catch(() => {});
    }
    this.onStatus({ state: "off" });
  }

  /** English only: the language setting does not apply here. */
  setLang() {}

  /** Turns the "words" recogniser on or off (restarts listening if running). */
  setQuotes(on) {
    if (on === this.quotes) return;
    this.quotes = on;
    if (this.parts) {
      this.stop();
      this.start();
    }
  }
}

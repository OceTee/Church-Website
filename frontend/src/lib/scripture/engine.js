// Turns what the speech recogniser hears into suggestions for the operator.
// Nothing here ever puts anything on the projector: every suggestion waits
// for the operator to accept it, change it or decline it.
//
// Two kinds of detection run side by side:
//   - references ("John 3:16"), the main one, found in each finished phrase;
//   - verses read aloud without a reference, matched in a background worker
//     against the whole Bible over the last ~40 words heard.

import { parseScripture, validRef, formatRef, refKey } from "./reference.js";
import { getPassage, prefetchChapter, TRANSLATION_BY_ID } from "./bibleSource.js";
import { SpeechListener, speechSupported } from "./speech.js";

const SETTINGS_KEY = "cac-scripture-settings";
// translation: the main version; alsoShow: up to two more shown beside it.
const DEFAULT_SETTINGS = { translation: "kjv", alsoShow: [], lang: "en-NG", quoteMode: true };
const MAX_EXTRA_VERSIONS = 2;

/** The versions to put on screen, main one first, without repeats. */
export function shownVersions(settings) {
  const ids = [settings.translation, ...(settings.alsoShow || [])].filter((id) => TRANSLATION_BY_ID.has(id));
  return [...new Set(ids)].slice(0, 1 + MAX_EXTRA_VERSIONS);
}

const SUGGESTION_TTL_MS = 4 * 60 * 1000;
const MAX_SUGGESTIONS = 6;
const DECLINED_MS = 2 * 60 * 1000;
const CONTEXT_MS = 10 * 60 * 1000;
const WINDOW_WORDS = 40;
const QUOTE_EVERY_MS = 1200;
const MIN_QUOTE_SCORE = 0.3;
const STRONG_QUOTE_SCORE = 0.7;
const HEARING_MS = 2000;

export const SPEECH_LANGUAGES = [
  { id: "en-NG", label: "English (Nigeria)" },
  { id: "en-GB", label: "English (UK)" },
  { id: "en-US", label: "English (US)" },
];

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const settings = { ...DEFAULT_SETTINGS, ...saved };
    if (!TRANSLATION_BY_ID.has(settings.translation)) settings.translation = DEFAULT_SETTINGS.translation;
    settings.alsoShow = Array.isArray(settings.alsoShow)
      ? settings.alsoShow.filter((id) => TRANSLATION_BY_ID.has(id) && id !== settings.translation).slice(0, MAX_EXTRA_VERSIONS)
      : [];
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private window or storage blocked: the settings just are not remembered.
  }
}

function inRange(ref, verse) {
  return verse >= ref.verse && verse <= (ref.verseEnd || ref.verse);
}

function sameChapter(a, b) {
  return a && b && a.bookNr === b.bookNr && a.chapter === b.chapter;
}

/** The last few words before and including a reference, as a reminder of what was said. */
function snippet(text) {
  const words = String(text).trim().split(/\s+/);
  return (words.length > 14 ? "…" : "") + words.slice(-14).join(" ");
}

class ScriptureEngine {
  constructor() {
    this.state = {
      supported: speechSupported(),
      status: "off", // off | listening | reconnecting | error
      message: "",
      hearing: false,
      settings: loadSettings(),
      suggestions: [],
      quote: "off", // off | loading | ready | error
      quoteMessage: "",
    };
    this.listeners = new Set();
    this.listener = null;
    this.worker = null;
    this.words = []; // [{ text, seq }]: the last ~40 finished words heard
    this.wordSeq = 0;
    this.interim = "";
    this.lastQuoteText = "";
    this.quoteRequests = new Map(); // request id → the words it was sent
    this.quoteTimer = null;
    this.hearingTimer = null;
    this.pruneTimer = null;
    this.context = null; // { bookNr, chapter, at }
    this.shown = null; // the reference on the projector
    this.declined = new Map(); // key → time declined
    this.nextId = 1;
    this.nextQuoteId = 1;
    this.subscribe = this.subscribe.bind(this);
    this.getSnapshot = this.getSnapshot.bind(this);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot() {
    return this.state;
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  // --- Listening --------------------------------------------------------

  start() {
    if (!this.state.supported) {
      this.set({
        status: "error",
        message: "This browser has no speech recognition. Open this page in Google Chrome or Microsoft Edge.",
      });
      return;
    }
    if (!this.listener) {
      this.listener = new SpeechListener({
        lang: this.state.settings.lang,
        onText: (text, isFinal) => this.hear(text, isFinal),
        onStatus: ({ state, message = "" }) => this.set({ status: state, message }),
      });
    }
    this.set({ status: "listening", message: "" });
    this.listener.start();
    if (this.state.settings.quoteMode) this.ensureWorker();
    clearInterval(this.pruneTimer);
    this.pruneTimer = setInterval(() => this.prune(), 15000);
  }

  stop() {
    this.listener?.stop();
    clearInterval(this.pruneTimer);
    clearTimeout(this.quoteTimer);
    this.quoteTimer = null;
    this.words = [];
    this.interim = "";
    this.set({ status: "off", message: "", hearing: false });
  }

  updateSettings(patch) {
    const settings = { ...this.state.settings, ...patch };
    // The main version is never also listed as an extra one.
    settings.alsoShow = (settings.alsoShow || []).filter((id) => id && id !== settings.translation);
    saveSettings(settings);
    this.set({ settings });
    if (patch.lang) this.listener?.setLang(patch.lang);
    // Waiting suggestions show their preview in the newly chosen version.
    if (patch.translation) {
      for (const suggestion of this.state.suggestions) {
        this.patchSuggestion(suggestion.id, { preview: null, previewError: "" });
        this.loadPreview(suggestion);
      }
    }
    if (patch.quoteMode === true && this.state.status !== "off") this.ensureWorker();
    if (patch.quoteMode === false) this.stopWorker();
  }

  /** Typed into the practice box: treated exactly like a finished phrase. */
  practice(text) {
    if (this.state.settings.quoteMode) this.ensureWorker();
    this.hear(text, true);
  }

  /** Text from the recogniser (interim while the phrase is still being spoken). */
  hear(text, isFinal) {
    this.markHearing();
    const items = parseScripture(text);
    const { translation } = this.state.settings;

    for (const item of items) {
      if (item.kind === "chapter") {
        prefetchChapter(translation, item.bookNr, item.chapter);
        this.context = { bookNr: item.bookNr, chapter: item.chapter, at: Date.now() };
      } else if (item.kind === "ref") {
        prefetchChapter(translation, item.bookNr, item.chapter);
        if (!isFinal) continue;
        this.context = { bookNr: item.bookNr, chapter: item.chapter, at: Date.now() };
        this.suggest(item, "reference", {
          heard: snippet(text),
          alternatives: item.alternatives || [],
        });
      } else if (item.kind === "verse" && isFinal) {
        const context = this.context;
        if (context && Date.now() - context.at < CONTEXT_MS) {
          this.suggest(
            { bookNr: context.bookNr, chapter: context.chapter, verse: item.verse, verseEnd: item.verseEnd },
            "follow-up",
            { heard: snippet(text) }
          );
        }
      }
    }

    if (isFinal) {
      for (const word of String(text).trim().split(/\s+/).filter(Boolean)) {
        this.words.push({ text: word, seq: this.wordSeq });
        this.wordSeq += 1;
      }
      if (this.words.length > WINDOW_WORDS) this.words = this.words.slice(-WINDOW_WORDS);
      this.interim = "";
    } else {
      this.interim = String(text);
    }
    this.scheduleQuoteCheck();
  }

  markHearing() {
    if (!this.state.hearing) this.set({ hearing: true });
    clearTimeout(this.hearingTimer);
    this.hearingTimer = setTimeout(() => this.set({ hearing: false }), HEARING_MS);
  }

  // --- Suggestions ------------------------------------------------------

  suggest(rawRef, source, { heard = "", alternatives = [], score = null } = {}) {
    const ref = validRef(rawRef);
    if (!ref) return;
    const key = refKey(ref);
    const now = Date.now();

    // Already on the projector.
    if (this.shown && sameChapter(this.shown, ref) && inRange(this.shown, ref.verse) && inRange(this.shown, ref.verseEnd)) {
      return;
    }

    // The operator just declined it: do not ask again for a while.
    const declinedAt = this.declined.get(key);
    if (declinedAt && now - declinedAt < DECLINED_MS) return;

    let suggestions = this.state.suggestions;

    // Said again, or said and then read aloud: move it back to the top.
    const existing = suggestions.find(
      (item) => item.key === key || (source === "words" && sameChapter(item.ref, ref) && inRange(item.ref, ref.verse))
    );
    if (existing) {
      const confirmed = existing.confirmed || existing.source !== source;
      const updated = { ...existing, at: now, confirmed };
      this.set({ suggestions: [updated, ...suggestions.filter((item) => item !== existing)] });
      return;
    }

    // Reading on to the next verse extends the pending suggestion.
    if (source === "words") {
      const previous = suggestions.find(
        (item) => item.source === "words" && sameChapter(item.ref, ref) && ref.verse === item.ref.verseEnd + 1
      );
      if (previous) {
        const extended = { ...previous.ref, verseEnd: ref.verse };
        const updated = { ...previous, ref: extended, key: refKey(extended), label: formatRef(extended), at: now, preview: null };
        this.set({ suggestions: [updated, ...suggestions.filter((item) => item !== previous)] });
        this.loadPreview(updated);
        return;
      }

      // The verse just before one already suggested or shown usually shares
      // its wording (John 3:15 and 3:16): treat it as the same reading.
      const before = (item) => sameChapter(item, ref) && ref.verse === item.verse - 1;
      if (suggestions.some((item) => before(item.ref)) || (this.shown && before(this.shown))) return;
    }

    const suggestion = {
      id: this.nextId,
      key,
      ref,
      label: formatRef(ref),
      source, // reference | follow-up | words
      strong: source === "reference" || (score !== null && score >= STRONG_QUOTE_SCORE),
      confirmed: false,
      heard,
      alternatives: alternatives
        .map((alt) => validRef(alt))
        .filter(Boolean)
        .map((alt) => ({ ref: alt, label: formatRef(alt) })),
      at: now,
      preview: null,
      previewError: "",
    };
    this.nextId += 1;
    suggestions = [suggestion, ...suggestions].slice(0, MAX_SUGGESTIONS);
    this.set({ suggestions });
    this.loadPreview(suggestion);
  }

  loadPreview(suggestion) {
    getPassage(this.state.settings.translation, suggestion.ref)
      .then((passage) => {
        const text = passage.verses.map((verse) => verse.text).join(" ");
        this.patchSuggestion(suggestion.id, { preview: text.length > 220 ? `${text.slice(0, 217)}…` : text });
      })
      .catch(() => {
        this.patchSuggestion(suggestion.id, { previewError: "Could not load the text. Check the internet connection." });
      });
  }

  patchSuggestion(id, patch) {
    const suggestions = this.state.suggestions.map((item) => (item.id === id ? { ...item, ...patch } : item));
    this.set({ suggestions });
  }

  dismiss(id) {
    const suggestion = this.state.suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    this.declined.set(suggestion.key, Date.now());
    this.set({ suggestions: this.state.suggestions.filter((item) => item.id !== id) });
  }

  /** Called once a passage is on the projector. */
  noteShown(ref) {
    this.shown = ref;
    this.context = { bookNr: ref.bookNr, chapter: ref.chapter, at: Date.now() };
    // Anything the new passage covers is no longer a question.
    this.set({
      suggestions: this.state.suggestions.filter(
        (item) => !(sameChapter(item.ref, ref) && inRange(ref, item.ref.verse) && inRange(ref, item.ref.verseEnd))
      ),
    });
  }

  noteCleared() {
    this.shown = null;
  }

  clearSuggestions() {
    this.set({ suggestions: [] });
  }

  prune() {
    const now = Date.now();
    const fresh = this.state.suggestions.filter((item) => now - item.at < SUGGESTION_TTL_MS);
    if (fresh.length !== this.state.suggestions.length) this.set({ suggestions: fresh });
    for (const [key, at] of this.declined) if (now - at > DECLINED_MS) this.declined.delete(key);
  }

  // --- Verses read aloud (background) -----------------------------------

  ensureWorker() {
    if (this.worker || typeof Worker === "undefined") return;
    this.worker = new Worker(new URL("./quoteWorker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = (event) => this.fromWorker(event.data || {});
    this.worker.onerror = () => this.set({ quote: "error", quoteMessage: "Listening for verses read aloud stopped working." });
    this.loadQuoteIndex();
  }

  loadQuoteIndex() {
    this.set({ quote: "loading", quoteMessage: "" });
    this.worker?.postMessage({ type: "load" });
  }

  stopWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.set({ quote: "off", quoteMessage: "" });
  }

  fromWorker(message) {
    if (message.type === "ready") {
      this.set({ quote: "ready", quoteMessage: "" });
      // Check anything heard while the Bible was downloading.
      this.scheduleQuoteCheck();
    } else if (message.type === "error") {
      this.set({
        quote: "error",
        quoteMessage: `Could not download the Bible for recognising verses read aloud (${message.message}). References still work.`,
      });
    } else if (message.type === "match") {
      const request = this.quoteRequests.get(message.id);
      this.quoteRequests.delete(message.id);
      const [best, ...parallels] = message.results || [];
      if (!request || !best || best.score < MIN_QUOTE_SCORE) return;

      // The words that matched are used up, so the next check cannot match
      // them again (a neighbouring verse often shares most of them).
      const lastSeq = best.toWord < request.finals ? request.firstSeq + best.toWord : request.firstSeq + request.finals - 1;
      this.words = this.words.filter((word) => word.seq > lastSeq);
      this.lastQuoteText = "";

      const matched = request.words.slice(best.fromWord, best.toWord + 1);
      const heard = (matched.length > 20 ? "…" : "") + matched.slice(-20).join(" ");
      const strong = best.score >= STRONG_QUOTE_SCORE;
      if (strong) this.context = { bookNr: best.bookNr, chapter: best.chapter, at: Date.now() };

      this.suggest({ ...best, verseEnd: best.verse }, "words", {
        heard,
        score: best.score,
        alternatives: parallels.map((item) => ({ ...item, verseEnd: item.verse })),
      });
    }
  }

  scheduleQuoteCheck() {
    if (!this.worker || this.state.quote !== "ready" || this.quoteTimer) return;
    this.quoteTimer = setTimeout(() => {
      this.quoteTimer = null;
      const finals = this.words.map((word) => word.text);
      const interim = this.interim.trim().split(/\s+/).filter(Boolean);
      const words = [...finals, ...interim];
      const text = words.join(" ");
      if (!text || text === this.lastQuoteText) return;
      this.lastQuoteText = text;
      const id = this.nextQuoteId;
      this.nextQuoteId += 1;
      this.quoteRequests.set(id, { firstSeq: this.words[0]?.seq ?? this.wordSeq, finals: finals.length, words });
      // Only the latest few requests can still be answered.
      for (const key of this.quoteRequests.keys()) if (key < id - 5) this.quoteRequests.delete(key);
      this.worker?.postMessage({ type: "match", id, text });
    }, QUOTE_EVERY_MS);
  }
}

export const engine = new ScriptureEngine();

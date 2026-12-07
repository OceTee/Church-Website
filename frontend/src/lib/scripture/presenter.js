// What is on the projector, and the link to the projector window.
//
// The operator's page and the projector window are two windows of the same
// browser, so they talk through a BroadcastChannel: no server and no internet
// involved. The projector window announces itself when it opens and pings
// every few seconds; this side replies with what to show.

export const CHANNEL_NAME = "cac-scripture-display";
export const MAX_VERSIONS = 3;
const PING_TIMEOUT_MS = 8000;

// Words per version on one slide. Side-by-side versions share the screen, so
// each gets fewer words before the passage moves on to the next slide.
const WORDS_PER_SLIDE = { 1: 60, 2: 50, 3: 36 };

function wordCount(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Splits a passage into slides, never splitting a verse. Takes the versions
 * being shown ([{ verses: [{ verse, text }] }]) and returns the verse numbers
 * on each slide, so every version shows the same verses side by side. The
 * longest wording of each verse decides how much fits.
 */
export function toSlides(versions) {
  const count = Math.min(Math.max(versions.length, 1), MAX_VERSIONS);
  const budget = WORDS_PER_SLIDE[count];
  const numbers = [...new Set(versions.flatMap((version) => version.verses.map((verse) => verse.verse)))].sort(
    (a, b) => a - b
  );
  const longest = (number) =>
    Math.max(
      0,
      ...versions.map((version) => {
        const found = version.verses.find((verse) => verse.verse === number);
        return found ? wordCount(found.text) : 0;
      })
    );

  const slides = [];
  let current = [];
  let words = 0;
  for (const number of numbers) {
    const size = longest(number);
    if (current.length && words + size > budget) {
      slides.push(current);
      current = [];
      words = 0;
    }
    current.push(number);
    words += size;
  }
  if (current.length) slides.push(current);
  return slides;
}

/** Each version's verses for one slide: [{ id, short, label, credit, verses }]. */
export function slideColumns(passage, numbers) {
  const wanted = new Set(numbers);
  return passage.versions.map((version) => ({
    id: version.id,
    short: version.short,
    label: version.label,
    credit: version.credit || "",
    verses: version.verses.filter((verse) => wanted.has(verse.verse)),
  }));
}

const EMPTY = Object.freeze({
  passage: null,
  slides: [],
  index: 0,
  blank: false,
  loading: "",
  error: "",
  displayConnected: false,
});

class Presenter {
  constructor() {
    this.state = EMPTY;
    this.listeners = new Set();
    this.channel = null;
    this.users = 0;
    this.lastPing = 0;
    this.watchdog = null;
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

  set(patch, broadcast = true) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
    if (broadcast) this.broadcast();
  }

  /** Opens the channel while the operator's page is open. */
  attach() {
    this.users += 1;
    if (this.channel || typeof BroadcastChannel === "undefined") return;
    this.channel = new BroadcastChannel(CHANNEL_NAME);
    this.channel.onmessage = (event) => this.receive(event.data || {});
    this.watchdog = setInterval(() => {
      const connected = Date.now() - this.lastPing < PING_TIMEOUT_MS;
      if (connected !== this.state.displayConnected) this.set({ displayConnected: connected }, false);
    }, 2000);
    this.channel.postMessage({ type: "console-ready" });
  }

  detach() {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0 || !this.channel) return;
    clearInterval(this.watchdog);
    this.channel.close();
    this.channel = null;
  }

  receive(message) {
    if (message.type === "hello" || message.type === "ping") {
      this.lastPing = Date.now();
      if (!this.state.displayConnected) this.set({ displayConnected: true }, false);
      if (message.type === "hello") this.broadcast();
    } else if (message.type === "key") {
      // Keys pressed while the projector window has focus.
      if (message.key === "next") this.next();
      else if (message.key === "prev") this.prev();
      else if (message.key === "blank") this.toggleBlank();
      else if (message.key === "clear") this.clear();
    }
  }

  /** The slide the projector should show, or null for a black screen. */
  currentSlide() {
    const { passage, slides, index, blank } = this.state;
    if (!passage || blank || !slides[index]) return null;
    return {
      id: `${passage.label}#${passage.versions.map((version) => version.id).join("+")}#${index}`,
      label: passage.label,
      columns: slideColumns(passage, slides[index]),
      part: index + 1,
      parts: slides.length,
    };
  }

  broadcast() {
    this.channel?.postMessage({ type: "state", slide: this.currentSlide() });
  }

  setLoading(label) {
    this.set({ loading: label, error: "" }, false);
  }

  setError(message) {
    this.set({ loading: "", error: message }, false);
  }

  /**
   * passage: { ref, label, versions: [{ id, short, label, credit, verses }] },
   * one entry per version shown side by side (the first is the main one).
   * `notice` is shown to the operator, e.g. when one version failed to load.
   */
  show(passage, notice = "") {
    this.set({ passage, slides: toSlides(passage.versions), index: 0, blank: false, loading: "", error: notice });
  }

  next() {
    const { slides, index } = this.state;
    if (index < slides.length - 1) this.set({ index: index + 1, blank: false });
  }

  prev() {
    const { index } = this.state;
    if (index > 0) this.set({ index: index - 1, blank: false });
  }

  toggleBlank() {
    if (this.state.passage) this.set({ blank: !this.state.blank });
  }

  clear() {
    this.set({ passage: null, slides: [], index: 0, blank: false });
  }
}

export const presenter = new Presenter();

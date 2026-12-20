// Wraps the browser's built-in speech recognition (Chrome and Edge). It is
// free and runs on Google's/Microsoft's servers, so it needs internet, and it
// always listens to the browser's default microphone: set the mixer input as
// the microphone in Chrome's settings.
//
// Chrome ends a recognition session by itself after a stretch of silence or a
// minute or so of speech, so the listener restarts it until told to stop, and
// backs off while the internet is down.

export function speechSupported() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

const FATAL = {
  "not-allowed": "Microphone access was blocked. Allow the microphone for this site in Chrome (the icon at the right of the address bar), then press Start again.",
  "service-not-allowed": "This browser will not run speech recognition here. Use Google Chrome or Microsoft Edge.",
  "audio-capture": "No microphone or audio input was found. Check the cable from the mixer and Chrome's microphone setting.",
  "language-not-supported": "This speech language is not available. Choose another one in the settings.",
};

export class SpeechListener {
  constructor({ lang, onText, onStatus }) {
    this.lang = lang;
    this.onText = onText;
    this.onStatus = onStatus;
    this.wanted = false;
    this.recognition = null;
    this.restartTimer = null;
    this.failures = 0;
    this.lastError = null;
    // The phrase still being spoken, if Chrome has not finished it yet.
    this.pending = "";
  }

  start() {
    this.wanted = true;
    this.failures = 0;
    this.begin();
  }

  stop() {
    this.wanted = false;
    clearTimeout(this.restartTimer);
    const recognition = this.recognition;
    this.recognition = null;
    try {
      recognition?.abort();
    } catch {
      // Already stopped.
    }
    this.onStatus({ state: "off" });
  }

  setLang(lang) {
    this.lang = lang;
    // Ending the session makes it restart with the new language.
    try {
      this.recognition?.stop();
    } catch {
      // Not running.
    }
  }

  begin() {
    if (!this.wanted) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    recognition.lang = this.lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      this.onStatus({ state: "listening" });
    };

    recognition.onresult = (event) => {
      this.failures = 0;
      let pending = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        this.onText(result[0].transcript, result.isFinal);
        if (!result.isFinal) pending += result[0].transcript;
      }
      this.pending = pending;
    };

    recognition.onerror = (event) => {
      this.lastError = event.error;
      if (FATAL[event.error]) {
        this.wanted = false;
        this.onStatus({ state: "error", message: FATAL[event.error] });
      } else if (event.error === "network") {
        this.onStatus({ state: "reconnecting", message: "The internet connection dropped. Reconnecting…" });
      }
      // "no-speech" and "aborted" are normal; the session simply restarts.
    };

    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = null;
      // Chrome drops a phrase it had not finished when a session ends (it
      // does so every minute or so), so pass it on as finished.
      if (this.pending.trim()) this.onText(this.pending, true);
      this.pending = "";
      if (!this.wanted) return;
      const delay = this.lastError === "network" ? Math.min(10000, 1000 * 2 ** this.failures) : 250;
      if (this.lastError === "network") this.failures += 1;
      this.lastError = null;
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => this.begin(), delay);
    };

    this.recognition = recognition;
    try {
      recognition.start();
    } catch {
      this.recognition = null;
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => this.begin(), 1000);
    }
  }
}

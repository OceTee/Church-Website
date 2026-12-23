// The built-in speech recogniser: runs on this computer, inside the page, so
// it works in any modern browser (Brave, Chromium, Firefox, Chrome, Edge)
// without Google and without sending the sound anywhere. The recogniser's
// files (about 71 MB) are downloaded from this site once and kept.
//
// It hears everything that is said, like comparable church tools, rather than
// only Bible words: preachers read and quote far more often than they give a
// full "book, chapter, verse", and an accent it misjudges then costs a word,
// not the whole reference.
//
// It has the same shape as SpeechListener in speech.js, so the engine can use
// either.

/** Whether this browser can run the built-in recogniser. */
export function builtinSupported() {
  return (
    typeof window !== "undefined" &&
    typeof WebAssembly === "object" &&
    typeof Worker === "function" &&
    typeof AudioWorkletNode === "function" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

/**
 * The microphone settings for listening to a mixer. All of the browser's
 * clean-up is off: it is made for video calls, and treats music and a hall's
 * echo as noise, taking parts of the speech with it.
 */
export function inputConstraints(inputId) {
  return {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      ...(inputId ? { deviceId: { exact: inputId } } : {}),
    },
    video: false,
  };
}

const FIRST_TIME = "The first time, this downloads about 71 MB; after that it starts in a few seconds.";

export class BuiltinListener {
  /**
   * onText(text, isFinal), onStatus({ state, message }) as SpeechListener;
   * onError(code) for notes. inputId is a microphone's deviceId, or "".
   */
  constructor({ onText, onStatus, onError = () => {}, inputId = "" }) {
    this.onText = onText;
    this.onStatus = onStatus;
    this.onError = onError;
    this.inputId = inputId;
    this.wanted = false;
    this.worker = null;
    this.ready = null; // promise: the recogniser is loaded
    this.parts = null; // { stream, context, source, node }
    this.run = 0; // tells a start that was overtaken by stop() to give up
  }

  loadWorker() {
    if (this.ready) return this.ready;
    this.worker = new Worker(new URL("./speechWorker.js", import.meta.url), { type: "module" });
    this.ready = new Promise((resolve, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message || "the recogniser could not start"));
      this.worker.onmessage = ({ data }) => {
        if (data.type === "ready") resolve();
        else if (data.type === "error") {
          reject(new Error(data.message));
          if (this.parts) this.fail("recogniser-failed", "The recogniser stopped working. Press Start again.");
        } else if (data.type === "progress" && this.wanted && !this.parts) {
          this.onStatus({
            state: "loading",
            message: `Getting the built-in recogniser ready: ${Math.round(data.share * 100)}%. ${FIRST_TIME}`,
          });
        } else if (data.type === "text" && this.parts) {
          this.onText(data.text, data.isFinal);
        } else if (data.type === "slow" && this.parts) {
          this.onStatus({
            state: "listening",
            message:
              "This computer is struggling to keep up, so some speech was skipped. Close other programs or browser tabs if you can.",
          });
        }
      };
    });
    this.ready.catch(() => {
      this.worker?.terminate();
      this.worker = null;
      this.ready = null; // try again next time
    });
    this.worker.postMessage({ type: "load" });
    return this.ready;
  }

  fail(code, message) {
    this.stop();
    this.onStatus({ state: "error", message });
    this.onError(code);
  }

  async start() {
    if (this.wanted) return;
    this.wanted = true;
    this.run += 1;
    const run = this.run;
    const overtaken = () => run !== this.run;
    this.onStatus({ state: "loading", message: `Getting the built-in recogniser ready. ${FIRST_TIME}` });

    try {
      await this.loadWorker();
    } catch (error) {
      if (overtaken()) return;
      this.fail(
        `could not load: ${error?.message || error}`,
        "The built-in recogniser could not be loaded. Check the internet connection, then reload this page (Ctrl+Shift+R) and press Start again."
      );
      return;
    }
    if (overtaken()) return;

    let stream = null;
    let context = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia(inputConstraints(this.inputId));
      context = new AudioContext();
      const { default: worklet } = await import("./captureWorklet.js?url&no-inline");
      await context.audioWorklet.addModule(worklet);
      await context.resume();
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      context?.close().catch(() => {});
      if (overtaken()) return;
      if (error?.name === "NotAllowedError") {
        this.fail(
          "not-allowed",
          "Microphone access was blocked. Allow the microphone for this site (the icon in the address bar), then press Start again."
        );
      } else if (stream) {
        this.fail(`sound-setup: ${error?.message || error}`, "The sound could not be read. Reload this page and press Start again.");
      } else {
        this.fail(
          "audio-capture",
          this.inputId
            ? "The chosen sound input was not found. Choose another under Sound input, or check the cable from the mixer."
            : "No microphone or sound input was found. Check the cable from the mixer and the computer's sound input."
        );
      }
      return;
    }
    if (overtaken()) {
      stream.getTracks().forEach((track) => track.stop());
      context.close().catch(() => {});
      return;
    }

    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "capture", { numberOfOutputs: 0 });
    this.worker.postMessage({ type: "start", rate: context.sampleRate });
    node.port.onmessage = ({ data }) => this.worker?.postMessage({ type: "sound", samples: data }, [data.buffer]);
    source.connect(node);
    // The cable was pulled, or the sound card went away.
    stream.getAudioTracks()[0].onended = () =>
      this.fail("input-lost", "The sound input was disconnected. Check the cable from the mixer, then press Start again.");
    this.parts = { stream, context, source, node };
    this.onStatus({ state: "listening", message: "" });
  }

  stop() {
    this.wanted = false;
    this.run += 1;
    const parts = this.parts;
    this.parts = null;
    if (parts) {
      this.worker?.postMessage({ type: "stop" });
      parts.node.port.onmessage = null;
      parts.source.disconnect();
      for (const track of parts.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      parts.context.close().catch(() => {});
    }
    this.onStatus({ state: "off" });
  }

  /** English only: the language setting does not apply here. */
  setLang() {}

  /** Listens to another sound input (restarts if running). */
  setInput(inputId) {
    if (inputId === this.inputId) return;
    this.inputId = inputId;
    if (this.wanted) {
      this.stop();
      this.start();
    }
  }
}

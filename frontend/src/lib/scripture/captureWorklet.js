// Runs on the browser's audio thread and passes the sound on in blocks of
// about a tenth of a second. Being off the page's own thread, it loses
// nothing while the page is busy (loading a passage, say).

/* global AudioWorkletProcessor, registerProcessor */

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(4096);
    this.filled = 0;
  }

  process([input]) {
    const channels = input.length;
    if (channels) {
      for (let i = 0; i < input[0].length; i += 1) {
        // A mixer may feed only one side: add the sides together.
        let sum = 0;
        for (let c = 0; c < channels; c += 1) sum += input[c][i];
        this.block[this.filled] = sum / channels;
        this.filled += 1;
        if (this.filled === this.block.length) {
          this.port.postMessage(this.block, [this.block.buffer]);
          this.block = new Float32Array(4096);
          this.filled = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("capture", Capture);

// The built-in recogniser's model: Kroko's English community model (streaming
// Zipformer), licensed CC-BY-SA. The files are put in public/models/ by
// scripts/fetch-speech-model.mjs, which checks them against these sizes and
// fingerprints, and served by this site.

const NAME = "kroko-en-2025-08-06";

export const MODEL = {
  name: NAME,
  path: `/models/${NAME}`,
  cache: `speech-model-${NAME}`,
  source:
    "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06/resolve/572aaf4e2e0c603c3fc2a574d096e755a178faa1",
  files: {
    "encoder.onnx": { size: 70092599, sha256: "d4881c57449d581e0770fd53fa66c2fdc6cd167d92ece7c715e603defc96d9d4" },
    "decoder.onnx": { size: 617488, sha256: "455ba38466fce8d5a57e7db68a323b684079ca4d9e1dd93a740d9b2429aae3b1" },
    "joiner.onnx": { size: 336817, sha256: "d406f616736350e2a7df3e39398b78eb2fc1a2ca6973a19d3853fa3227e25b52" },
    "tokens.txt": { size: 6310, sha256: "396dbeb5f4858875690716084f54e90d339679d0ba3e6b5b584f3d7589254d2d" },
  },
};

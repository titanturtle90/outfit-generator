/* Runs the background-removal model off the main thread, so the page keeps
   scrolling while it works. Input: 320x320 normalised RGB. Output: 320x320
   "how likely is this pixel the garment" map. */
importScripts('../vendor/cutout/ort.wasm.min.js');

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../vendor/cutout/', self.location.href).href;

let session = null;
const load = () => session || (session = ort.InferenceSession.create(
  new URL('../vendor/cutout/u2netp.onnx', self.location.href).href,
  { executionProviders: ['wasm'] }));

self.onmessage = async e => {
  const { id, input } = e.data;
  try {
    const s = await load();
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, 320, 320]) });
    const map = Float32Array.from(out[s.outputNames[0]].data);
    self.postMessage({ id, map }, [map.buffer]);
  } catch (err) {
    session = null;
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};

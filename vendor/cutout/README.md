Third-party files used to cut clothes out of their photos, on the device.

- `u2netp.onnx`: U-2-Net (small), by Xuebin Qin et al., Apache License 2.0.
  https://github.com/xuebinqin/U-2-Net
- `ort.wasm.min.js`, `ort-wasm-simd.wasm`: ONNX Runtime Web 1.18.0, Microsoft,
  MIT License. https://github.com/microsoft/onnxruntime

1.18.0 is deliberate. It is the last release with a build that does not need
shared memory; the later threaded-only builds can run out of memory on iPhones.

`fonts/instrument-sans.woff2` is Instrument Sans, SIL Open Font License 1.1.

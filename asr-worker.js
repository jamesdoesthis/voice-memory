// Speech-to-text worker. Runs Whisper on this phone (in WebAssembly). Nothing is sent anywhere.
// The only network request this file can ever cause is the one-time model download,
// and only when you tap "Download once".
let asr = null;
let chain = Promise.resolve();
const hostsSeen = new Set();

// report every address this worker talks to, so the page can show you
const realFetch = self.fetch.bind(self);
self.fetch = (input, init) => {
  try {
    const url = new URL(typeof input === 'string' ? input : input.url, self.location.href);
    postMessage({ type: 'host', host: url.host, path: url.pathname.split('/').pop() });
  } catch (e) { /* ignore */ }
  return realFetch(input, init);
};

function errText(e) { return String((e && e.message) || e); }

async function load(m) {
  const t0 = performance.now();
  if (m.stub) {
    asr = async (audio) => ({ text: '[test mode] ' + (audio.length / 16000).toFixed(1) + ' seconds of speech heard' });
    postMessage({ type: 'ready', loadMs: performance.now() - t0, stub: true });
    return;
  }
  const T = await import('./transformers.web.min.js');
  const { pipeline, env } = T;
  env.allowLocalModels = true;                                   // files hosted on your own site, if any
  env.localModelPath = new URL('./models/', self.location.href).href;
  env.allowRemoteModels = !!m.remote;                            // OFF unless you tapped "Download once"
  env.useBrowserCache = true;                                    // models are saved on this phone after download
  env.backends.onnx.wasm.numThreads = 1;                         // GitHub Pages cannot enable multi-threading
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.wasmPaths = {                           // our own copy, no outside CDN
    mjs: new URL('./ort-wasm-simd-threaded.mjs', self.location.href).href,
    wasm: new URL('./ort-wasm-simd-threaded.wasm', self.location.href).href,
  };
  asr = await pipeline('automatic-speech-recognition', m.model, {
    dtype: 'q8', device: 'wasm',
    progress_callback: (d) => postMessage({ type: 'progress', data: d }),
  });
  postMessage({ type: 'ready', loadMs: performance.now() - t0, stub: false });
}

async function transcribe(m) {
  const t0 = performance.now();
  const secs = m.audio.length / 16000;
  const out = await asr(m.audio, { return_timestamps: false, chunk_length_s: 30, max_new_tokens: Math.min(400, Math.ceil(secs * 6.5) + 24) }); // a runaway repeat can never run on and on
  const o = Array.isArray(out) ? out[0] : out;
  postMessage({ type: 'result', id: m.id, text: String((o && o.text) || '').trim(), ms: performance.now() - t0 });
}

self.onmessage = (e) => {
  const m = e.data;
  chain = chain.then(async () => {
    try {
      if (m.type === 'load') await load(m);
      else if (m.type === 'transcribe') { if (!asr) throw new Error('Model is not loaded yet'); await transcribe(m); }
    } catch (err) { postMessage({ type: 'error', id: m.id, where: m.type, message: errText(err) }); }
  });
};

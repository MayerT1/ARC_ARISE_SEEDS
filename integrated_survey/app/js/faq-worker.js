// MiniLM (the GeoAI-Veritas model) running in the browser. Nothing typed here leaves the device for matching.
import { env, pipeline } from "../vendor/minilm/transformers.min.js";
const here = new URL("../vendor/minilm/", import.meta.url).href;
env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = here + "models/";
env.backends.onnx.wasm.wasmPaths = here; env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false;
let pipe, bank = [];
const embed = async (list) => (await pipe(list, { pooling: "mean", normalize: true })).tolist();
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") {
      pipe = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8", device: "wasm" });
      for (const it of data.items) for (const v of await embed([it.q, ...it.also])) bank.push({ id: it.id, v });
      postMessage({ type: "ready" });
    } else {
      const [q] = await embed([data.text]), best = {};
      for (const b of bank) { let s = 0; for (let i = 0; i < q.length; i++) s += q[i] * b.v[i]; if (!(best[b.id] >= s)) best[b.id] = s; }
      postMessage({ type: "scores", n: data.n, best });
    }
  } catch (e) { postMessage({ type: "error", n: data.n, message: String(e && e.message || e) }); }
};

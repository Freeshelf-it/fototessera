// Fototessera – il ritaglio dello sfondo gira qui, in un thread separato, così la pagina non si blocca.
// Transformers.js di Hugging Face (Apache 2.0), versione fissa dal CDN jsDelivr.
import { AutoModel, AutoProcessor, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("./vendor/", self.location.href).href;

// BiRefNet lite a 512×512 (licenza MIT), versione fissata per non cambiare all'improvviso
const MODELLO = "studioludens/birefnet-lite-512";
const REVISIONE = "962e67969ec6acec9c19fab76acee4f5e22e990c";

let pronto = null, dispositivo = "wasm";

async function scegliDispositivo() {
  try {
    if (!self.navigator.gpu) return "wasm";
    const a = await self.navigator.gpu.requestAdapter();
    if (a && a.features && a.features.has("shader-f16")) return "webgpu";
  } catch (e) {}
  return "wasm";
}

async function carica(forzaWasm) {
  dispositivo = forzaWasm ? "wasm" : await scegliDispositivo();
  const file = {};
  const progress_callback = p => {
    if (p.status === "progress" && p.file && p.total) {
      file[p.file] = { caricati: p.loaded, totale: p.total };
      const t = Object.values(file).reduce((a, f) => a + f.totale, 0);
      const c = Object.values(file).reduce((a, f) => a + f.caricati, 0);
      self.postMessage({ tipo: "download", caricati: c, totale: t });
    }
  };
  const [model, processor] = await Promise.all([
    AutoModel.from_pretrained(MODELLO, { revision: REVISIONE, dtype: "fp16", device: dispositivo, progress_callback }),
    AutoProcessor.from_pretrained(MODELLO, { revision: REVISIONE })
  ]);
  return { model, processor };
}

async function ritaglia({ id, pixel, larghezza, altezza }) {
  if (!pronto) pronto = carica(false);
  let m;
  try { m = await pronto; }
  catch (e) { pronto = carica(true); m = await pronto; } // senza scheda grafica si usa il processore
  self.postMessage({ tipo: "pronto", dispositivo });
  const img = new RawImage(new Uint8ClampedArray(pixel), larghezza, altezza, 4);
  const { pixel_values } = await m.processor(img.rgb());
  let out;
  try { out = await m.model({ input_image: pixel_values }); }
  catch (e) {
    if (dispositivo === "webgpu") { pronto = carica(true); m = await pronto; self.postMessage({ tipo: "pronto", dispositivo }); out = await m.model({ input_image: (await m.processor(img.rgb())).pixel_values }); }
    else throw e;
  }
  const t = out[Object.keys(out)[0]][0].sigmoid().mul(255).to("uint8");
  const maschera = await RawImage.fromTensor(t).resize(larghezza, altezza);
  const dati = new Uint8Array(maschera.data.buffer.slice(0));
  self.postMessage({ tipo: "fatto", id, maschera: dati }, [dati.buffer]);
}

self.onmessage = async e => {
  const d = e.data;
  if (d.tipo === "ritaglia") {
    try { await ritaglia(d); }
    catch (err) { self.postMessage({ tipo: "errore", id: d.id, messaggio: String(err && err.message || err) }); }
  }
};

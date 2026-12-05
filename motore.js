/* Fototessera – il motore: trova il volto, misura, inquadra e prepara i file (FreeShelf, licenza MIT).
   Regole della carta d'identità elettronica (Ministero dell'Interno, cartaidentita.interno.gov.it):
   35 × 45 mm, volto pari al 70–80% dell'altezza, occhi tra 23 e 31 mm dal bordo inferiore,
   sfondo chiaro e uniforme; file digitale JPG da almeno 400 dpi e al massimo 500 KB. */

export const FORMATI = {
  "35x45": { nome: "Carta d'identità e passaporto", w: 35, h: 45, volto: 0.75, occhiMin: 23, occhiMax: 31, occhi: 27.5 },
  "35x40": { nome: "35 × 40 mm (se ti chiedono questa misura)", w: 35, h: 40, volto: 0.75, occhiMin: 20, occhiMax: 27, occhi: 23.5 }
};
export const SFONDI = { bianco: "#ffffff", grigio: "#ececec", azzurro: "#e3eef8" };
export const MM = 25.4;

let landmarker = null;
export async function preparaVolti() {
  if (landmarker) return landmarker;
  const { FilesetResolver, FaceLandmarker } = await import("./vendor/mediapipe/vision_bundle.mjs");
  const base = new URL("./vendor/mediapipe/", import.meta.url).href;
  const fileset = await FilesetResolver.forVisionTasks(base + "wasm");
  landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + "face_landmarker.task", delegate: "CPU" },
    runningMode: "IMAGE", numFaces: 3, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
  });
  return landmarker;
}

/* analisi del volto sulla foto (canvas) */
export async function analizza(canvas) {
  const lm = await preparaVolti();
  const r = lm.detect(canvas);
  const W = canvas.width, H = canvas.height;
  if (!r.faceLandmarks || !r.faceLandmarks.length) return { volti: 0 };
  // il volto più grande
  let migliore = 0, area = 0;
  r.faceLandmarks.forEach((p, i) => { const xs = p.map(q => q.x), ys = p.map(q => q.y); const a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); if (a > area) { area = a; migliore = i; } });
  const p = r.faceLandmarks[migliore].map(q => ({ x: q.x * W, y: q.y * H }));
  const media = ids => ({ x: ids.reduce((a, i) => a + p[i].x, 0) / ids.length, y: ids.reduce((a, i) => a + p[i].y, 0) / ids.length });
  const occhioSx = media([33, 133, 159, 145]), occhioDx = media([362, 263, 386, 374]); // sinistra dell'immagine / destra
  const occhi = { x: (occhioSx.x + occhioDx.x) / 2, y: (occhioSx.y + occhioDx.y) / 2 };
  const mento = p[152], fronte = p[10];
  const xs = p.map(q => q.x), ys = p.map(q => q.y);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const angolo = Math.atan2(occhioDx.y - occhioSx.y, occhioDx.x - occhioSx.x); // inclinazione da raddrizzare
  const bs = {}; (r.faceBlendshapes?.[migliore]?.categories || []).forEach(c => bs[c.categoryName] = c.score);
  let yaw = 0, pitch = 0;
  const m = r.facialTransformationMatrixes?.[migliore]?.data;
  if (m) { yaw = Math.atan2(-m[8], Math.hypot(m[9], m[10])) * 180 / Math.PI; pitch = Math.atan2(m[9], m[10]) * 180 / Math.PI; }
  return { volti: r.faceLandmarks.length, punti: p, occhi, occhioSx, occhioDx, mento, fronte, box, angolo, bs, yaw, pitch };
}

/* ruota la foto per avere gli occhi in orizzontale, attorno al centro degli occhi */
export function raddrizza(canvas, a) {
  const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height;
  const x = c.getContext("2d");
  x.translate(a.occhi.x, a.occhi.y); x.rotate(-a.angolo); x.translate(-a.occhi.x, -a.occhi.y);
  // prima una copia un po' più grande, così gli angoli lasciati vuoti dalla rotazione non restano neri
  const k = 1 + Math.min(0.5, Math.abs(Math.sin(a.angolo)) * 3);
  x.drawImage(canvas, a.occhi.x * (1 - k), a.occhi.y * (1 - k), canvas.width * k, canvas.height * k);
  x.drawImage(canvas, 0, 0);
  return c;
}

/* ritaglio quadrato attorno alla testa, da mandare al modello che separa la persona dallo sfondo */
export function zonaTesta(a, W, H) {
  const hv = a.mento.y - a.fronte.y;
  const lato = Math.min(Math.max(W, H), hv * 3.4);
  const cx = a.occhi.x, cy = a.occhi.y + hv * 0.15;
  const x0 = Math.round(Math.max(0, Math.min(W - lato, cx - lato / 2))), y0 = Math.round(Math.max(0, Math.min(H - lato, cy - lato / 2)));
  return { x0, y0, w: Math.round(Math.min(lato, W)), h: Math.round(Math.min(lato, H)) };
}

/* cima della testa (capelli compresi) dalla maschera della persona */
export function cimaTesta(maschera, mw, mh, zona, a) {
  const sx = zona.w / mw, sy = zona.h / mh;
  const c0 = Math.max(0, Math.floor((a.box.x0 - zona.x0) / sx)), c1 = Math.min(mw - 1, Math.ceil((a.box.x1 - zona.x0) / sx));
  const limite = Math.floor((a.occhi.y - zona.y0) / sy);
  let top = limite;
  for (let x = c0; x <= c1; x += 2) for (let y = 0; y < limite; y++) if (maschera[y * mw + x] > 140) { if (y < top) top = y; break; }
  const tagliata = top <= 1 && zona.y0 <= 1;
  const cima = zona.y0 + top * sy;
  // se la maschera non dà un risultato credibile, stima classica: la cima è circa una "fronte–mento" sopra gli occhi
  const hv = a.mento.y - a.fronte.y;
  const stima = a.occhi.y - hv * 1.05;
  const plausibile = cima < a.fronte.y - hv * 0.05 && cima > a.occhi.y - hv * 1.9;
  return { y: plausibile ? cima : stima, tagliata, stimata: !plausibile };
}

/* calcola dove va la foto nella fototessera: scala e posizione in mm */
export function impagina(a, cima, formato, regola = { zoom: 1, dx: 0, dy: 0 }) {
  const F = FORMATI[formato];
  const altezzaTesta = a.mento.y - cima;               // pixel della foto
  const sopra = a.occhi.y - cima;                       // dagli occhi alla cima, in pixel
  let scala = (F.h * F.volto) / altezzaTesta;           // mm per pixel: volto al 75%
  let occhiY = F.h - F.occhi;                           // occhi a metà della fascia consentita
  const margine = 1.2;
  // capelli molto alti (chignon, ricci): prima si rimpicciolisce fino al 70%, poi si abbassano gli occhi fin dove si può
  if (occhiY - sopra * scala < margine) scala = Math.max((F.h * 0.70) / altezzaTesta, (occhiY - margine) / sopra);
  if (occhiY - sopra * scala < margine) occhiY = Math.min(F.h - F.occhiMin, margine + sopra * scala);
  scala *= regola.zoom;
  return { scala, cx: F.w / 2 + regola.dx, occhiY: occhiY + regola.dy, F };
}

/* Se la foto è stretta (spalle tagliate in basso o ai lati), allunga i bordi della persona
   come fanno i programmi dei fotografi: l'ultima riga e le ultime colonne, ammorbidite, vengono stirate verso l'esterno.
   Dove c'è sfondo restano trasparenti, quindi si allunga solo la persona. */
export function allargaBordi(persona, lato, sotto) {
  const w = persona.width, h = persona.height;
  const c = document.createElement("canvas"); c.width = w + 2 * lato; c.height = h + sotto;
  const x = c.getContext("2d"); x.drawImage(persona, lato, 0);
  // l'ultima colonna e l'ultima riga vengono stirate verso l'esterno e ammorbidite; la foto vera viene ridisegnata sopra, così non si vedono giunture
  const r = Math.max(3, Math.round(Math.max(w, h) * 0.025)), sfoca = `blur(${r}px)`, m = 3 * r;
  x.filter = sfoca;
  x.drawImage(persona, 1, 0, 1, h, -m, 0, lato + 2 * m, h);
  x.drawImage(persona, w - 2, 0, 1, h, lato + w - m, 0, lato + 2 * m, h);
  x.filter = "none"; x.drawImage(persona, lato, 0);
  const riga = document.createElement("canvas"); riga.width = c.width; riga.height = 1; riga.getContext("2d").drawImage(c, 0, h - 3, c.width, 1, 0, 0, c.width, 1);
  x.filter = sfoca; x.drawImage(riga, 0, 0, c.width, 1, -m, h - m, c.width + 2 * m, sotto + 2 * m);
  x.filter = "none"; x.drawImage(persona, lato, 0);
  c.ox = lato;
  return c;
}

/* disegna la fototessera: persona ritagliata sopra lo sfondo uniforme */
export function disegna(ctx, dpi, persona, a, imp, sfondo) {
  const pxmm = dpi / MM, F = imp.F;
  const W = Math.round(F.w * pxmm), H = Math.round(F.h * pxmm);
  ctx.canvas.width = W; ctx.canvas.height = H;
  ctx.fillStyle = sfondo; ctx.fillRect(0, 0, W, H);
  const s = imp.scala * pxmm;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(persona, imp.cx * pxmm - (a.occhi.x + (persona.ox || 0)) * s, imp.occhiY * pxmm - a.occhi.y * s, persona.width * s, persona.height * s);
  return { W, H };
}

/* misure finali, per i controlli */
export function misure(a, cima, imp) {
  const F = imp.F;
  const volto = (a.mento.y - cima) * imp.scala;
  const occhiDalBasso = F.h - imp.occhiY;
  return { volto, perc: volto / F.h, occhiDalBasso, F };
}

/* la fototessera esce dalla foto originale? (in basso o ai lati) */
export function fuoriFoto(a, imp, W, H) {
  const sotto = a.occhi.y + (imp.F.h - imp.occhiY) / imp.scala, sx = a.occhi.x - imp.cx / imp.scala, dx = a.occhi.x + (imp.F.w - imp.cx) / imp.scala;
  return { sotto: sotto > H + 2, lati: sx < -2 || dx > W + 2 };
}

/* nitidezza: varianza del laplaciano nella zona del volto (scala di grigi) */
export function nitidezza(canvas, a) {
  const s = 256 / Math.max(1, a.box.x1 - a.box.x0);
  const w = Math.max(16, Math.round((a.box.x1 - a.box.x0) * s)), h = Math.max(16, Math.round((a.box.y1 - a.box.y0) * s));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(canvas, a.box.x0, a.box.y0, a.box.x1 - a.box.x0, a.box.y1 - a.box.y0, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
  let somma = 0, somma2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) { const i = y * w + xx; const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; somma += l; somma2 += l * l; n++; }
  return somma2 / n - (somma / n) ** 2;
}

/* luce: confronto tra guancia sinistra e destra */
export function luce(canvas, a) {
  const x = canvas.getContext("2d", { willReadFrequently: true });
  const zona = id => { const q = a.punti[id], r = Math.max(4, (a.box.x1 - a.box.x0) * 0.06); const d = x.getImageData(Math.round(q.x - r), Math.round(q.y - r), Math.round(2 * r), Math.round(2 * r)).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114; return s / (d.length / 4); };
  const sx = zona(50), dx = zona(280); // zigomi
  return { sx, dx, rapporto: Math.min(sx, dx) / Math.max(sx, dx), media: (sx + dx) / 2 };
}

/* JPEG con la risoluzione (dpi) scritta nell'intestazione JFIF */
export async function jpegConDpi(canvas, dpi, maxByte = Infinity) {
  let q = 0.95, blob;
  do { blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", q)); q -= 0.05; } while (blob.size > maxByte && q > 0.4);
  const b = new Uint8Array(await blob.arrayBuffer());
  if (b[2] === 0xFF && b[3] === 0xE0 && b[6] === 0x4A && b[7] === 0x46) { b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255; }
  return new Blob([b], { type: "image/jpeg" });
}

/* foglio 10 × 15 cm (verticale) con 6 fototessere e segni di taglio */
export function foglio10x15(fototessera, formato, dpi = 300) {
  const F = FORMATI[formato], pxmm = dpi / MM;
  const c = document.createElement("canvas"); c.width = Math.round(100 * pxmm); c.height = Math.round(150 * pxmm);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  const col = 2, righe = 3, gx = 8, gy = 3;
  const lw = col * F.w + (col - 1) * gx, lh = righe * F.h + (righe - 1) * gy;
  const ox = (100 - lw) / 2, oy = (150 - lh) / 2;
  x.strokeStyle = "#bbb"; x.lineWidth = Math.max(1, pxmm * 0.15);
  for (let r = 0; r < righe; r++) for (let k = 0; k < col; k++) {
    const X = (ox + k * (F.w + gx)) * pxmm, Y = (oy + r * (F.h + gy)) * pxmm;
    x.drawImage(fototessera, X, Y, F.w * pxmm, F.h * pxmm);
    // segni di taglio agli angoli
    const L = 1.8 * pxmm, o = 0.6 * pxmm, w = F.w * pxmm, h = F.h * pxmm;
    for (const [px, py, sx, sy] of [[X, Y, -1, -1], [X + w, Y, 1, -1], [X, Y + h, -1, 1], [X + w, Y + h, 1, 1]]) {
      x.beginPath(); x.moveTo(px + sx * o, py); x.lineTo(px + sx * (o + L), py); x.moveTo(px, py + sy * o); x.lineTo(px, py + sy * (o + L)); x.stroke();
    }
  }
  x.fillStyle = "#999"; x.font = `${Math.round(2.2 * pxmm)}px sans-serif`; x.textAlign = "center";
  x.fillText(`Fototessere ${F.w} × ${F.h} mm · stampa 10 × 15 cm al 100%, senza adattare`, c.width / 2, c.height - 1.4 * pxmm);
  return c;
}

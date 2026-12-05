# Fototessera

Un programma gratuito di [FreeShelf](https://freeshelf-it.github.io/) per fare **la fototessera per carta d'identità e passaporto a casa**, senza cabina e senza fotografo.

**Usalo qui: https://freeshelf-it.github.io/fototessera/**

- Scatta con la fotocamera (con ovale guida e autoscatto di 3 secondi) o carica una foto, anche HEIC dell'iPhone
- Trova il volto, raddrizza la testa e separa la persona dallo sfondo
- Sfondo uniforme bianco, grigio chiaro o azzurro chiaro
- Inquadratura nelle misure del Ministero dell'Interno: 35 × 45 mm, volto al 70–80% dell'altezza, occhi tra 23 e 31 mm dal basso (c'è anche il formato 35 × 40 mm)
- Controllo onesto della foto: occhi aperti, bocca chiusa, testa dritta, luce uniforme, messa a fuoco, definizione, cima della testa intera
- Tre uscite:
  - **foglio 10 × 15 cm** con 6 foto e segni di taglio, da stampare dal fotografo o in un negozio di stampa (costa pochi centesimi)
  - **file JPG per il Comune** (400 dpi, sotto i 500 KB, come chiede la carta d'identità elettronica)
  - **stampa su A4** a casa, 8 foto in misura reale

Tutto resta nel browser: la foto non viene caricata da nessuna parte. Nessun account, nessun cookie. Contiamo solo visite e utilizzi in forma anonima (senza dati personali) per sapere quante persone aiutiamo.

## Attenzione

Fototessera non è un servizio ufficiale. Il controllo è un aiuto, non una garanzia: la decisione finale spetta al Comune, alla Questura o all'ufficio che riceve la foto. Prima di stampare controlla tu che la foto sia recente (al massimo 6 mesi), senza occhiali scuri o riflessi, con il viso ben visibile.

## Come funziona dentro

- Volto: [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (Apache 2.0), 478 punti del viso più espressioni e orientamento della testa. Nella copia inclusa è **disattivato l'invio delle statistiche d'uso a Google**.
- Sfondo: [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) (MIT) con [Transformers.js](https://github.com/huggingface/transformers.js), in un Web Worker. La prima volta il browser scarica il modello (circa 100 MB) da Hugging Face; poi resta salvato. Se hai già usato [Via lo Sfondo](https://freeshelf-it.github.io/via-lo-sfondo/), il modello è già pronto.
- Misure: `motore.js` calcola la cima della testa dalla maschera della persona e inquadra in millimetri, a 600 dpi.
- Il file JPG porta i dpi scritti nell'intestazione, così il Comune legge la misura giusta.

Licenze delle librerie, del modello e dei caratteri in `vendor/LICENZE.txt`.

## Licenza

MIT per il codice di Fototessera. Le librerie e il modello mantengono le loro licenze.

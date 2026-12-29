# FileCraft

App Android per leggere, ascoltare e correggere documenti. Autore: rupi7800-blip. Uso privato (vedi `LICENSE`).

| Formato | Lettura | Voce | Modifica |
|---|---|---|---|
| PDF | sì | sì (non le scansioni) | evidenzia, scrivi, ruota, sposta, togli, unisci |
| Word `.docx` | sì | sì | testi dei paragrafi esistenti |
| Excel `.xlsx` `.xlsm` | sì | sì | celle |
| PowerPoint `.pptx` | anteprima semplificata | sì | testi esistenti |
| Testo, Markdown, CSV | sì | sì | testo |
| `.xls`, OpenDocument, EPUB, HTML, immagini | sì | dove c'è testo | no |

I vecchi `.doc` e `.ppt` vanno prima salvati nel formato nuovo.

In più: segnalibri e ripresa dall’ultimo punto letto, cartella del file, pagina intera, tre modi di scorrimento, sei stili grafici (il classico con quattro colori), grandezza (barra, percentuali, «Adatta a pagina»), modalità Lettura e Libro (con luce automatica) e scelta della voce.

## Costruire il file installabile

Servono Node 24, Java 21 e gli strumenti Android (`ANDROID_HOME`).

```
npm install
npm run apk     # android/app/build/outputs/apk/debug/app-debug.apk
npm run prove   # prove nel navigatore (dopo npm run build)
```

## Com'è fatto

- `src/` interfaccia; `src/viste/` un lettore per tipo di file
- `src/office.js`, `src/celle.js`, `src/pdfModifiche.js` modifiche ai file
- `src/ponte.js` collegamento con Android
- `android/app/src/main/java/.../FileCraftPlugin.java` file, cartella, voce, pagina intera

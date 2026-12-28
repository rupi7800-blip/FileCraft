import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import lavoratore from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { crea, frasi } from '../comune.js'
import * as modifiche from '../pdfModifiche.js'

GlobalWorkerOptions.workerSrc = lavoratore

export async function vistaPdf(dati, { larghezza, scala, chiediPassword }) {
  const risorse = new URL('pdfjs/', document.baseURI).href
  const compito = getDocument({ data: dati.slice(), cMapUrl: `${risorse}cmaps/`, cMapPacked: true, standardFontDataUrl: `${risorse}standard_fonts/`, wasmUrl: `${risorse}wasm/` })
  compito.onPassword = (rispondi, motivo) => {
    const p = chiediPassword(motivo === 2)
    if (p === null) compito.destroy()
    else rispondi(p)
  }
  const doc = await compito.promise
  const pagine = []
  const stato = []

  for (let i = 0; i < doc.numPages; i++) {
    const elemento = crea('div', 'pagina pdf')
    pagine.push(elemento)
    stato.push({ disegnata: false, viewport: null })
  }

  // Le dimensioni vengono dalla prima pagina; ogni pagina corregge le proprie quando viene disegnata.
  const prima = await doc.getPage(1)
  const base = prima.getViewport({ scale: 1 })
  const larga = Math.min(larghezza - 20, 1000) * scala
  for (const el of pagine) Object.assign(el.style, { width: `${larga}px`, height: `${larga * base.height / base.width}px` })

  function disegna(i) {
    const s = stato[i]
    if (!s.disegnata) {
      s.disegnata = true
      // Se il disegno fallisce, si potrà ritentare.
      s.fatto = traccia(i, (s.turno = (s.turno ?? 0) + 1)).catch(e => {
        s.disegnata = false
        throw e
      })
    }
    return s.fatto
  }

  async function traccia(i, turno) {
    const s = stato[i]
    const el = pagine[i]
    const pagina = await doc.getPage(i + 1)
    // Se nel frattempo la pagina è stata liberata, questo disegno non serve più.
    if (s.turno !== turno) return
    const fattore = larga / pagina.getViewport({ scale: 1 }).width
    const viewport = pagina.getViewport({ scale: fattore })
    s.viewport = viewport
    el.style.height = `${viewport.height}px`
    const densita = Math.min(devicePixelRatio || 1, 2)
    const tela = crea('canvas')
    tela.width = Math.floor(viewport.width * densita)
    tela.height = Math.floor(viewport.height * densita)
    el.prepend(tela)
    await pagina.render({ canvas: tela, viewport, transform: [densita, 0, 0, densita, 0, 0] }).promise
    if (s.turno !== turno) return tela.remove()
    const strato = crea('div', 'textLayer')
    strato.style.setProperty('--total-scale-factor', fattore)
    strato.style.setProperty('--scale-factor', fattore)
    tela.after(strato)
    await new TextLayer({ textContentSource: pagina.streamTextContent(), container: strato, viewport }).render()
  }

  function libera(i) {
    if (!stato[i].disegnata) return
    stato[i].disegnata = false
    stato[i].turno++
    pagine[i].querySelectorAll('canvas, .textLayer').forEach(e => e.remove())
  }

  const osservatore = new IntersectionObserver(voci => {
    for (const v of voci) {
      const i = pagine.indexOf(v.target)
      if (v.isIntersecting) disegna(i).catch(e => console.warn(e))
      else libera(i)
    }
  }, { rootMargin: '100% 100%' })
  pagine.forEach(p => osservatore.observe(p))

  return {
    pagine,
    stato,
    /** Disegna in anticipo una pagina ancora nascosta, così è pronta quando si sfoglia. */
    async prepara(i) {
      stato.forEach((_, n) => Math.abs(n - i) > 3 && libera(n))
      if (pagine[i]) await disegna(i).catch(e => console.warn(e))
    },
    async segmenti(i) {
      const contenuto = await (await doc.getPage(i + 1)).getTextContent()
      const testo = contenuto.items.map(x => (x.str ?? '') + (x.hasEOL ? ' ' : '')).join('').replace(/-\s+(?=\p{Ll})/gu, '')
      return frasi(testo).map(f => ({ testo: f, elemento: pagine[i] }))
    },
    modifiche,
    chiudi() {
      osservatore.disconnect()
      compito.destroy()
    }
  }
}

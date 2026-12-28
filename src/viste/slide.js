// Anteprima semplificata di PowerPoint: testi e immagini al loro posto, senza sfondi né animazioni.
import JSZip from 'jszip'
import { crea, segmentiDaElemento } from '../comune.js'
import { leggiXml, elementi, figlio, collegamenti } from '../xml.js'
import { partiSlide } from '../office.js'

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const EMU_PER_PUNTO = 12700

function posizione(forma) {
  const xfrm = figlio(figlio(forma, 'spPr') ?? forma, 'xfrm') ?? figlio(forma, 'xfrm')
  const off = figlio(xfrm, 'off')
  const ext = figlio(xfrm, 'ext')
  if (!off || !ext) return null
  return { x: +off.getAttribute('x'), y: +off.getAttribute('y'), w: +ext.getAttribute('cx'), h: +ext.getAttribute('cy') }
}

const segnaposto = forma => {
  const ph = elementi(forma, 'ph')[0]
  return ph ? { tipo: ph.getAttribute('type') ?? 'body', indice: ph.getAttribute('idx') } : null
}

export async function vistaSlide(dati, { larghezza, scala }) {
  const zip = await JSZip.loadAsync(dati)
  const leggi = async p => leggiXml(await zip.file(p).async('string'))
  const misura = elementi(await leggi('ppt/presentation.xml'), 'sldSz')[0]
  const W = +misura.getAttribute('cx')
  const H = +misura.getAttribute('cy')
  const percento = (v, totale) => `${(v / totale) * 100}%`
  const indirizzi = []
  const pagine = []

  for (const parte of await partiSlide(zip)) {
    const doc = await leggi(parte)
    const rel = await collegamenti(zip, parte)
    // Le forme senza coordinate le prendono dal modello di pagina e poi dallo schema.
    const modelli = []
    let base = parte
    let collegati = rel
    for (const tipo of ['/slideLayout', '/slideMaster']) {
      const r = [...collegati.values()].find(v => v.tipo.endsWith(tipo))
      if (!r || !zip.file(r.percorso)) break
      base = r.percorso
      modelli.push(elementi(await leggi(base), 'sp'))
      collegati = await collegamenti(zip, base)
    }
    const ereditata = ph => {
      for (const forme of modelli) {
        const uguale = forme.find(f => {
          const s = segnaposto(f)
          return s && (ph.indice ? s.indice === ph.indice : s.tipo === ph.tipo)
        }) ?? forme.find(f => segnaposto(f)?.tipo === ph.tipo)
        const p = uguale && posizione(uguale)
        if (p) return p
      }
      return null
    }

    const pagina = crea('section', 'pagina diapositiva')
    const largaPx = Math.min(larghezza - 20, 1000) * scala
    Object.assign(pagina.style, { width: `${largaPx}px`, height: `${largaPx * H / W}px`, maxWidth: scala > 1 ? 'none' : '' })
    let scorta = 0

    for (const forma of doc.getElementsByTagName('*')) {
      if (!['sp', 'pic', 'graphicFrame'].includes(forma.localName)) continue
      const ph = segnaposto(forma)
      const p = posizione(forma) ?? (ph && ereditata(ph)) ?? { x: W * 0.05, y: H * (0.05 + 0.2 * scorta++), w: W * 0.9, h: H * 0.2 }
      const stile = { left: percento(p.x, W), top: percento(p.y, H), width: percento(p.w, W), height: percento(p.h, H) }
      if (forma.localName === 'pic') {
        const id = elementi(forma, 'blip')[0]?.getAttributeNS(R, 'embed')
        const file = id && rel.get(id) && zip.file(rel.get(id).percorso)
        if (!file) continue
        const u = URL.createObjectURL(await file.async('blob'))
        indirizzi.push(u)
        const img = crea('img')
        img.src = u
        img.alt = ''
        Object.assign(img.style, stile)
        pagina.append(img)
        continue
      }
      const blocco = crea('div', 'blocco')
      Object.assign(blocco.style, stile)
      const titolo = ph && /title/i.test(ph.tipo)
      for (const par of elementi(forma, 'p')) {
        const testo = elementi(par, 't').map(t => t.textContent).join('')
        if (!testo) continue
        const rPr = elementi(par, 'rPr')[0]
        const punti = rPr?.getAttribute('sz') ? rPr.getAttribute('sz') / 100 : titolo ? 36 : 18
        const riga = crea('p', '', testo)
        riga.style.fontSize = `${(punti * EMU_PER_PUNTO / W) * 100}cqw`
        if (titolo || rPr?.getAttribute('b') === '1') riga.style.fontWeight = '700'
        blocco.append(riga)
      }
      if (blocco.childElementCount) pagina.append(blocco)
    }
    pagine.push(pagina)
  }
  if (!pagine.length) throw new Error('La presentazione non contiene diapositive')
  return { pagine, segmenti: async i => segmentiDaElemento(pagine[i]), chiudi: () => indirizzi.forEach(u => URL.revokeObjectURL(u)) }
}

// Modifica "chirurgica" dei testi di Word e PowerPoint: si toccano solo le lettere cambiate,
// così stili, immagini e impaginazione restano quelli originali.
import JSZip from 'jszip'
import { leggiXml, scriviXml, elementi, collegamenti } from './xml.js'

function testiDi(paragrafo) {
  return elementi(paragrafo, 't').filter(t => {
    let n = t.parentNode
    while (n && n.localName !== 'p') n = n.parentNode
    return n === paragrafo && t.namespaceURI === paragrafo.namespaceURI
  })
}

export function cambiaTesto(nodi, nuovo) {
  const vecchio = nodi.map(n => n.textContent).join('')
  if (nuovo === vecchio) return false
  let inizio = 0
  while (inizio < vecchio.length && inizio < nuovo.length && vecchio[inizio] === nuovo[inizio]) inizio++
  let coda = 0
  while (coda < vecchio.length - inizio && coda < nuovo.length - inizio && vecchio[vecchio.length - 1 - coda] === nuovo[nuovo.length - 1 - coda]) coda++
  const fine = vecchio.length - coda
  const aggiunto = nuovo.slice(inizio, nuovo.length - coda)
  let posizione = 0
  let inserito = false
  for (const nodo of nodi) {
    const testo = nodo.textContent
    const da = posizione
    const a = da + testo.length
    posizione = a
    const riceve = !inserito && inizio >= da && inizio <= a
    if (!riceve && (a <= inizio || da >= fine)) continue
    const prima = testo.slice(0, Math.max(0, inizio - da))
    const dopo = testo.slice(Math.max(0, fine - da))
    nodo.textContent = prima + (riceve ? aggiunto : '') + dopo
    if (nodo.localName === 't' && nodo.prefix === 'w') nodo.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
    inserito ||= riceve
  }
  return true
}

export async function partiSlide(zip) {
  const principale = 'ppt/presentation.xml'
  const doc = leggiXml(await zip.file(principale).async('string'))
  const rel = await collegamenti(zip, principale)
  return elementi(doc, 'sldId')
    .map(s => rel.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'))?.percorso)
    .filter(p => p && zip.file(p))
}

/** tipo: 'word' | 'slide'. Restituisce i gruppi di paragrafi e una funzione che produce il nuovo file. */
export async function apriTesti(dati, tipo) {
  const zip = await JSZip.loadAsync(dati)
  const parti = tipo === 'word' ? ['word/document.xml'] : await partiSlide(zip)
  const gruppi = []
  for (const [i, parte] of parti.entries()) {
    const doc = leggiXml(await zip.file(parte).async('string'))
    const paragrafi = elementi(doc, 'p')
      .map(p => testiDi(p))
      .filter(nodi => nodi.length)
      .map(nodi => ({ nodi, testo: nodi.map(n => n.textContent).join('') }))
    gruppi.push({ parte, doc, titolo: tipo === 'word' ? '' : `Diapositiva ${i + 1}`, paragrafi })
  }
  return {
    gruppi,
    async salva(nuoviTesti) {
      let i = 0
      for (const g of gruppi) {
        let cambiato = false
        for (const p of g.paragrafi) cambiato = cambiaTesto(p.nodi, nuoviTesti[i++]) || cambiato
        if (cambiato) zip.file(g.parte, scriviXml(g.doc))
      }
      return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    }
  }
}

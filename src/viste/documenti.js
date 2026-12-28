import JSZip from 'jszip'
import { renderAsync } from 'docx-preview'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { crea, segmentiDaElemento, decodifica } from '../comune.js'
import { leggiXml, elementi, risolvi } from '../xml.js'
import { estensione } from '../formati.js'

// I documenti sono materiale di altri: niente programmi, moduli o stili che escano dal riquadro.
const ripulisci = html => DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe'], FORBID_ATTR: ['style', 'id', 'name', 'srcset'] })

const vista = (pagine, extra = {}) => ({ pagine, segmenti: async i => segmentiDaElemento(pagine[i]), chiudi() {}, ...extra })

/** Raggruppa i blocchi in pagine, per lo scorrimento orizzontale o a pagina singola. */
function impagina(blocchi, scala, quanti = 40) {
  const pagine = []
  for (let i = 0; i === 0 || i < blocchi.length; i += quanti) {
    const p = crea('article', 'pagina testo-doc')
    p.style.zoom = scala
    p.append(...blocchi.slice(i, i + quanti))
    pagine.push(p)
  }
  return pagine
}

export async function vistaWord(dati, { larghezza, scala }) {
  const appoggio = crea('div', 'word')
  const stili = crea('div')
  appoggio.append(stili)
  const corpo = crea('div')
  appoggio.append(corpo)
  appoggio.style.cssText = 'position:absolute; visibility:hidden; left:0; top:0'
  document.body.append(appoggio)
  try {
    await renderAsync(dati, corpo, stili, { inWrapper: true, breakPages: true, renderAltChunks: false, useBase64URL: true })
    const sezioni = Array.from(corpo.querySelectorAll('section.docx'))
    if (!sezioni.length) throw new Error('Documento vuoto o non leggibile')
    const larga = Math.max(...sezioni.map(s => s.offsetWidth))
    const pagine = sezioni.map(s => {
      const pagina = crea('div', 'word')
      const involucro = crea('div', 'docx-wrapper')
      involucro.style.zoom = Math.min(1, (larghezza - 20) / larga) * scala
      involucro.append(s)
      pagina.append(involucro)
      return pagina
    })
    pagine[0].prepend(...stili.childNodes)
    return vista(pagine)
  } finally {
    appoggio.remove()
  }
}

export function vistaTesto(dati, { nome, scala }) {
  const testo = decodifica(dati)
  const e = estensione(nome)
  if (e === 'md') {
    const t = crea('template')
    t.innerHTML = ripulisci(marked.parse(testo))
    return vista(impagina(Array.from(t.content.children), scala))
  }
  if (e === 'csv' || e === 'tsv') return null // mostrati come tabella dal chiamante
  const righe = testo.split(/\r?\n/).map(r => crea('p', 'riga', r || ' '))
  return vista(impagina(righe, scala, 120))
}

export function vistaHtml(dati, { scala }) {
  const t = crea('template')
  t.innerHTML = ripulisci(decodifica(dati))
  const pagina = crea('article', 'pagina testo-doc')
  pagina.style.zoom = scala
  pagina.append(t.content)
  return vista([pagina])
}

export async function vistaImmagine(dati, { nome, scala, larghezza }) {
  const tipo = estensione(nome) === 'svg' ? 'image/svg+xml' : ''
  const indirizzo = URL.createObjectURL(new Blob([dati], { type: tipo }))
  const pagina = crea('div', 'pagina immagine')
  const img = crea('img')
  img.src = indirizzo
  img.alt = nome
  // La misura serve subito (per "Adatta a pagina"): si aspetta che l'immagine sia pronta.
  await img.decode().catch(() => {})
  // 100% è la misura naturale, ridotta se non sta in larghezza; le percentuali partono da lì.
  const disponibile = larghezza - 22
  img.style.width = `${Math.min(img.naturalWidth || disponibile, disponibile) * scala}px`
  img.style.maxWidth = 'none'
  pagina.style.width = 'fit-content'
  pagina.append(img)
  return vista([pagina], { chiudi: () => URL.revokeObjectURL(indirizzo) })
}

export async function vistaEpub(dati, { scala }) {
  const zip = await JSZip.loadAsync(dati)
  const leggi = async p => leggiXml(await zip.file(p).async('string'))
  const indice = elementi(await leggi('META-INF/container.xml'), 'rootfile')[0].getAttribute('full-path')
  const opf = await leggi(indice)
  const voci = new Map(elementi(opf, 'item').map(i => [i.getAttribute('id'), risolvi(indice, decodeURIComponent(i.getAttribute('href')))]))
  const indirizzi = []
  const pagine = []
  for (const rif of elementi(opf, 'itemref')) {
    const parte = voci.get(rif.getAttribute('idref'))
    const file = parte && zip.file(parte)
    if (!file) continue
    const t = crea('template')
    t.innerHTML = ripulisci(await file.async('string'))
    for (const img of t.content.querySelectorAll('img')) {
      const sorgente = img.getAttribute('src')
      const f = sorgente && zip.file(risolvi(parte, decodeURIComponent(sorgente)))
      if (!f) continue
      const u = URL.createObjectURL(await f.async('blob'))
      indirizzi.push(u)
      img.src = u
    }
    const pagina = crea('article', 'pagina testo-doc')
    pagina.style.zoom = scala
    pagina.append(t.content)
    if (pagina.textContent.trim() || pagina.querySelector('img')) pagine.push(pagina)
  }
  if (!pagine.length) throw new Error('Il libro è vuoto o protetto')
  return vista(pagine, { chiudi: () => indirizzi.forEach(u => URL.revokeObjectURL(u)) })
}

/** Testi e presentazioni OpenDocument, in sola lettura e senza impaginazione. */
export async function vistaOdf(dati, { scala }) {
  const zip = await JSZip.loadAsync(dati)
  const doc = leggiXml(await zip.file('content.xml').async('string'))
  const blocchiDi = nodo => Array.from(nodo.getElementsByTagName('*'))
    .filter(e => e.namespaceURI?.endsWith(':text:1.0') && (e.localName === 'p' || e.localName === 'h'))
    .map(e => crea(e.localName === 'h' ? 'h3' : 'p', '', e.textContent))
  const diapositive = elementi(doc, 'page').filter(e => e.namespaceURI?.includes(':drawing:'))
  if (diapositive.length) return vista(diapositive.flatMap(d => impagina(blocchiDi(d), scala, 1000)))
  return vista(impagina(blocchiDi(doc), scala))
}

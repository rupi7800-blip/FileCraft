// Scrive le celle direttamente nel file .xlsx senza rigenerarlo: colori, bordi e grafici restano.
import JSZip from 'jszip'
import { leggiXml, scriviXml, elementi, figlio, collegamenti } from './xml.js'

const LIBRO = 'xl/workbook.xml'

const colonna = rif => [...rif.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

/** All'italiana: "12,5" e "1.000" sono numeri; "007", "+39 333" e codici lunghi restano testo. */
export function comeNumero(valore) {
  let v = valore.trim()
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(v)) v = v.replaceAll('.', '')
  if (!/^-?(0|[1-9]\d*)([.,]\d+)?$/.test(v) || v.replace(/\D/g, '').length > 15) return null
  return v.replace(',', '.')
}

function scriviCella(doc, cella, valore) {
  const ns = doc.documentElement.namespaceURI
  const crea = (nome, testo) => {
    const e = doc.createElementNS(ns, cella.prefix ? `${cella.prefix}:${nome}` : nome)
    if (testo !== undefined) e.textContent = testo
    return e
  }
  const formula = figlio(cella, 'f')
  if (formula?.hasAttribute('ref')) throw new Error(`La cella ${cella.getAttribute('r')} guida una formula ripetuta: modificala con Excel`)
  cella.replaceChildren()
  cella.removeAttribute('t')
  const numero = comeNumero(valore)
  if (valore.startsWith('=') && valore.length > 1) {
    cella.append(crea('f', valore.slice(1)))
  } else if (numero !== null) {
    cella.append(crea('v', numero))
  } else if (valore !== '') {
    cella.setAttribute('t', 'inlineStr')
    const is = crea('is')
    const t = crea('t', valore)
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
    is.append(t)
    cella.append(is)
  }
}

function trovaCella(doc, rif) {
  const ns = doc.documentElement.namespaceURI
  const dati = elementi(doc, 'sheetData')[0]
  const prefisso = dati.prefix ? `${dati.prefix}:` : ''
  const numeroRiga = Number(rif.match(/\d+$/)[0])
  const righe = Array.from(dati.children)
  let riga = righe.find(r => Number(r.getAttribute('r')) === numeroRiga)
  if (!riga) {
    riga = doc.createElementNS(ns, `${prefisso}row`)
    riga.setAttribute('r', numeroRiga)
    dati.insertBefore(riga, righe.find(r => Number(r.getAttribute('r')) > numeroRiga) ?? null)
  }
  const celle = Array.from(riga.children).filter(c => c.localName === 'c')
  let cella = celle.find(c => c.getAttribute('r') === rif)
  if (!cella) {
    cella = doc.createElementNS(ns, `${prefisso}c`)
    cella.setAttribute('r', rif)
    riga.insertBefore(cella, celle.find(c => colonna(c.getAttribute('r')) > colonna(rif)) ?? null)
    riga.removeAttribute('spans')
  }
  return cella
}

/** modifiche: Map(nomeFoglio -> Map("B3" -> "testo")) */
export async function salvaCelle(dati, modifiche) {
  const zip = await JSZip.loadAsync(dati)
  const libro = leggiXml(await zip.file(LIBRO).async('string'))
  const rel = await collegamenti(zip, LIBRO)
  for (const [nome, celle] of modifiche) {
    const foglio = elementi(libro, 'sheet').find(s => s.getAttribute('name') === nome)
    const percorso = rel.get(foglio?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'))?.percorso
    if (!percorso) throw new Error(`Non trovo il foglio ${nome}`)
    const doc = leggiXml(await zip.file(percorso).async('string'))
    for (const [rif, valore] of celle) scriviCella(doc, trovaCella(doc, rif), valore)
    zip.file(percorso, scriviXml(doc))
  }
  // L'elenco dell'ordine di calcolo può citare formule appena tolte: Excel lo ricostruisce da sé.
  if (zip.file('xl/calcChain.xml')) {
    zip.remove('xl/calcChain.xml')
    for (const [percorso, nome, attributo] of [['xl/_rels/workbook.xml.rels', 'Relationship', 'Target'], ['[Content_Types].xml', 'Override', 'PartName']]) {
      const doc = leggiXml(await zip.file(percorso).async('string'))
      elementi(doc, nome).filter(e => e.getAttribute(attributo).endsWith('calcChain.xml')).forEach(e => e.remove())
      zip.file(percorso, scriviXml(doc))
    }
  }
  // Chiede a Excel di ricalcolare tutte le formule alla prossima apertura.
  let calcolo = elementi(libro, 'calcPr')[0]
  if (!calcolo) {
    const radice = libro.documentElement
    calcolo = libro.createElementNS(radice.namespaceURI, radice.prefix ? `${radice.prefix}:calcPr` : 'calcPr')
    const prima = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst']
    radice.insertBefore(calcolo, Array.from(radice.children).find(c => prima.includes(c.localName)) ?? null)
  }
  calcolo.setAttribute('fullCalcOnLoad', '1')
  zip.file(LIBRO, scriviXml(libro))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

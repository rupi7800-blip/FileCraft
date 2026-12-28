import { PDFDocument, StandardFonts, rgb, degrees, BlendMode } from 'pdf-lib'

async function cambia(dati, fn) {
  const doc = await PDFDocument.load(dati)
  await fn(doc)
  return doc.save()
}

export const evidenzia = (dati, pagina, [x1, y1], [x2, y2]) => cambia(dati, doc => {
  doc.getPage(pagina).drawRectangle({
    x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1),
    color: rgb(1, 0.9, 0.2), opacity: 0.45, blendMode: BlendMode.Multiply
  })
})

export const scriviTesto = (dati, pagina, [x, y], testo) => cambia(dati, async doc => {
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const ammessi = new Set(font.getCharacterSet())
  const pulito = testo.replace(/\r/g, '')
  const estranei = [...new Set([...pulito].filter(c => c !== '\n' && !ammessi.has(c.codePointAt(0))))]
  if (estranei.length) throw new Error(`Nel PDF non posso scrivere: ${estranei.join(' ')}`)
  const p = doc.getPage(pagina)
  p.drawText(pulito, { x, y, size: 13, font, color: rgb(0.1, 0.2, 0.55), rotate: degrees(p.getRotation().angle), lineHeight: 16 })
})

export const ruota = (dati, pagina) => cambia(dati, doc => {
  const p = doc.getPage(pagina)
  p.setRotation(degrees((p.getRotation().angle + 90) % 360))
})

export const elimina = (dati, pagina) => cambia(dati, doc => doc.removePage(pagina))

export const sposta = (dati, pagina, verso) => cambia(dati, doc => {
  const p = doc.getPage(pagina)
  doc.removePage(pagina)
  doc.insertPage(pagina + verso, p)
})

export const unisci = (dati, altro) => cambia(dati, async doc => {
  const sorgente = await PDFDocument.load(altro)
  for (const p of await doc.copyPages(sorgente, sorgente.getPageIndices())) doc.addPage(p)
})

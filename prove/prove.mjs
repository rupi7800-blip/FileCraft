// Prove complete nel navigatore: npm run build && npm run prove
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { preview } from 'vite'
import { Document, Packer, Paragraph, TextRun, PageBreak } from 'docx'
import ExcelJS from 'exceljs'
import PptxGenJS from 'pptxgenjs'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import assert from 'node:assert/strict'

const { chromium } = createRequire(import.meta.url)('playwright')
const U = 'prove/uscita'
mkdirSync(U, { recursive: true })
const scrivi = (n, d) => writeFileSync(`${U}/${n}`, d)

const pdf = await PDFDocument.create()
for (const n of [1, 2, 3]) pdf.addPage([420, 595]).drawText(`Pagina ${n}. Il lago è calmo.`, { x: 40, y: 540, size: 18 })
scrivi('prova.pdf', await pdf.save())
scrivi('prova.docx', await Packer.toBuffer(new Document({ sections: [{ children: [
  new Paragraph({ children: [new TextRun('Scheda di '), new TextRun({ text: 'allenamento', bold: true }), new TextRun(' settimanale.')] }),
  new Paragraph({ children: [new PageBreak()] }), new Paragraph('Seconda pagina.')] }] })))
const xl = new ExcelJS.Workbook()
const f = xl.addWorksheet('Corsi')
f.addRow(['Corso', 'Iscritti', 'Quota']); f.addRow(['Taino', 12, 40]); f.addRow(['Ranco', 9, 40])
f.getCell('B4').value = { formula: 'SUM(B2:B3)', result: 21 }
f.getCell('A1').font = { bold: true }
scrivi('prova.xlsx', Buffer.from(await xl.xlsx.writeBuffer()))
const P = new (PptxGenJS.default ?? PptxGenJS)()
for (const t of ['Primo titolo', 'Secondo titolo']) P.addSlide().addText(t, { x: 1, y: 1, w: 8, h: 1, fontSize: 32 })
scrivi('prova.pptx', await P.write({ outputType: 'nodebuffer' }))
scrivi('prova.md', '# Titolo\n\nTesto con <img src=x onerror="window.violato=1"> innocuo.\n')
scrivi('prova.csv', 'nome;quota\nTaino;40\n')
scrivi('prova.txt', 'Prima riga\r\nSeconda riga\r\n')
const epub = new JSZip()
epub.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>')
epub.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>')
epub.file('a.xhtml', '<html><body><h1>Capitolo</h1><p>C\'era una volta.</p><script>window.violato=2</script></body></html>')
scrivi('prova.epub', await epub.generateAsync({ type: 'nodebuffer' }))
const odt = new JSZip()
odt.file('content.xml', '<o:doc xmlns:o="urn:o" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><text:p>Riga OpenDocument</text:p></o:doc>')
scrivi('prova.odt', await odt.generateAsync({ type: 'nodebuffer' }))

const server = await preview({ preview: { port: 4180 }, logLevel: 'silent' })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 390, height: 800 }, acceptDownloads: true })
const errori = []
page.on('pageerror', e => errori.push(e.message))
page.on('console', m => ['error', 'warning'].includes(m.type()) && errori.push(m.text()))
page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'Nota: città' : undefined))
await page.goto('http://localhost:4180/')
await page.screenshot({ path: `${U}/casa.png` })

async function apri(nome) {
  if (await page.locator('#btn-chiudi').isVisible()) await page.click('#btn-chiudi')
  const [scelta] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-apri')])
  await scelta.setFiles(`${U}/${nome}`)
  await page.waitForFunction(() => /\d+ \/ \d+/.test(document.querySelector('#posizione').textContent))
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${U}/${nome.replace('.', '-')}.png` })
}
async function copia() {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Salva una copia' }).click()])
  const dati = readFileSync(await d.path())
  await page.waitForTimeout(500)
  return dati
}
const conta = async () => Number((await page.textContent('#posizione')).split('/')[1])
const testo = () => page.textContent('#pagine')

await apri('prova.pdf')
assert.equal(await conta(), 3)
assert.match(await testo(), /Il lago è calmo/)
await page.click('#btn-modifica')
await page.click('text=Evidenzia')
const r = await page.locator('.disegno').first().boundingBox()
await page.mouse.move(r.x + 30, r.y + 30); await page.mouse.down(); await page.mouse.move(r.x + 200, r.y + 60); await page.mouse.up()
await page.waitForTimeout(600)
await page.click('text=T Scrivi')
await page.locator('.disegno').first().click({ position: { x: 100, y: 200 } })
await page.waitForTimeout(600)
assert.match(await testo(), /Nota: città/)
await page.click('text=Ruota'); await page.waitForTimeout(400)
await page.click('text=Togli pagina'); await page.waitForTimeout(400)
assert.equal(await conta(), 2)
await page.click('text=Annulla'); await page.waitForTimeout(400)
assert.equal(await conta(), 3)
await page.screenshot({ path: `${U}/pdf-modificato.png` })
assert.equal((await PDFDocument.load(await copia())).getPageCount(), 3)

await apri('prova.docx')
assert.equal(await conta(), 2)
await page.click('#btn-modifica')
await page.locator('.paragrafo').first().fill('Scheda di allenamento mensile.')
const docx = await JSZip.loadAsync(await copia())
const dx = await docx.file('word/document.xml').async('string')
assert.match(dx, /mensile/)
assert.match(dx, /<w:b\/>.*?<w:t[^>]*>allenamento</s)

await apri('prova.xlsx')
assert.match(await testo(), /Taino/)
await page.click('#btn-modifica')
await page.click('td[data-rif="B2"]'); await page.fill('#valore-cella', '15'); await page.click('#btn-cella')
await page.click('td[data-rif="C5"]'); await page.fill('#valore-cella', 'nuovo & <ok>'); await page.click('#btn-cella')
const letto = new ExcelJS.Workbook()
await letto.xlsx.load(await copia())
const g = letto.getWorksheet('Corsi')
assert.equal(g.getCell('B2').value, 15)
assert.equal(g.getCell('C5').value?.richText?.[0].text ?? g.getCell('C5').value, 'nuovo & <ok>')
assert.equal(g.getCell('B4').value.formula, 'SUM(B2:B3)')
assert.equal(g.getCell('A1').font.bold, true)

await apri('prova.pptx')
assert.equal(await conta(), 2)
assert.match(await testo(), /Secondo titolo/)
await page.click('#btn-modifica')
await page.locator('.paragrafo').first().fill('Titolo corretto')
const px = await JSZip.loadAsync(await copia())
assert.match(await px.file('ppt/slides/slide1.xml').async('string'), /Titolo corretto/)

await apri('prova.txt')
await page.click('#btn-modifica')
await page.fill('.tutto', 'Cambiata\nSeconda riga\n')
assert.equal((await copia()).toString(), 'Cambiata\r\nSeconda riga\r\n')

for (const [n, atteso] of [['prova.md', /Titolo/], ['prova.csv', /Taino/], ['prova.epub', /una volta/], ['prova.odt', /OpenDocument/]]) {
  await apri(n)
  assert.match(await testo(), atteso, n)
}
assert.equal(await page.evaluate(() => window.violato), undefined)

// Dopo "Fine" lo strato dell'evidenziatore non deve restare
await apri('prova.pdf')
await page.click('#btn-modifica')
await page.click('text=Evidenzia')
await page.getByRole('button', { name: 'Fine' }).click()
assert.equal(await page.locator('.disegno').count(), 0)

// Numeri all'italiana e testo in codifica UTF-16
const { comeNumero } = await import('../src/celle.js')
for (const [v, n] of [['1.000', '1000'], ['1.234,5', '1234.5'], ['1,000', '1.000'], ['1.5', '1.5'], ['007', null]]) assert.equal(comeNumero(v), n, v)
scrivi('be.txt', Buffer.from('\ufeffperché', 'utf16le').swap16())
await apri('be.txt')
assert.match(await testo(), /perché/)

// Scorrimento, colori, pagina intera
await apri('prova.pdf')
for (const nome of ['Sfoglia →', 'Una pagina per volta', 'Continuo ↓']) {
  await page.click('#btn-opzioni'); await page.click(`text=${nome}`); await page.click('dialog form button')
  await page.click('#btn-avanti-pagina'); await page.waitForTimeout(700)
  assert.match(await page.textContent('#posizione'), /2 \/ 3/, nome)
  await page.click('#btn-indietro-pagina'); await page.waitForTimeout(700)
}
await page.click('#btn-intera')
assert.equal(await page.isVisible('#testata'), false)
await page.click('#btn-esci-intera')
await page.click('#btn-opzioni'); await page.click('text=Notte'); await page.screenshot({ path: `${U}/notte.png` }); await page.click('dialog form button')
await page.click('#btn-ascolta'); await page.waitForTimeout(500); await page.click('#voce-stop')

console.log('Errori in console:', errori)
await browser.close()
await server.httpServer.close()
console.log('Tutte le prove superate')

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

// Ogni prova parte da pagina 1, salvo quelle sui segnalibri che chiedono di ricordare.
async function apri(nome, ricordando = false) {
  if (await page.locator('#btn-chiudi').isVisible()) await page.click('#btn-chiudi')
  if (!ricordando) await page.evaluate(() => localStorage.removeItem('segnalibri'))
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

// Percentuali di grandezza su ogni tipo di vista, senza perdere le celle non salvate
const { deflateSync, crc32 } = await import('node:zlib')
const blocco = (tipo, dati) => {
  const c = Buffer.concat([Buffer.from(tipo), dati])
  const n = Buffer.alloc(4), k = Buffer.alloc(4)
  n.writeUInt32BE(dati.length); k.writeUInt32BE(crc32(c))
  return Buffer.concat([n, c, k])
}
const ihdr = Buffer.alloc(13)
ihdr[8] = 8
const immagine = (nome, l, a) => {
  ihdr.writeUInt32BE(l, 0); ihdr.writeUInt32BE(a, 4)
  scrivi(nome, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), blocco('IHDR', ihdr), blocco('IDAT', deflateSync(Buffer.alloc((l + 1) * a, 90))), blocco('IEND', Buffer.alloc(0))]))
}
immagine('prova.png', 800, 400)
immagine('piccola.png', 100, 50)
immagine('alta.png', 300, 3000)
const percento = async n => {
  await page.click('#btn-opzioni')
  await page.getByRole('button', { name: `${n}%`, exact: true }).click()
  await page.waitForTimeout(500)
  assert.match(await page.textContent('#riquadro-corpo'), new RegExp(`Grandezza: ${n}%`))
  await page.click('dialog form button')
}
for (const [nome, cosa] of [['prova.pdf', '.pdf'], ['prova.docx', 'section.docx'], ['prova.pptx', '.diapositiva'], ['prova.xlsx', 'table'], ['prova.png', '.immagine img'], ['piccola.png', '.immagine img'], ['prova.txt', '.testo-doc p']]) {
  await apri(nome)
  const misura = async () => (await page.locator(cosa).first().boundingBox())[nome.endsWith('txt') ? 'height' : 'width']
  const cento = await misura()
  for (const n of [200, 150, 75, 50, 100]) {
    await percento(n)
    const ora = await misura()
    assert.ok(Math.abs(ora / cento - n / 100) < 0.08, `${nome} al ${n}%: ${ora} su ${cento}`)
  }
}
for (const nome of ['prova.pdf', 'prova.docx', 'prova.pptx', 'prova.xlsx', 'prova.png', 'prova.txt']) {
  await apri(nome)
  if (nome === 'prova.pdf') await percento(200)
  await page.click('#btn-opzioni')
  await page.getByRole('button', { name: '⤢ Adatta a pagina' }).click()
  await page.waitForTimeout(800)
  await page.click('dialog form button')
  const [p, area] = await page.evaluate(() => [document.querySelector('.foglio .pagina, .foglio > .word'), document.querySelector('#pagine')].map(e => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]))
  assert.ok(p[0] <= area[0] + 1 && p[1] <= area[1] + 1, `${nome} non sta nello schermo: ${p} in ${area}`)
  await page.screenshot({ path: `${U}/adatta-${nome.replace('.', '-')}.png` })
}
// Immagini: "Adatta" riempie lo schermo senza uscirne, anche se piccole o molto alte
for (const nome of ['piccola.png', 'alta.png', 'prova.png']) {
  await apri(nome)
  await page.click('#btn-opzioni')
  await page.getByRole('button', { name: '⤢ Adatta a pagina' }).click()
  await page.waitForTimeout(800)
  await page.click('dialog form button')
  const img = await page.locator('.immagine img').boundingBox()
  const area = await page.locator('#pagine').boundingBox()
  assert.ok(img.width <= area.width - 18 && img.height <= area.height - 18, `${nome} esce: ${img.width}x${img.height}`)
  if (nome !== 'prova.png') assert.ok(img.width > area.width - 60 || img.height > area.height - 60 || nome === 'piccola.png' && img.width >= 290, `${nome} non adattata: ${img.width}x${img.height}`)
}

// Barra della grandezza
await apri('prova.pdf')
const largo = async () => (await page.locator('.pdf').first().boundingBox()).width
const base = await largo()
await page.locator('#zoom-barra').fill('150'); await page.waitForTimeout(600)
assert.ok(Math.abs((await largo()) / base - 1.5) < 0.05)
assert.equal(await page.textContent('#zoom-valore'), '150%')
await page.click('#zoom-meno'); await page.waitForTimeout(600)
assert.equal(await page.textContent('#zoom-valore'), '140%')

// Lettura e libro: pagina centrata e intera, si sfoglia toccando e scorrendo
const modo = async nome => {
  await page.click('#btn-modo')
  await page.getByRole('button', { name: nome }).click()
  await page.waitForTimeout(900)
}
const centrata = async (nome, quale) => {
  const r = await page.locator('#pagine > .foglio.corrente > *').boundingBox()
  const a = await page.locator('#pagine').boundingBox()
  assert.ok(r.width <= a.width + 1 && r.height <= a.height + 1, `${nome} ${quale} esce: ${r.width}x${r.height}`)
  assert.ok(Math.abs((r.x - a.x) - (a.x + a.width - r.x - r.width)) < 3 && Math.abs((r.y - a.y) - (a.y + a.height - r.y - r.height)) < 3, `${nome} ${quale} non centrata`)
}
for (const nome of ['📄 Lettura', '📖 Libro']) {
  await apri('prova.pdf')
  await modo(nome)
  assert.equal(await page.isVisible('#testata'), false)
  await centrata('pdf', nome)
  await page.mouse.click(370, 400); await page.waitForTimeout(800)
  assert.match(await page.textContent('#posizione'), /2 \/ 3/, nome)
  await centrata('pdf pagina 2', nome)
  assert.ok((await page.locator('.foglio.corrente canvas').count()) === 1)
  await page.mouse.move(100, 400); await page.mouse.down(); await page.mouse.move(280, 405); await page.mouse.up(); await page.waitForTimeout(800)
  assert.match(await page.textContent('#posizione'), /1 \/ 3/, `${nome} scorrendo indietro`)
  assert.equal(await page.locator('.volante').count(), 0)
  await page.screenshot({ path: `${U}/modo-${nome.slice(3)}.png` })
  await page.evaluate(() => window.fcIndietro()); await page.waitForTimeout(800)
  assert.equal(await page.isVisible('#testata'), true)
  assert.equal(await page.textContent('#zoom-valore'), '100%')
}
// Tocchi frettolosi: si chiude o si cambia file mentre la pagina si sta ancora adattando
await apri('prova.pdf')
await page.click('#btn-modo'); await page.getByRole('button', { name: '📖 Libro' }).click()
await page.evaluate(() => { window.fcIndietro(); window.fcIndietro() })
await page.waitForTimeout(900)
assert.equal(await page.isVisible('#casa'), true)
await apri('prova.pdf')
await page.click('#btn-modo'); await page.getByRole('button', { name: '📄 Lettura' }).click()
await page.evaluate(() => window.fcIndietro())
await page.waitForTimeout(900)
assert.equal(await page.textContent('#zoom-valore'), '100%')
assert.equal(await page.isVisible('#testata'), true)
assert.equal(await page.locator('.foglio').first().locator('canvas').count(), 1)

// Scelta della voce (voci finte: il navigatore di prova non ne ha)
await page.evaluate(() => {
  window.dette = []
  const finte = [{ voiceURI: 'en-1', lang: 'en-US', localService: true }, { voiceURI: 'it-2', lang: 'it-IT', localService: false }, { voiceURI: 'it-1', lang: 'it-IT', localService: true }]
  speechSynthesis.getVoices = () => finte
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t } }
  speechSynthesis.speak = u => (window.dette.push(u.voice?.voiceURI ?? ''), setTimeout(() => u.onend?.(), 3000))
  speechSynthesis.cancel = () => {}
})
await apri('prova.pdf')
await page.click('#btn-opzioni'); await page.getByRole('button', { name: '🗣 Scegli la voce' }).click()
assert.deepEqual(await page.locator('#riquadro-corpo > ul button').allTextContents(), ['Voce italiana del telefono', 'Italiano (Italia) · voce 1', 'Italiano (Italia) · voce 2 (serve la rete)'])
await page.getByRole('button', { name: 'Italiano (Italia) · voce 1' }).click()
await page.screenshot({ path: `${U}/voci.png` })
await page.click('dialog form button')
await page.evaluate(() => (window.dette = []))
await page.click('#btn-ascolta'); await page.waitForTimeout(300)
assert.equal(await page.evaluate(() => window.dette[0]), 'it-1')
assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('scelte')).voce), 'it-1')

// Testo lungo: si avanza a schermate dentro la stessa pagina
scrivi('lungo.txt', Array.from({ length: 100 }, (_, i) => `Riga ${i}`).join('\n'))
await apri('lungo.txt')
await modo('📖 Libro')
await page.mouse.click(370, 400); await page.waitForTimeout(800)
assert.ok(await page.evaluate(() => document.querySelector('.foglio.corrente').scrollTop > 400))
await page.evaluate(() => (document.body.dataset.tono = 'notte'))
await page.screenshot({ path: `${U}/modo-notte.png` })
await page.click('#btn-esci-intera', { force: true }); await page.waitForTimeout(500)
const { tonoDi } = await import('../src/libro.js')
assert.deepEqual([tonoDi(null, 23), tonoDi(null, 12), tonoDi(5, 12), tonoDi(500, 23), tonoDi(20, 12, 'notte')], ['notte', 'giorno', 'notte', 'giorno', 'notte'])

// La pagina guardata resta quella, e "più piccolo" non ingrandisce mai
await apri('prova.pdf')
await page.click('#btn-avanti-pagina'); await page.waitForTimeout(700)
await percento(200)
assert.match(await page.textContent('#posizione'), /2 \/ 3/)
await percento(50)
await page.click('#btn-opzioni')
await page.getByRole('button', { name: 'A− più piccolo' }).click()
await page.waitForTimeout(500)
assert.match(await page.textContent('#riquadro-corpo'), /Grandezza: 50%/)
await page.getByRole('button', { name: 'A+ più grande' }).click()
await page.waitForTimeout(500)
assert.match(await page.textContent('#riquadro-corpo'), /Grandezza: 70%/)
await page.click('dialog form button')
await apri('prova.xlsx')
await page.click('#btn-modifica')
await page.click('td[data-rif="A2"]'); await page.fill('#valore-cella', 'Angera'); await page.click('#btn-cella')
await percento(150)
assert.equal(await page.textContent('td[data-rif="A2"]'), 'Angera')
const dopo = new ExcelJS.Workbook()
await dopo.xlsx.load(await copia())
assert.match(JSON.stringify(dopo.getWorksheet('Corsi').getCell('A2').value), /Angera/)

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
// Stili: ognuno si sceglie dalle impostazioni, resta memorizzato e cambia inizio e lettura
scrivi('stile.md', "## Il lago d'inverno\n\nAl mattino l'acqua è ferma e le montagne sembrano più vicine.\n")
for (const [chiave, nome] of [['lago', 'Lago'], ['carta', 'Carta e inchiostro'], ['bosco', 'Bosco di notte'], ['bottega', 'Bottega'], ['essenziale', 'Essenziale'], ['classico', 'Classico']]) {
  if (await page.locator('#btn-chiudi').isVisible()) await page.click('#btn-chiudi')
  await page.click('#btn-opzioni'); await page.getByRole('button', { name: nome, exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Salvia' }).count(), chiave === 'classico' ? 1 : 0)
  await page.click('dialog form button')
  assert.equal(await page.getAttribute('html', 'data-stile'), chiave)
  await page.screenshot({ path: `${U}/stile-${chiave}-casa.png` })
  const [scelta] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tessera[data-tipo="testo"]')])
  await scelta.setFiles(`${U}/stile.md`)
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${U}/stile-${chiave}-lettura.png` })
  const fuori = await page.evaluate(() => [...document.querySelectorAll('#testata button:not([hidden]), #piede button')].filter(b => b.offsetParent && b.getBoundingClientRect().right > innerWidth + 1).map(b => b.id))
  assert.deepEqual(fuori, [], chiave)
}
assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('scelte')).stile), 'classico')
await apri('prova.pdf')
await page.click('#btn-ascolta'); await page.waitForTimeout(500); await page.click('#voce-stop')

// Segnalibri: ripresa automatica, segni a mano, lettura e libro
scrivi('segni.pdf', await (async () => { const d = await PDFDocument.create(); for (let i = 1; i <= 8; i++) d.addPage([420, 595]).drawText(`Foglio ${i}`, { x: 40, y: 540 }); return d.save() })())
const posto = async () => (await page.textContent('#posizione')).trim()
await apri('segni.pdf', true)
assert.equal(await posto(), '1 / 8')
for (let i = 0; i < 4; i++) { await page.click('#btn-avanti-pagina'); await page.waitForTimeout(500) }
await page.waitForTimeout(600)
await apri('prova.pdf', true)
await apri('segni.pdf', true)
assert.equal(await posto(), '5 / 8', 'ripresa automatica')
assert.match(await page.textContent('#avviso'), /Riprendo da pagina 5/)
await page.click('#btn-segno'); await page.getByRole('button', { name: 'Segna pagina 5' }).click()
await page.screenshot({ path: `${U}/segnalibri.png` })
await page.click('dialog form button')
assert.equal(await page.locator('#btn-segno.segnato').count(), 1)
await page.click('#btn-indietro-pagina'); await page.waitForTimeout(700)
assert.equal(await page.locator('#btn-segno.segnato').count(), 0)
await page.click('#btn-segno'); await page.getByRole('button', { name: /Vai a pagina 5/ }).click(); await page.waitForTimeout(500)
assert.equal(await posto(), '5 / 8')
await page.click('#btn-modo'); await page.getByRole('button', { name: '📖 Libro' }).click(); await page.waitForTimeout(900)
assert.equal(await posto(), '5 / 8')
await page.mouse.click(370, 400); await page.waitForTimeout(900)
await page.click('#btn-segno-intera', { force: true })
await page.waitForTimeout(600)
await page.evaluate(() => window.fcIndietro()); await page.waitForTimeout(900)
assert.equal(await posto(), '6 / 8')
await page.click('#btn-segno')
assert.equal(await page.locator('dialog .segno').count(), 2)
await page.getByRole('button', { name: 'Togli il segnalibro di pagina 5' }).click()
assert.equal(await page.locator('dialog .segno').count(), 1)
await page.click('dialog form button')
// Testo lungo in una sola pagina: si riprende dal punto esatto
scrivi('lungo2.txt', Array.from({ length: 100 }, (_, i) => `Riga ${i}`).join('\n'))
await apri('lungo2.txt', true)
await page.evaluate(() => (document.querySelector('#pagine').scrollTop = 1500)); await page.waitForTimeout(800)
await apri('prova.pdf', true)
await apri('lungo2.txt', true)
const giu = await page.evaluate(() => document.querySelector('#pagine').scrollTop)
assert.ok(Math.abs(giu - 1500) < 20, `ripreso a ${giu}`)
// Cambiando modalità e grandezza il punto dentro la pagina resta
await page.click('#btn-modo'); await page.getByRole('button', { name: '📄 Lettura' }).click(); await page.waitForTimeout(900)
await page.evaluate(() => window.fcIndietro()); await page.waitForTimeout(900)
const dopoModo = await page.evaluate(() => document.querySelector('#pagine').scrollTop)
assert.ok(Math.abs(dopoModo - 1500) < 60, `dopo lettura: ${dopoModo}`)
// Modificare e salvare un PDF non fa perdere i segni
await apri('segni.pdf', true)
await page.click('#btn-segno'); await page.getByRole('button', { name: /^Segna pagina|^Togli il segnalibro da/ }).first().waitFor(); await page.click('dialog form button')
const quanti = () => page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('segnalibri'))).filter(([k]) => k.startsWith('segni')).map(([k, v]) => [k.split('|')[0], v.segni.length]))
const primaDelSalvataggio = await quanti()
await page.click('#btn-modifica'); await page.click('text=Ruota'); await page.waitForTimeout(700)
await copia()
assert.deepEqual((await quanti()).sort(), primaDelSalvataggio.flatMap(([, n]) => [['segni (modificato).pdf', n], ['segni.pdf', n]]).sort())
await page.click('#btn-segno')
assert.equal(await page.locator('dialog .segno').count(), 1)
await page.click('dialog form button')

// I segni restano anche dopo aver ricaricato l'app
await page.reload(); await page.waitForSelector('#btn-apri')
await apri('lungo2.txt', true)
assert.ok(Math.abs((await page.evaluate(() => document.querySelector('#pagine').scrollTop)) - 1500) < 60)

// Recenti: sigla del formato, nome e giorno
await page.evaluate(() => localStorage.setItem('recenti', JSON.stringify([{ uri: 'content://a', nome: 'Scheda allenamento.pdf', quando: Date.now() }, { uri: 'content://b', nome: 'Preventivo.docx' }])))
await page.evaluate(() => localStorage.setItem('scelte', JSON.stringify({ stile: 'bottega' })))
await page.reload(); await page.waitForSelector('.recente')
assert.deepEqual(await page.locator('.recente .sigla').allTextContents(), ['PDF', 'DOCX'])
await page.screenshot({ path: `${U}/recenti.png` })

console.log('Errori in console:', errori)
await browser.close()
await server.httpServer.close()
console.log('Tutte le prove superate')

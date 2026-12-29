import './stile.css'
import * as ponte from './ponte.js'
import { crea, decodifica, eUtf8 } from './comune.js'
import { tipoDi, estensione, mimeDi, gruppi } from './formati.js'
import { STILI, saluto } from './stili.js'
import * as segnalibri from './segnalibri.js'
import { apriTesti } from './office.js'
import { salvaCelle } from './celle.js'
import { tonoDi, volta } from './libro.js'

const $ = id => document.getElementById(id)
const pagine = $('pagine')
const editore = $('editore')

const memoria = {
  leggi(chiave, valore) {
    try {
      return JSON.parse(localStorage.getItem(chiave) ?? 'null') ?? valore
    } catch {
      return valore
    }
  },
  scrivi: (chiave, valore) => localStorage.setItem(chiave, JSON.stringify(valore))
}
const scelte = { stile: 'lago', tema: 'salvia', scorrimento: 'verticale', voce: '', ...memoria.leggi('scelte', {}) }

let file = null // { uri, nome, tipo, dati }
let vista = null
let corrente = 0
let scala = 1
let sporco = false
let modifica = null // { salva(), attrezzi }
let annulla = []
let strumentoPdf = null
let cellaScelta = null
let occupato = false
let segnando = false // vero solo quando il documento è aperto e al suo posto
let modo = null // null, 'lettura' o 'libro'
let scalaPrima = 1
let daRipristinare = false // uscita da lettura/libro con la grandezza non ancora rimessa
let lux = null
let girando = false
let adattata = false // l'ultima grandezza scelta è "Adatta a pagina"

/** Un'operazione sul file per volta: due tocchi ravvicinati non si pestano i piedi. */
async function esclusiva(fn) {
  if (occupato) return avvisa('Un momento, sto ancora lavorando')
  occupato = true
  try {
    return await fn()
  } finally {
    occupato = false
  }
}

/** Come "esclusiva", ma aspetta il proprio turno invece di rinunciare. */
async function quandoLibero(fn) {
  while (occupato) await new Promise(r => setTimeout(r, 50))
  return esclusiva(fn)
}

// ---------- Avvisi e riquadri ----------

let timerAvviso
function avvisa(testo) {
  $('avviso').textContent = testo
  $('avviso').hidden = false
  clearTimeout(timerAvviso)
  timerAvviso = setTimeout(() => ($('avviso').hidden = true), 4500)
}
const errore = e => {
  console.error(e)
  avvisa(e?.message ?? String(e))
}

function riquadro(titolo, ...contenuto) {
  $('riquadro-titolo').textContent = titolo
  $('riquadro-corpo').replaceChildren(...contenuto)
  if (!$('riquadro').open) $('riquadro').showModal()
}

function bottone(testo, azione, classe = '') {
  const b = crea('button', classe, testo)
  b.type = 'button'
  b.onclick = () => Promise.resolve(azione(b)).catch(errore)
  return b
}

function elencoFile(voci, apri) {
  const ul = crea('ul', 'elenco')
  for (const v of voci) {
    const li = crea('li')
    li.append(bottone(v.nome, () => apri(v)))
    ul.append(li)
  }
  return ul
}

// ---------- Aspetto e scorrimento ----------

function applicaScelte() {
  if (!STILI[scelte.stile]) scelte.stile = 'lago'
  const radice = document.documentElement
  radice.dataset.stile = scelte.stile
  // I quattro colori valgono solo per lo stile classico.
  if (scelte.stile === 'classico') radice.dataset.tema = scelte.tema
  else delete radice.dataset.tema
  aggiornaBarreSistema()
  pagine.classList.toggle('orizzontale', !modo && scelte.scorrimento === 'orizzontale')
  pagine.classList.toggle('singola', Boolean(modo) || scelte.scorrimento === 'singola')
  memoria.scrivi('scelte', scelte)
}

function aggiornaBarreSistema() {
  const scuro = modo === 'libro' ? document.body.dataset.tono === 'notte'
    : scelte.stile === 'classico' ? scelte.tema === 'notte'
      : STILI[scelte.stile].scuro[file ? 1 : 0]
  ponte.barreDiSistema(scuro)
}

function mostraOpzioni() {
  const gruppo = (chiave, voci) => {
    const d = crea('div', 'scelte')
    for (const [valore, testo] of voci) {
      d.append(bottone(testo, () => {
        const dove = corrente
        scelte[chiave] = valore
        applicaScelte()
        if (vista) vaiA(dove, false)
        mostraOpzioni()
      }, scelte[chiave] === valore ? 'attivo' : ''))
    }
    return d
  }
  const stili = gruppo('stile', Object.entries(STILI).map(([k, v]) => [k, v.nome]))
  Object.values(STILI).forEach((v, i) => {
    const campione = crea('span', 'campione')
    campione.style.background = `linear-gradient(135deg, ${v.prova[0]} 50%, ${v.prova[1]} 50%)`
    stili.children[i].prepend(campione)
  })
  const contenuto = [
    crea('p', '', 'Stile'), stili,
    ...(scelte.stile === 'classico' ? [crea('p', '', 'Colori'), gruppo('tema', [['salvia', 'Salvia'], ['sabbia', 'Sabbia'], ['acqua', 'Acqua'], ['notte', 'Notte']])] : []),
    crea('p', '', 'Scorrimento'), gruppo('scorrimento', [['verticale', 'Continuo ↓'], ['orizzontale', 'Sfoglia →'], ['singola', 'Una pagina per volta']])
  ]
  if (vista) {
    const zoom = crea('div', 'scelte')
    zoom.append(
      bottone('A− più piccolo', () => ingrandisci(scala - 0.2)),
      bottone('A+ più grande', () => ingrandisci(scala + 0.2))
    )
    const percentuali = crea('div', 'scelte')
    for (const p of [200, 150, 100, 75, 50]) {
      percentuali.append(bottone(`${p}%`, () => ingrandisci(p / 100), !adattata && Math.round(scala * 100) === p ? 'attivo' : ''))
    }
    const intero = bottone('⤢ Adatta a pagina', adatta, adattata ? 'attivo' : '')
    intero.disabled = pagine.hidden
    zoom.prepend(intero)
    contenuto.push(crea('p', '', `Grandezza: ${Math.round(scala * 100)}%`), percentuali, zoom)
  }
  contenuto.push(crea('p', '', 'Lettura vocale'), bottone('🗣 Scegli la voce', mostraVoci))
  riquadro('Aspetto e scorrimento', ...contenuto)
}

const ingrandisci = nuova => esclusiva(async () => {
  // Il minimo è 50%, ma se "Adatta a pagina" è sceso sotto, "più piccolo" non deve ingrandire.
  await ridimensiona(Math.max(Math.min(0.5, scala), nuova))
  adattata = false
  if ($('riquadro').open) mostraOpzioni()
})

/** La pagina che si sta guardando sta tutta nello schermo, in larghezza e in altezza. */
const adatta = () => esclusiva(async () => {
  // Il testo va a capo in modo diverso quando cambia grandezza: si corregge in pochi passi.
  for (let passo = 0; passo < 3; passo++) {
    const r = vista.pagine[corrente].getBoundingClientRect()
    const rapporto = Math.min((pagine.clientWidth - 20) / r.width, (pagine.clientHeight - 20) / r.height)
    // Le pagine di testo sono già larghe quanto lo schermo: se ci stanno, restano così.
    if (!r.width || !r.height || Math.abs(rapporto - 1) < 0.02) break
    await ridimensiona(scala * rapporto)
  }
  adattata = true
  vaiA(corrente, false)
  mostraOpzioni()
})

async function ridimensiona(nuova) {
  const prima = scala
  const dove = corrente
  const punto = posizione()
  const mio = file
  scala = Math.min(3, Math.max(0.15, Math.floor(nuova * 100 + 1e-6) / 100))
  // Le celle cambiate e non ancora salvate devono sopravvivere al ridisegno.
  confermaCella()
  const sospese = vista.modifiche instanceof Map ? vista.modifiche : null
  try {
    await disegna()
  } catch (e) {
    if (file === mio) scala = prima
    throw e
  }
  if (file !== mio || !vista) return
  if (sospese) riportaCelle(sospese)
  if (punto) vaiAPosizione(punto)
  else vaiA(dove, false)
}

function riportaCelle(sospese) {
  for (const [foglio, celle] of sospese) {
    vista.modifiche.set(foglio, celle)
    const pagina = vista.pagine.find(p => p.querySelector('h3')?.textContent === foglio)
    for (const [rif, valore] of celle) {
      const td = pagina?.querySelector(`td[data-rif="${rif}"]`)
      if (!td) continue
      td.textContent = valore
      td.classList.add('cambiata')
    }
  }
}

// ---------- Pagine ----------

function aggiornaBarra() {
  const percento = Math.round(scala * 100)
  $('zoom-barra').value = percento
  $('zoom-valore').textContent = `${percento}%`
}

function aggiornaPosizione() {
  if (!vista) return
  const n = vista.pagine.length
  corrente = Math.max(0, Math.min(corrente, n - 1))
  $('posizione').textContent = `${corrente + 1} / ${n}`
  $('btn-indietro-pagina').disabled = corrente === 0
  $('btn-avanti-pagina').disabled = corrente === n - 1
  Array.from(pagine.children).forEach((f, i) => f.classList.toggle('corrente', i === corrente))
  aggiornaBarra()
  aggiornaSegno()
  ricordaPunto()
}

function vaiA(i, dolce = true) {
  corrente = i
  aggiornaPosizione()
  const f = pagine.children[corrente]
  if (f && !modo && scelte.scorrimento !== 'singola') f.scrollIntoView({ behavior: dolce ? 'smooth' : 'instant', block: 'start', inline: 'start' })
}

pagine.addEventListener('scroll', () => {
  if (!vista || modo || scelte.scorrimento === 'singola') return
  const fogli = Array.from(pagine.children)
  const orizzontale = scelte.scorrimento === 'orizzontale'
  const centro = orizzontale ? pagine.scrollLeft + pagine.clientWidth / 2 : pagine.scrollTop + pagine.clientHeight / 3
  const origine = fogli[0] ? (orizzontale ? fogli[0].offsetLeft : fogli[0].offsetTop) : 0
  let i = 0
  while (i + 1 < fogli.length && (orizzontale ? fogli[i + 1].offsetLeft : fogli[i + 1].offsetTop) - origine <= centro) i++
  if (i !== corrente) {
    corrente = i
    aggiornaPosizione()
  }
}, { passive: true })

// I collegamenti dentro i documenti non portano fuori dall'app.
pagine.addEventListener('click', ev => {
  if (ev.target.closest('a')) ev.preventDefault()
}, true)

async function creaVista() {
  const file_ = file
  const opzioni = {
    nome: file.nome, scala, larghezza: pagine.clientWidth || innerWidth, avvisa,
    chiediPassword: sbagliata => prompt(sbagliata ? 'Parola chiave errata, riprova' : 'Il PDF è protetto: scrivi la parola chiave'),
    scegliCella
  }
  const doc = await import('./viste/documenti.js')
  switch (file_.formato) {
    case 'pdf': return (await import('./viste/pdf.js')).vistaPdf(file_.dati, opzioni)
    case 'word': return doc.vistaWord(file_.dati, opzioni)
    case 'foglio': return (await import('./viste/foglio.js')).vistaFoglio(file_.dati, opzioni)
    case 'slide': return (await import('./viste/slide.js')).vistaSlide(file_.dati, opzioni)
    case 'testo': return doc.vistaTesto(file_.dati, opzioni) ?? (await import('./viste/foglio.js')).vistaFoglio(file_.dati, { ...opzioni, scegliCella: () => {} })
    case 'pagina': return doc.vistaHtml(file_.dati, opzioni)
    case 'epub': return doc.vistaEpub(file_.dati, opzioni)
    case 'odf': return doc.vistaOdf(file_.dati, opzioni)
    case 'immagine': return doc.vistaImmagine(file_.dati, opzioni)
  }
}

async function disegna() {
  const dove = corrente
  const alto = pagine.scrollTop
  const mio = file
  const nuova = await creaVista()
  // Intanto il documento è stato chiuso o cambiato: questo disegno si butta.
  if (file !== mio) return nuova?.chiudi()
  vista?.chiudi()
  vista = nuova
  pagine.replaceChildren(...vista.pagine.map(p => {
    const f = crea('div', 'foglio')
    f.append(p)
    return f
  }))
  corrente = dove
  aggiornaPosizione()
  if (scelte.scorrimento === 'verticale') pagine.scrollTop = alto
  else vaiA(corrente, false)
  if (strumentoPdf) preparaDisegno()
}

// ---------- Segnalibri ----------

const scorrimentoContinuo = () => !modo && scelte.scorrimento === 'verticale'

/** Dove si è arrivati: pagina e parte di pagina già passata (vale anche per testi lunghi in una pagina sola). */
function posizione() {
  const f = pagine.children[corrente]
  if (!f || pagine.hidden) return null
  const d = scorrimentoContinuo()
    ? (pagine.scrollTop - (f.offsetTop - pagine.children[0].offsetTop)) / f.offsetHeight
    : f.scrollTop / f.scrollHeight
  return Number.isFinite(d) ? { p: corrente, d: Math.round(d * 1000) / 1000 } : null
}

function vaiAPosizione({ p, d }) {
  vaiA(p, false)
  const f = pagine.children[corrente]
  if (!f) return
  if (scorrimentoContinuo()) pagine.scrollTop = f.offsetTop - pagine.children[0].offsetTop + d * f.offsetHeight
  else f.scrollTop = d * f.scrollHeight
}

/** Cambia la disposizione delle pagine senza perdere il punto di lettura. */
async function conservandoIlPunto(cambia) {
  salvaPunto()
  const punto = posizione()
  const mio = file
  segnando = false
  try {
    await cambia()
  } finally {
    if (file === mio && vista) {
      if (punto) vaiAPosizione(punto)
      segnando = true
      ricordaPunto()
    }
  }
}

function salvaPunto() {
  clearTimeout(timerPunto)
  if (!segnando || !file || !vista) return
  const p = posizione()
  if (p) segnalibri.scrivi(file.chiave, { ultima: p })
}

let timerPunto
function ricordaPunto() {
  if (!segnando) return
  clearTimeout(timerPunto)
  timerPunto = setTimeout(salvaPunto, 400)
}
// Cattura anche lo scorrimento dentro la singola pagina.
pagine.addEventListener('scroll', ricordaPunto, { passive: true, capture: true })
document.addEventListener('visibilitychange', () => document.hidden && salvaPunto())

const segniDelFile = () => (file ? segnalibri.leggi(file.chiave).segni : [])

function aggiornaSegno() {
  const qui = segniDelFile().some(s => s.p === corrente)
  for (const id of ['btn-segno', 'btn-segno-intera']) $(id).classList.toggle('segnato', qui)
}

/** Mette il segnalibro sulla pagina che si sta guardando, o lo toglie se c'è già. */
function alternaSegno() {
  const qui = posizione()
  if (!qui) return
  const segni = segniDelFile()
  const altri = segni.filter(s => s.p !== qui.p)
  const tolto = altri.length < segni.length
  segnalibri.scrivi(file.chiave, { segni: tolto ? altri : [...altri, qui].sort((a, b) => a.p - b.p) })
  aggiornaSegno()
  avvisa(tolto ? 'Segnalibro tolto' : `Segnalibro a pagina ${qui.p + 1}`)
}

function mostraSegni() {
  if (!vista || pagine.hidden) return avvisa('Prima chiudi la modifica con "Fine"')
  const segni = segniDelFile()
  const contenuto = [bottone(segni.some(s => s.p === corrente) ? `Togli il segnalibro da pagina ${corrente + 1}` : `Segna pagina ${corrente + 1}`, () => {
    alternaSegno()
    mostraSegni()
  }, 'attivo')]
  for (const segno of segni) {
    const riga = crea('div', 'segno')
    const parte = segno.d > 0.05 ? ` · al ${Math.round(segno.d * 100)}% della pagina` : ''
    riga.append(
      bottone(`Vai a pagina ${segno.p + 1}${parte}`, () => {
        $('riquadro').close()
        vaiAPosizione(segno)
      }),
      bottone('✕', () => {
        segnalibri.scrivi(file.chiave, { segni: segniDelFile().filter(s => s.p !== segno.p) })
        aggiornaSegno()
        mostraSegni()
      })
    )
    riga.lastChild.setAttribute('aria-label', `Togli il segnalibro di pagina ${segno.p + 1}`)
    contenuto.push(riga)
  }
  contenuto.push(crea('p', 'formati', 'L’ultimo punto letto viene ricordato da solo: riaprendo il file riparti da lì.'))
  riquadro('Segnalibri', ...contenuto)
}

// ---------- Apertura e chiusura ----------

async function mostra(nuovo) {
  if (!nuovo) return
  const formato = tipoDi(nuovo.nome, nuovo.tipo ?? '')
  if (formato === 'vecchio') return avvisa('I vecchi .doc e .ppt non si leggono: salvali come .docx o .pptx')
  if (!formato) return avvisa('Questo tipo di file non è ancora gestito')
  if (file && !chiudi()) return
  file = { ...nuovo, formato }
  file.chiave = segnalibri.chiaveDi(file)
  corrente = 0
  scala = 1
  adattata = false
  daRipristinare = false
  $('casa').hidden = true
  document.body.classList.remove('in-casa')
  aggiornaBarreSistema()
  $('lettore').hidden = false
  $('piede').hidden = false
  $('btn-chiudi').hidden = false
  $('btn-modo').hidden = false
  $('btn-segno').hidden = false
  $('btn-intera').hidden = false
  $('btn-cartella').hidden = !(ponte.nativo && file.uri)
  $('titolo').textContent = file.nome
  $('btn-modifica').hidden = !modificabile()
  $('posizione').textContent = 'Apro…'
  pagine.replaceChildren()
  try {
    const mio = file
    await disegna()
    if (file !== mio) return
    pagine.scrollTo(0, 0)
    ricorda(file)
    const { ultima } = segnalibri.leggi(file.chiave)
    if (ultima && (ultima.p > 0 || ultima.d > 0.02)) {
      vaiAPosizione(ultima)
      avvisa(`Riprendo da pagina ${corrente + 1}`)
    }
    aggiornaSegno()
    segnando = true
  } catch (e) {
    chiudi(true)
    errore(new Error(`Non riesco a leggere ${nuovo.nome}: ${e.message}`))
  }
}

/** Restituisce false se l'utente vuole restare per non perdere le modifiche. */
function chiudi(forza = false) {
  const daSalvare = sporco || vista?.modifiche instanceof Map && vista.modifiche.size > 0
  if (!forza && daSalvare && !confirm('Ci sono modifiche non salvate. Chiudere lo stesso?')) return false
  salvaPunto()
  segnando = false
  fermaVoce()
  esciModo(false)
  intera(false)
  esciModifica()
  vista?.chiudi()
  vista = null
  file = null
  pagine.replaceChildren()
  $('casa').hidden = false
  document.body.classList.add('in-casa')
  aggiornaBarreSistema()
  for (const id of ['lettore', 'piede', 'btn-chiudi', 'btn-segno', 'btn-segno-intera', 'btn-modo', 'btn-intera', 'btn-cartella']) $(id).hidden = true
  $('titolo').textContent = 'FileCraft'
  mostraRecenti()
  return true
}

function ricorda({ uri, nome }) {
  if (!uri) return
  const altri = memoria.leggi('recenti', []).filter(r => r.uri !== uri)
  memoria.scrivi('recenti', [{ uri, nome, quando: Date.now() }, ...altri].slice(0, 15))
}

const riapri = async v => {
  $('riquadro').close()
  try {
    await mostra(await ponte.riapri(v.uri))
  } catch {
    memoria.scrivi('recenti', memoria.leggi('recenti', []).filter(r => r.uri !== v.uri))
    mostraRecenti()
    avvisa('Il file non è più raggiungibile: aprilo di nuovo con "Apri un file"')
  }
}

function mostraRecenti() {
  const voci = memoria.leggi('recenti', [])
  $('recenti').replaceChildren(...voci.map(v => {
    const b = bottone('', () => riapri(v), 'recente')
    const testo = crea('span')
    testo.append(crea('b', '', v.nome), crea('small', '', v.quando ? new Date(v.quando).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) : ''))
    b.append(crea('span', 'sigla', estensione(v.nome).slice(0, 4).toUpperCase() || '?'), testo)
    const li = crea('li')
    li.append(b)
    return li
  }))
  $('saluto').textContent = saluto(new Date().getHours())
  if (!voci.length) $('recenti').append(crea('li', 'formati', 'Qui compariranno gli ultimi file aperti.'))
}

// ---------- Cartella ----------

async function mostraCartella(uri) {
  const alberi = memoria.leggi('alberi', {})
  const chiave = uri || 'sfoglia'
  const r = await ponte.elencoCartella(uri, alberi[chiave])
  const contenuto = []
  if (r.permesso) {
    contenuto.push(elencoFile(r.file.filter(f => tipoDi(f.nome)).sort((a, b) => a.nome.localeCompare(b.nome, 'it')), riapri))
  } else {
    contenuto.push(crea('p', '', 'Per vedere qui i file della cartella, Android chiede il tuo permesso (una volta sola).'))
  }
  const azioni = crea('div', 'scelte')
  azioni.append(bottone(r.permesso ? 'Cambia cartella' : 'Scegli la cartella', async () => {
    const s = await ponte.scegliCartella(uri)
    if (s.annullato) return
    memoria.scrivi('alberi', { ...memoria.leggi('alberi', {}), [chiave]: s.albero })
    // Senza un file di partenza conta solo la cartella appena scelta.
    await mostraCartella(uri)
  }))
  if (uri) azioni.append(bottone('Apri nel gestore file', () => ponte.apriCartella(uri)))
  contenuto.push(azioni)
  riquadro(uri ? 'Cartella del file' : 'Sfoglia', ...contenuto)
}

// ---------- Pagina intera ----------

function intera(attiva) {
  if (document.body.classList.contains('intera') === attiva) return
  document.body.classList.toggle('intera', attiva)
  $('btn-esci-intera').hidden = !attiva
  $('btn-segno-intera').hidden = !attiva
  ponte.paginaIntera(attiva)
}

// ---------- Lettura e libro ----------

/** Pagina intera sullo schermo; se è molto lunga, a tutta larghezza e si avanza a schermate. */
async function adattaModo() {
  const mio = file
  for (let passo = 0; passo < 3 && file === mio && vista; passo++) {
    const r = vista.pagine[corrente].getBoundingClientRect()
    const largo = (pagine.clientWidth - 20) / r.width
    const alto = (pagine.clientHeight - 20) / r.height
    const rapporto = alto < largo * 0.7 ? largo : Math.min(largo, alto)
    if (!r.width || !r.height || Math.abs(rapporto - 1) < 0.02) break
    await ridimensiona(scala * rapporto)
  }
}

function mostraModi() {
  const d = crea('div', 'scelte')
  const voce = (nome, testo) => bottone(testo, () => {
    $('riquadro').close()
    return nome ? entraModo(nome) : esciModo()
  }, modo === nome ? 'attivo' : '')
  d.append(voce(null, 'Normale'), voce('lettura', '📄 Lettura'), voce('libro', '📖 Libro'))
  riquadro('Visualizzazione', d, crea('p', 'formati', 'Tocca i lati o scorri col dito per cambiare pagina. Tocca al centro per far comparire ✕. Libro regola anche luce e colori da solo.'))
}

function aggiornaTono() {
  if (modo !== 'libro') return
  document.body.dataset.tono = tonoDi(lux, new Date().getHours(), document.body.dataset.tono)
  aggiornaBarreSistema()
}

let timerUscita
function mostraUscita() {
  const comandi = [$('btn-esci-intera'), $('btn-segno-intera')]
  comandi.forEach(b => b.classList.remove('nascosto'))
  clearTimeout(timerUscita)
  if (modo) timerUscita = setTimeout(() => comandi.forEach(b => b.classList.add('nascosto')), 3000)
}

async function entraModo(nome) {
  if (modifica) return avvisa('Prima chiudi la modifica con "Fine"')
  await conservandoIlPunto(() => disponiModo(nome))
}

async function disponiModo(nome) {
  fermaVoce()
  // Lo stato cambia subito, senza attese in mezzo: l'ultimo tocco vince sempre.
  if (!modo && !daRipristinare) scalaPrima = scala
  else esciLuce()
  daRipristinare = false
  modo = nome
  document.body.classList.remove('lettura', 'libro')
  document.body.classList.add(nome)
  intera(true)
  applicaScelte()
  aggiornaPosizione()
  if (nome === 'libro') {
    aggiornaTono()
    ponte.luce(true, valore => {
      lux = valore
      aggiornaTono()
    })
  }
  mostraUscita()
  await quandoLibero(async () => {
    if (!modo || !vista) return
    await adattaModo()
    await vista?.prepara?.(corrente + 1)
  })
}

function esciLuce() {
  if (modo !== 'libro') return
  lux = null
  delete document.body.dataset.tono
  ponte.luce(false)
}

/** ridisegna = false quando il documento sta per essere chiuso. */
async function esciModo(ridisegna = true) {
  if (!modo) return
  // Se il documento sta per chiudersi, il punto è già stato salvato.
  if (!ridisegna) return lasciaModo(false)
  await conservandoIlPunto(() => lasciaModo(true))
}

async function lasciaModo(ridisegna) {
  esciLuce()
  modo = null
  document.body.classList.remove('lettura', 'libro')
  clearTimeout(timerUscita)
  for (const id of ['btn-esci-intera', 'btn-segno-intera']) $(id).classList.remove('nascosto')
  intera(false)
  applicaScelte()
  daRipristinare = ridisegna
  if (ridisegna) {
    await quandoLibero(async () => {
      if (!daRipristinare || !vista) return
      daRipristinare = false
      await ridimensiona(scalaPrima)
    })
  }
}

/** Avanti o indietro: prima a schermate dentro la pagina lunga, poi alla pagina accanto. */
async function sfoglia(verso) {
  if (!vista || girando || occupato) return
  const foglio = () => pagine.children[corrente]
  const f = foglio()
  const resto = verso > 0 ? f.scrollHeight - f.clientHeight - f.scrollTop : f.scrollTop
  const dentro = resto > 4
  const meta = corrente + (dentro ? 0 : verso)
  if (meta < 0 || meta >= vista.pagine.length) return
  girando = true
  const mio = file
  try {
    if (!dentro) await vista.prepara?.(meta)
    if (file !== mio || !vista) return
    const cambia = () => {
      if (dentro) return void (foglio().scrollTop += verso * Math.min(resto, f.clientHeight - 30))
      corrente = meta
      aggiornaPosizione()
      // Tornando indietro si arriva in fondo alla pagina precedente.
      foglio().scrollTop = verso > 0 ? 0 : foglio().scrollHeight
    }
    if (modo === 'libro') await volta(pagine, foglio, cambia, verso)
    else cambia()
    if (file === mio) vista?.prepara?.(corrente + verso)
  } finally {
    girando = false
  }
}

let tocco = null
pagine.addEventListener('pointerdown', ev => {
  tocco = modo && ev.isPrimary ? { x: ev.clientX, y: ev.clientY } : null
})
pagine.addEventListener('pointercancel', () => (tocco = null))
pagine.addEventListener('pointerup', ev => {
  if (!tocco) return
  const dx = ev.clientX - tocco.x
  const dy = ev.clientY - tocco.y
  tocco = null
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) return sfoglia(dx < 0 ? 1 : -1).catch(errore)
  if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return
  const x = ev.clientX / innerWidth
  if (x < 0.3) sfoglia(-1).catch(errore)
  else if (x > 0.7) sfoglia(1).catch(errore)
  else mostraUscita()
})

let timerMisura
addEventListener('resize', () => {
  clearTimeout(timerMisura)
  timerMisura = setTimeout(() => modo && vista && quandoLibero(() => modo && vista && adattaModo()).catch(errore), 300)
})
setInterval(aggiornaTono, 60_000)

// ---------- Lettura vocale ----------

const lettura = { turno: 0, segmenti: [], i: 0, pagina: 0, pausa: false }

function segnaLettura(elemento) {
  document.querySelector('.in-lettura')?.classList.remove('in-lettura')
  elemento?.classList.add('in-lettura')
}

async function leggi() {
  const turno = ++lettura.turno
  lettura.pausa = false
  $('voce').hidden = false
  $('voce-pausa').textContent = '⏸'
  await ponte.zitto()
  while (turno === lettura.turno && vista) {
    if (lettura.i >= lettura.segmenti.length) {
      if (lettura.pagina + 1 >= vista.pagine.length) return fermaVoce()
      lettura.segmenti = await vista.segmenti(++lettura.pagina)
      lettura.i = 0
      if (turno !== lettura.turno) return
      vaiA(lettura.pagina)
      continue
    }
    const s = lettura.segmenti[lettura.i]
    segnaLettura(s.elemento)
    if (!s.elemento.classList.contains('pagina')) s.elemento.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    let r
    try {
      r = await ponte.parla(s.testo, Number($('voce-velocita').value), scelte.voce)
    } catch (e) {
      if (turno === lettura.turno) fermaVoce()
      throw e
    }
    if (turno !== lettura.turno || r.interrotto) return
    lettura.i++
  }
}

async function ascolta() {
  lettura.pagina = corrente
  lettura.segmenti = await vista.segmenti(corrente)
  lettura.i = 0
  if (!lettura.segmenti.length && vista.pagine.length === 1) return avvisa('Qui non c’è testo da leggere (forse è una scansione o un’immagine)')
  await leggi()
}

function fermaVoce() {
  lettura.turno++
  ponte.zitto()
  segnaLettura(null)
  $('voce').hidden = true
}

// ---------- Scelta della voce ----------

function nomeLingua(codice) {
  try {
    const nome = new Intl.DisplayNames(['it'], { type: 'language' }).of(codice)
    return nome.charAt(0).toUpperCase() + nome.slice(1)
  } catch {
    return codice
  }
}

async function mostraVoci() {
  const inCorso = !$('voce').hidden && !lettura.pausa
  if (inCorso) pausa()
  const tutte = await ponte.voci()
  const italiana = v => v.lingua.toLowerCase().startsWith('it')
  const ordinate = tutte.sort((a, b) => italiana(b) - italiana(a) || a.lingua.localeCompare(b.lingua) || a.rete - b.rete || a.id.localeCompare(b.id))
  const conta = {}
  const voceElenco = v => {
    const lingua = nomeLingua(v.lingua)
    const nome = `${lingua} · voce ${(conta[lingua] = (conta[lingua] ?? 0) + 1)}${v.rete ? ' (serve la rete)' : ''}`
    return { ...v, nome }
  }
  const elencate = [{ id: '', lingua: 'it', nome: 'Voce italiana del telefono' }, ...ordinate.map(voceElenco)]
  const lista = voci => {
    const ul = crea('ul', 'elenco')
    for (const v of voci) {
      const li = crea('li')
      li.append(bottone(v.nome, async b => {
        scelte.voce = v.id
        memoria.scrivi('scelte', scelte)
        b.closest('#riquadro-corpo').querySelectorAll('button.attivo').forEach(x => x.classList.remove('attivo'))
        b.classList.add('attivo')
        // Prova immediata, così si sente com'è.
        fermaVoce()
        await ponte.zitto()
        await ponte.parla(italiana(v) ? 'Ciao, leggerò io i tuoi documenti.' : v.nome, Number($('voce-velocita').value), v.id)
      }, scelte.voce === v.id ? 'attivo' : ''))
      ul.append(li)
    }
    return ul
  }
  const altre = elencate.filter(v => !italiana(v))
  const contenuto = [lista(elencate.filter(italiana))]
  if (altre.length) {
    const d = crea('details')
    d.append(crea('summary', '', `Altre lingue (${altre.length})`), lista(altre))
    d.open = altre.some(v => v.id === scelte.voce)
    contenuto.push(d)
  }
  if (ponte.nativo) contenuto.push(bottone('Installa altre voci nel telefono', ponte.impostazioniVoce))
  riquadro('Voce di lettura', ...contenuto)
}

function pausa() {
  lettura.pausa = true
  lettura.turno++
  ponte.zitto()
  $('voce-pausa').textContent = '▶'
}

$('voce-scelta').onclick = () => mostraVoci().catch(errore)
$('voce-stop').onclick = fermaVoce
$('voce-pausa').onclick = () => {
  if (lettura.pausa) return leggi().catch(errore)
  pausa()
}
const salta = verso => {
  lettura.i = Math.max(0, lettura.i + verso)
  leggi().catch(errore)
}
$('voce-prima').onclick = () => salta(-1)
$('voce-dopo').onclick = () => salta(1)
$('voce-velocita').onchange = () => !lettura.pausa && leggi().catch(errore)

// ---------- Modifica ----------

const ext = () => estensione(file.nome)

function modificabile() {
  if (file.formato === 'pdf' || file.formato === 'word' || file.formato === 'slide') return true
  if (file.formato === 'foglio') return ext() === 'xlsx' || ext() === 'xlsm'
  return file.formato === 'testo' && file.dati.length < 1_500_000
}

function barraStrumenti(...bottoni) {
  $('strumenti').replaceChildren(...bottoni)
  $('strumenti').hidden = false
}

function pulsantiSalva(prepara) {
  return [
    ...(file.uri ? [bottone('💾 Salva', () => salva(prepara, false), 'attivo')] : []),
    bottone('Salva una copia', () => salva(prepara, true)),
    bottone('Fine', fineModifica)
  ]
}

const salva = (prepara, copia) => esclusiva(() => salvaOra(prepara, copia))

async function salvaOra(prepara, copia) {
  const dati = await prepara()
  if (!dati) return
  if (copia) {
    const nome = file.nome.replace(/(\.[^.]+)?$/, ' (modificato)$1')
    const uri = await ponte.salvaCome(nome, mimeDi(file.nome), dati)
    if (uri === null) return
    // Da qui in poi si lavora sulla copia: l'originale non viene più toccato.
    file.uri = uri
    file.nome = nome
    $('titolo').textContent = nome
    $('btn-cartella').hidden = !(ponte.nativo && uri)
    ricorda(file)
  } else {
    if (!confirm(`Sovrascrivo «${file.nome}»?`)) return
    await ponte.salva(file.uri, dati)
  }
  file.dati = dati
  const nuovaChiave = segnalibri.chiaveDi(file)
  segnalibri.trasloca(file.chiave, nuovaChiave, copia)
  file.chiave = nuovaChiave
  sporco = false
  annulla = []
  avvisa(copia ? 'Copia salvata' : 'Salvato')
  esciModifica()
  await disegna()
}

function esciModifica() {
  modifica = null
  sporco = false
  annulla = []
  strumentoPdf = null
  cellaScelta = null
  pagine.querySelectorAll('.disegno').forEach(s => s.remove())
  editore.hidden = true
  editore.replaceChildren()
  pagine.hidden = false
  $('strumenti').hidden = true
  $('barra-cella').hidden = true
  $('btn-modifica').classList.remove('attivo')
  $('btn-ascolta').disabled = false
  $('grandezza').hidden = false
}

async function fineModifica() {
  const daSalvare = sporco || vista?.modifiche instanceof Map && vista.modifiche.size > 0
  if (daSalvare && !confirm('Uscire senza salvare le modifiche?')) return
  if (daSalvare) file.dati = file.originale ?? file.dati
  esciModifica()
  if (daSalvare) await disegna()
}

async function avviaModifica() {
  if (modifica) return fineModifica()
  fermaVoce()
  intera(false)
  file.originale = file.dati
  $('btn-modifica').classList.add('attivo')
  modifica = {}
  try {
    if (file.formato === 'pdf') await modificaPdf()
    else if (file.formato === 'foglio') modificaFoglio()
    else if (file.formato === 'testo') modificaTutto()
    else await modificaParagrafi()
  } catch (e) {
    esciModifica()
    throw e
  }
}

function areaDiTesto(classe, valore) {
  const t = crea('textarea', classe)
  t.value = valore
  t.addEventListener('input', () => (sporco = true))
  return t
}

function mostraEditore(...contenuto) {
  editore.replaceChildren(...contenuto)
  editore.hidden = false
  pagine.hidden = true
  $('btn-ascolta').disabled = true
  $('grandezza').hidden = true
}

function modificaTutto() {
  const testo = decodifica(file.dati)
  const bom = file.dati[0] === 0xef && file.dati[1] === 0xbb
  const windows = testo.includes('\r\n')
  const area = areaDiTesto('tutto', testo)
  if (!eUtf8(file.dati)) avvisa('Questo testo usa una codifica vecchia: salvando diventa UTF-8')
  mostraEditore(area)
  barraStrumenti(...pulsantiSalva(() => {
    const t = windows ? area.value.replace(/\n/g, '\r\n') : area.value
    return new TextEncoder().encode(bom ? `\ufeff${t}` : t)
  }))
}

async function modificaParagrafi() {
  const testi = await apriTesti(file.dati, file.formato)
  const aree = []
  const contenuto = [crea('p', 'formati', 'Correggi i testi: stile e impaginazione restano quelli originali. Qui non si aggiungono paragrafi nuovi.')]
  for (const g of testi.gruppi) {
    if (g.titolo) contenuto.push(crea('h3', '', g.titolo))
    for (const p of g.paragrafi) {
      const a = areaDiTesto('paragrafo', p.testo)
      a.rows = 1
      aree.push(a)
      contenuto.push(a)
    }
  }
  mostraEditore(...contenuto)
  barraStrumenti(...pulsantiSalva(async () => {
    // Si riparte sempre dall'originale, così un secondo salvataggio resta coerente.
    const fresco = await apriTesti(file.originale, file.formato)
    return fresco.salva(aree.map(a => a.value.replace(/\r?\n/g, ' ')))
  }))
}

function modificaFoglio() {
  barraStrumenti(crea('span', '', 'Tocca una cella'), ...pulsantiSalva(async () => {
    confermaCella()
    if (!vista.modifiche.size) return avvisa('Non hai cambiato nessuna cella')
    return salvaCelle(file.dati, vista.modifiche)
  }))
}

function scegliCella(cella) {
  if (!modifica) return
  confermaCella()
  cellaScelta = cella
  cella.td.classList.add('scelta')
  $('nome-cella').textContent = cella.rif
  $('valore-cella').value = cella.attuale
  $('barra-cella').hidden = false
  $('valore-cella').focus()
}

function confermaCella() {
  if (!cellaScelta) return
  const { foglio, rif, td, attuale } = cellaScelta
  const valore = $('valore-cella').value
  if (valore !== attuale) {
    if (!vista.modifiche.has(foglio)) vista.modifiche.set(foglio, new Map())
    vista.modifiche.get(foglio).set(rif, valore)
    td.textContent = valore
    td.classList.add('cambiata')
  }
  td.classList.remove('scelta')
  cellaScelta = null
  $('barra-cella').hidden = true
}
$('btn-cella').onclick = confermaCella
$('valore-cella').onkeydown = ev => ev.key === 'Enter' && confermaCella()

async function modificaPdf() {
  const { PDFDocument } = await import('pdf-lib')
  try {
    await PDFDocument.load(file.dati)
  } catch {
    throw new Error('Questo PDF è protetto o particolare: si può leggere ma non modificare')
  }
  const op = vista.modifiche
  const applica = fn => esclusiva(async () => {
    const nuovi = await fn()
    annulla = [...annulla.slice(-7), file.dati]
    file.dati = nuovi
    sporco = true
    await disegna()
    return true
  })
  modifica.applica = applica
  const strumento = (nome, testo) => bottone(testo, b => {
    strumentoPdf = strumentoPdf === nome ? null : nome
    $('strumenti').querySelectorAll('[data-strumento]').forEach(x => x.classList.toggle('attivo', x === b && strumentoPdf !== null))
    preparaDisegno()
    if (strumentoPdf) avvisa(nome === 'evidenzia' ? 'Trascina il dito sulla zona da evidenziare' : 'Tocca il punto in cui scrivere')
  })
  const e = strumento('evidenzia', '🖍 Evidenzia')
  const t = strumento('testo', 'T Scrivi')
  e.dataset.strumento = t.dataset.strumento = '1'
  barraStrumenti(
    e, t,
    bottone('↻ Ruota', () => applica(() => op.ruota(file.dati, corrente))),
    bottone('↑ Sposta prima', async () => {
      if (corrente > 0 && await applica(() => op.sposta(file.dati, corrente, -1))) vaiA(corrente - 1, false)
    }),
    bottone('↓ Sposta dopo', async () => {
      if (corrente < vista.pagine.length - 1 && await applica(() => op.sposta(file.dati, corrente, 1))) vaiA(corrente + 1, false)
    }),
    bottone('🗑 Togli pagina', async () => {
      if (vista.pagine.length === 1) return avvisa('È l’unica pagina')
      if (confirm(`Tolgo la pagina ${corrente + 1}?`)) await applica(() => op.elimina(file.dati, corrente))
    }),
    bottone('＋ Unisci PDF', async () => {
      const altro = await ponte.apri()
      if (altro) await applica(() => op.unisci(file.dati, altro.dati))
    }),
    bottone('↶ Annulla', () => esclusiva(async () => {
      if (!annulla.length) return
      file.dati = annulla.pop()
      // Lo storico è limitato: conta il confronto con il file di partenza.
      sporco = file.dati !== file.originale
      await disegna()
    })),
    ...pulsantiSalva(() => file.dati)
  )
}

/** Mette sopra ogni pagina PDF lo strato che raccoglie il tocco di evidenziatore e testo. */
function preparaDisegno() {
  vista.pagine.forEach((pagina, i) => {
    pagina.querySelector('.disegno')?.remove()
    if (!strumentoPdf) return
    const strato = crea('div', 'disegno')
    const punto = ev => {
      const r = strato.getBoundingClientRect()
      return [ev.clientX - r.left, ev.clientY - r.top]
    }
    const inPdf = p => vista.stato[i].viewport?.convertToPdfPoint(...p)
    let inizio, segno
    strato.onpointerdown = ev => {
      inizio = punto(ev)
      strato.setPointerCapture(ev.pointerId)
      if (strumentoPdf === 'evidenzia') strato.append(segno = crea('div', 'riquadro-segno'))
    }
    strato.onpointermove = ev => {
      if (!segno || !inizio) return
      const [x, y] = punto(ev)
      Object.assign(segno.style, { left: `${Math.min(x, inizio[0])}px`, top: `${Math.min(y, inizio[1])}px`, width: `${Math.abs(x - inizio[0])}px`, height: `${Math.abs(y - inizio[1])}px` })
    }
    strato.onpointercancel = () => {
      segno?.remove()
      inizio = segno = null
    }
    strato.onpointerup = ev => {
      if (!inizio || !vista.stato[i].viewport) return
      const fine = punto(ev)
      const da = inizio
      segno?.remove()
      inizio = segno = null
      if (strumentoPdf === 'testo') {
        const testo = prompt('Testo da scrivere sulla pagina')
        if (testo) modifica.applica(() => vista.modifiche.scriviTesto(file.dati, i, inPdf(fine), testo)).catch(errore)
      } else if (Math.abs(fine[0] - da[0]) > 6 && Math.abs(fine[1] - da[1]) > 4) {
        const a = inPdf(da)
        const b = inPdf(fine)
        modifica.applica(() => vista.modifiche.evidenzia(file.dati, i, a, b)).catch(errore)
      }
    }
    pagina.append(strato)
  })
}

// ---------- Comandi ----------

$('btn-apri').onclick = () => ponte.apri().then(mostra).catch(errore)
document.querySelectorAll('.tessera').forEach(t => (t.onclick = () => ponte.apri(gruppi[t.dataset.tipo]).then(mostra).catch(errore)))
$('btn-sfoglia').hidden = !ponte.nativo
$('btn-sfoglia').onclick = () => mostraCartella('').catch(errore)
$('btn-chiudi').onclick = () => chiudi()
$('btn-opzioni').onclick = mostraOpzioni
$('btn-cartella').onclick = () => mostraCartella(file.uri).catch(errore)
$('btn-intera').onclick = () => intera(true)
$('btn-esci-intera').onclick = () => (modo ? esciModo().catch(errore) : intera(false))
$('btn-modo').onclick = mostraModi
$('btn-segno').onclick = mostraSegni
$('btn-segno-intera').onclick = alternaSegno
$('zoom-barra').oninput = () => ($('zoom-valore').textContent = `${$('zoom-barra').value}%`)
$('zoom-barra').onchange = () => ingrandisci($('zoom-barra').value / 100).catch(errore).finally(aggiornaBarra)
$('zoom-meno').onclick = () => ingrandisci(scala - 0.1).catch(errore)
$('zoom-piu').onclick = () => ingrandisci(scala + 0.1).catch(errore)
$('btn-indietro-pagina').onclick = () => vaiA(corrente - 1)
$('btn-avanti-pagina').onclick = () => vaiA(corrente + 1)
$('btn-ascolta').onclick = () => ascolta().catch(errore)
$('btn-modifica').onclick = () => avviaModifica().catch(errore)

// Nello scorrimento a pagina singola si sfoglia anche toccando i bordi.
pagine.addEventListener('click', ev => {
  if (modo || scelte.scorrimento !== 'singola' || modifica || !vista || ev.target.closest('td, a')) return
  const x = ev.clientX / innerWidth
  if (x < 0.2) vaiA(corrente - 1)
  else if (x > 0.8) vaiA(corrente + 1)
})

/** Chiamata dal tasto "indietro" di Android: true se c'era qualcosa da chiudere. */
window.fcIndietro = () => {
  if ($('riquadro').open) $('riquadro').close()
  else if (modo) esciModo().catch(errore)
  else if (document.body.classList.contains('intera')) intera(false)
  else if (modifica) fineModifica().catch(errore)
  else if (file) chiudi()
  else return false
  return true
}

const daFuori = () => ponte.inAttesa().then(mostra).catch(errore)
ponte.quandoArrivaDaFuori(daFuori)
applicaScelte()
mostraRecenti()
daFuori()

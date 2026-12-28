// Unico punto di contatto con Android. Nel navigatore (prove e sviluppo) offre sostituti semplici.
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core'

export const nativo = Capacitor.isNativePlatform()
const FC = nativo ? registerPlugin('FileCraft') : null

async function leggiCopia(r) {
  if (!r || r.annullato) return null
  const risposta = await fetch(Capacitor.convertFileSrc(r.percorso))
  if (!risposta.ok) throw new Error('Non riesco a leggere il file')
  return { uri: r.uri, nome: r.nome, tipo: r.tipo, dati: new Uint8Array(await risposta.arrayBuffer()) }
}

function scegliNelNavigatore(tipi) {
  return new Promise(risolvi => {
    const i = document.createElement('input')
    i.type = 'file'
    if (tipi) i.accept = tipi.join(',')
    i.onchange = async () => {
      const f = i.files[0]
      risolvi(f ? { uri: '', nome: f.name, tipo: f.type, dati: new Uint8Array(await f.arrayBuffer()) } : null)
    }
    i.oncancel = () => risolvi(null)
    i.click()
  })
}

export const apri = async tipi => (nativo ? leggiCopia(await FC.apri(tipi ? { tipi } : {})) : scegliNelNavigatore(tipi))

/** Orologio e icone del telefono chiari sui fondi scuri, e viceversa. */
export function barreDiSistema(fondoScuro) {
  if (nativo) SystemBars.setStyle({ style: fondoScuro ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(e => console.warn(e))
}
export const riapri = async uri => leggiCopia(await FC.riapri({ uri }))
export const inAttesa = async () => (nativo ? leggiCopia(await FC.inAttesa()) : null)
export const quandoArrivaDaFuori = fn => FC?.addListener('apriDaFuori', fn)

function base64(byte) {
  let s = ''
  for (let i = 0; i < byte.length; i += 0x8000) s += String.fromCharCode(...byte.subarray(i, i + 0x8000))
  return btoa(s)
}

async function prepara(dati) {
  const id = crypto.randomUUID()
  const passo = 3 * 256 * 1024 // multiplo di 3: ogni pezzo si decodifica da solo
  for (let i = 0; i === 0 || i < dati.length; i += passo) {
    await FC.pezzo({ id, dati: base64(dati.subarray(i, i + passo)), continua: i > 0 })
  }
  return id
}

export async function salva(uri, dati) {
  await FC.salva({ uri, id: await prepara(dati) })
}

/** Restituisce null se annullato, altrimenti l'indirizzo della copia. */
export async function salvaCome(nome, mime, dati) {
  if (nativo) {
    const r = await FC.salvaCome({ nome, mime, id: await prepara(dati) })
    return r.annullato ? null : r.uri
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([dati], { type: mime }))
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return ''
}

export const apriCartella = uri => FC.apriCartella({ uri })
export const elencoCartella = (uri, albero) => FC.elencoCartella({ uri, albero })
export const scegliCartella = uri => FC.scegliCartella({ uri })

const vociNavigatore = () => window.speechSynthesis?.getVoices() ?? []

/** Voci installate: { id, lingua, rete }. */
export async function voci() {
  if (nativo) return (await FC.voci()).voci
  return vociNavigatore().map(v => ({ id: v.voiceURI, lingua: v.lang, rete: !v.localService }))
}
export const impostazioniVoce = () => FC.impostazioniVoce()

export function parla(testo, velocita, voce) {
  if (nativo) return FC.parla({ testo, velocita, voce })
  return new Promise((risolvi, rifiuta) => {
    if (!window.speechSynthesis) return rifiuta(new Error('Voce non disponibile'))
    const u = new SpeechSynthesisUtterance(testo)
    u.lang = 'it-IT'
    const scelta = vociNavigatore().find(v => v.voiceURI === voce)
    if (scelta) Object.assign(u, { voice: scelta, lang: scelta.lang })
    u.rate = velocita
    u.onend = () => risolvi({ interrotto: false })
    u.onerror = () => risolvi({ interrotto: true })
    speechSynthesis.speak(u)
  })
}
export const zitto = () => (nativo ? FC.zitto() : window.speechSynthesis?.cancel())
export const paginaIntera = attiva => FC?.paginaIntera({ attiva })

/** Accende la regolazione automatica della luminosità; chiama "cambia" con la luce misurata (lux). */
let ascoltoLuce = null
let codaLuce = Promise.resolve()
export function luce(attiva, cambia) {
  if (!nativo) return Promise.resolve()
  // In coda: uno spegnimento non può superare un'accensione ancora a metà.
  codaLuce = codaLuce.then(async () => {
    await ascoltoLuce?.remove()
    ascoltoLuce = attiva ? await FC.addListener('luce', e => cambia(e.lux)) : null
    await FC.luce({ attiva })
  }).catch(e => console.warn(e))
  return codaLuce
}

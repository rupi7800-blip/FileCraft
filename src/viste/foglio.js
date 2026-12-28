import { read, utils } from 'xlsx'
import { crea, segmentiDaElemento, decodifica } from '../comune.js'
import { estensione } from '../formati.js'

const MASSIMO_RIGHE = 2000
const MASSIMO_COLONNE = 100

export function vistaFoglio(dati, { nome, scala, scegliCella, avvisa }) {
  const testuale = ['csv', 'tsv'].includes(estensione(nome))
  const libro = testuale
    ? read(decodifica(dati), { type: 'string', raw: true })
    : read(dati, { type: 'array', sheetRows: MASSIMO_RIGHE + 1 })
  const modifiche = new Map()
  const pagine = []
  let troncato = false

  for (const nomeFoglio of libro.SheetNames) {
    const foglio = libro.Sheets[nomeFoglio]
    const area = utils.decode_range(foglio['!ref'] ?? 'A1')
    // Qualche riga e colonna libera in più, per poter aggiungere dati.
    const righe = Math.min(area.e.r + 4, MASSIMO_RIGHE)
    const colonne = Math.min(area.e.c + 2, MASSIMO_COLONNE)
    troncato ||= area.e.r + 1 > MASSIMO_RIGHE || area.e.c + 1 > MASSIMO_COLONNE || Boolean(foglio['!fullref'] && foglio['!fullref'] !== foglio['!ref'])

    const unite = new Map()
    const coperte = new Set()
    for (const u of foglio['!merges'] ?? []) {
      unite.set(utils.encode_cell(u.s), u)
      for (let r = u.s.r; r <= Math.min(u.e.r, righe); r++) {
        for (let c = u.s.c; c <= Math.min(u.e.c, colonne); c++) if (r !== u.s.r || c !== u.s.c) coperte.add(utils.encode_cell({ r, c }))
      }
    }

    const tabella = crea('table', 'tabella')
    const testata = tabella.insertRow()
    testata.append(crea('th'))
    for (let c = 0; c < colonne; c++) testata.append(crea('th', '', utils.encode_col(c)))
    for (let r = 0; r < righe; r++) {
      const riga = tabella.insertRow()
      riga.append(crea('th', '', String(r + 1)))
      for (let c = 0; c < colonne; c++) {
        const rif = utils.encode_cell({ r, c })
        if (coperte.has(rif)) continue
        const cella = foglio[rif]
        const td = riga.insertCell()
        td.textContent = cella ? String(cella.w ?? cella.v ?? (cella.f ? `=${cella.f}` : '')) : ''
        td.dataset.rif = rif
        const u = unite.get(rif)
        if (u) {
          td.colSpan = u.e.c - u.s.c + 1
          td.rowSpan = u.e.r - u.s.r + 1
        }
      }
    }
    tabella.addEventListener('click', ev => {
      const td = ev.target.closest('td')
      if (!td) return
      const cella = foglio[td.dataset.rif]
      const attuale = modifiche.get(nomeFoglio)?.get(td.dataset.rif) ?? (cella?.f ? `=${cella.f}` : (typeof cella?.v === 'number' ? String(cella.v).replace('.', ',') : String(cella?.v ?? '')))
      scegliCella({ foglio: nomeFoglio, rif: td.dataset.rif, td, attuale })
    })

    const pagina = crea('section', 'pagina foglio-calcolo')
    pagina.style.zoom = scala
    pagina.append(crea('h3', '', nomeFoglio), tabella)
    pagine.push(pagina)
  }
  if (troncato) avvisa(`Foglio molto grande: mostro le prime ${MASSIMO_RIGHE} righe e ${MASSIMO_COLONNE} colonne`)

  return { pagine, segmenti: async i => segmentiDaElemento(pagine[i]), modifiche, chiudi() {} }
}

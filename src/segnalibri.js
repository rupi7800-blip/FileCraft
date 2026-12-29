// Punto di lettura e segnalibri di ogni file, tenuti nel telefono.
// Una posizione è { p: numero della pagina (da 0), d: quanta parte della pagina è già passata }.
const CHIAVE = 'segnalibri'
const MASSIMO = 200

function tutti() {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE)) ?? {}
  } catch {
    return {}
  }
}

/** Nome e dimensione riconoscono lo stesso file anche se arriva da un'altra app. */
export const chiaveDi = file => `${file.nome}|${file.dati.length}`

export function leggi(chiave) {
  const s = tutti()[chiave]
  return { ultima: s?.ultima ?? null, segni: s?.segni ?? [] }
}

export function scrivi(chiave, cambi) {
  const elenco = tutti()
  elenco[chiave] = { ...leggi(chiave), ...cambi, quando: Date.now() }
  // Si tengono solo i file usati più di recente.
  const tenuti = Object.entries(elenco).sort((a, b) => b[1].quando - a[1].quando).slice(0, MASSIMO)
  localStorage.setItem(CHIAVE, JSON.stringify(Object.fromEntries(tenuti)))
}

/** Dopo un salvataggio il file cambia dimensione (o nome): i segni lo seguono. */
export function trasloca(vecchia, nuova) {
  const elenco = tutti()
  if (vecchia === nuova || !elenco[vecchia]) return
  elenco[nuova] = elenco[vecchia]
  delete elenco[vecchia]
  localStorage.setItem(CHIAVE, JSON.stringify(elenco))
}

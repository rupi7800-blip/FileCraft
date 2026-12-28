// Modalità libro: tono della carta secondo la luce e pagina che si gira.

/** Con il sensore conta la luce intorno, altrimenti l'ora. La soglia doppia evita sfarfallii. */
export function tonoDi(lux, ora, attuale) {
  if (lux === null) return ora >= 21 || ora < 7 ? 'notte' : ora >= 18 ? 'sera' : 'giorno'
  if (lux < (attuale === 'notte' ? 30 : 15)) return 'notte'
  if (lux < (attuale === 'giorno' ? 150 : 250)) return 'sera'
  return 'giorno'
}

function copia(foglio) {
  const c = foglio.cloneNode(true)
  const tele = foglio.querySelectorAll('canvas')
  c.querySelectorAll('canvas').forEach((t, i) => t.getContext('2d').drawImage(tele[i], 0, 0))
  c.classList.add('corrente', 'volante')
  return c
}

/**
 * Gira la pagina. "cambia" porta il contenitore alla nuova posizione; verso +1 avanti, -1 indietro.
 * Sopra il contenitore passano delle copie, tolte a fine movimento.
 */
export async function volta(contenitore, foglioAttuale, cambia, verso) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void cambia()
  const alto = foglioAttuale().scrollTop
  const vecchia = copia(foglioAttuale())
  cambia()
  const nuovoAlto = foglioAttuale().scrollTop
  const sopra = contenitore.parentElement
  const strati = verso > 0 ? [vecchia] : [vecchia, copia(foglioAttuale())]
  const scorrimenti = verso > 0 ? [alto] : [alto, nuovoAlto]
  strati.forEach((s, i) => {
    s.classList.add('strato')
    sopra.append(s)
    s.scrollTop = scorrimenti[i]
  })
  const piegata = { transform: 'perspective(1600px) rotateY(-100deg)', filter: 'brightness(.7)' }
  const piana = { transform: 'perspective(1600px) rotateY(0deg)', filter: 'brightness(1)' }
  const animazione = strati.at(-1).animate(verso > 0 ? [piana, piegata] : [piegata, piana], { duration: 420, easing: 'ease-in-out', fill: 'forwards' })
  await animazione.finished.catch(() => {})
  strati.forEach(s => s.remove())
}

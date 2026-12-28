export function crea(tag, classe, testo) {
  const e = document.createElement(tag)
  if (classe) e.className = classe
  if (testo !== undefined) e.textContent = testo
  return e
}

/** Spezza un testo lungo in frasi, comode per la voce. */
export function frasi(testo) {
  const t = testo.replace(/\s+/g, ' ').trim()
  if (!t) return []
  return (t.match(/[^.!?…;]+[.!?…;]*\s*/g) ?? [t]).flatMap(f => f.match(/.{1,900}(\s|$)|.{1,900}/g) ?? []).map(f => f.trim()).filter(Boolean)
}

/** Segmenti da leggere presi dalla pagina mostrata a schermo. */
export function segmentiDaElemento(pagina) {
  const blocchi = 'p, h1, h2, h3, h4, h5, h6, li, tr, pre, blockquote'
  const trovati = Array.from(pagina.querySelectorAll(blocchi)).filter(b => !b.parentElement.closest(blocchi))
  return (trovati.length ? trovati : [pagina]).flatMap(el => {
    const testo = el.tagName === 'TR' ? Array.from(el.querySelectorAll('td'), c => c.textContent).filter(Boolean).join(', ') : el.textContent
    return frasi(testo).map(f => ({ testo: f, elemento: el }))
  })
}

export function eUtf8(dati) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(dati)
    return true
  } catch {
    return false
  }
}

export function decodifica(dati) {
  if (dati[0] === 0xff && dati[1] === 0xfe) return new TextDecoder('utf-16le').decode(dati)
  if (dati[0] === 0xfe && dati[1] === 0xff) return new TextDecoder('utf-16be').decode(dati)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(dati)
  } catch {
    return new TextDecoder('windows-1252').decode(dati)
  }
}

export function leggiXml(testo) {
  const doc = new DOMParser().parseFromString(testo, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Il file contiene dati rovinati')
  return doc
}

export function scriviXml(doc) {
  const s = new XMLSerializer().serializeToString(doc)
  return s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s
}

export const elementi = (nodo, nome) => Array.from(nodo.getElementsByTagNameNS('*', nome))
export const figlio = (nodo, nome) => Array.from(nodo?.children ?? []).find(f => f.localName === nome)

/** Percorso interno allo zip a partire da un riferimento relativo ("../media/a.png"). */
export function risolvi(base, riferimento) {
  if (riferimento.startsWith('/')) return riferimento.slice(1)
  const parti = base.split('/').slice(0, -1)
  for (const p of riferimento.split('/')) {
    if (p === '..') parti.pop()
    else if (p !== '.') parti.push(p)
  }
  return parti.join('/')
}

/** Collegamenti di una parte di un file Office: Id -> percorso. */
export async function collegamenti(zip, parte) {
  const taglio = parte.lastIndexOf('/')
  const file = zip.file(`${parte.slice(0, taglio + 1)}_rels/${parte.slice(taglio + 1)}.rels`)
  const mappa = new Map()
  if (!file) return mappa
  for (const r of elementi(leggiXml(await file.async('string')), 'Relationship')) {
    if (r.getAttribute('TargetMode') === 'External') continue
    mappa.set(r.getAttribute('Id'), { percorso: risolvi(parte, r.getAttribute('Target')), tipo: r.getAttribute('Type') })
  }
  return mappa
}

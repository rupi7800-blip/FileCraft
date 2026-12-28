const tipi = {
  pdf: 'pdf', docx: 'word', xlsx: 'foglio', xlsm: 'foglio', xls: 'foglio', ods: 'foglio', pptx: 'slide',
  txt: 'testo', md: 'testo', csv: 'testo', tsv: 'testo', json: 'testo', xml: 'testo', log: 'testo', ini: 'testo', srt: 'testo',
  html: 'pagina', htm: 'pagina', epub: 'epub', odt: 'odf', odp: 'odf',
  png: 'immagine', jpg: 'immagine', jpeg: 'immagine', gif: 'immagine', webp: 'immagine', bmp: 'immagine', svg: 'immagine'
}
const mimi = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', md: 'text/markdown', txt: 'text/plain'
}

export const estensione = nome => (/\.([^.]+)$/.exec(nome)?.[1] ?? '').toLowerCase()
export const mimeDi = nome => mimi[estensione(nome)] ?? 'application/octet-stream'

export function tipoDi(nome, mime = '') {
  const e = estensione(nome)
  if (tipi[e]) return tipi[e]
  if (e === 'doc' || e === 'ppt') return 'vecchio'
  if (mime === 'application/pdf') return 'pdf'
  if (mime.startsWith('text/')) return 'testo'
  if (mime.startsWith('image/')) return 'immagine'
  return null
}

/** Tipi proposti dai tasselli della schermata iniziale. */
export const gruppi = {
  pdf: [mimi.pdf],
  word: [mimi.docx, 'application/msword', 'application/vnd.oasis.opendocument.text'],
  excel: [mimi.xlsx, mimi.xlsm, 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values', 'application/vnd.oasis.opendocument.spreadsheet'],
  slide: [mimi.pptx, 'application/vnd.ms-powerpoint', 'application/vnd.oasis.opendocument.presentation'],
  testo: ['text/*', 'application/json', 'application/xml', 'application/x-subrip'],
  epub: ['application/epub+zip']
}

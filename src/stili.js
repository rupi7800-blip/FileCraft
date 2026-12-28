// I cinque stili grafici più quello classico (con i suoi colori).
// "scuro" dice se dietro l'orologio del telefono c'è un fondo scuro (in apertura e in lettura).
export const STILI = {
  lago: { nome: 'Lago', prova: ['#1f7a8c', '#8fcfc0'], scuro: [true, false] },
  carta: { nome: 'Carta e inchiostro', prova: ['#f6f1e7', '#b4532a'], scuro: [false, false] },
  bosco: { nome: 'Bosco di notte', prova: ['#0f1a17', '#e0a84e'], scuro: [true, true] },
  bottega: { nome: 'Bottega', prova: ['#8a5a34', '#5c6f4a'], scuro: [true, false] },
  essenziale: { nome: 'Essenziale', prova: ['#ffffff', '#14161a'], scuro: [false, false] },
  classico: { nome: 'Classico', prova: ['#eef2ec', '#5f8575'], scuro: [false, false] }
}

export const saluto = ora => (ora < 5 || ora >= 18 ? 'Buonasera' : ora < 13 ? 'Buongiorno' : 'Buon pomeriggio')

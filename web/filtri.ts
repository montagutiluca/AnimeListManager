import { LINGUE, STATI, normalizza, nomeLingua, type Lingua, type Stato } from './api.ts'

/*
 * Ricerca, filtri e pagina degli ospiti. Stanno tutti nell'indirizzo (#/catalogo/12?q=volpi&genere=Azione):
 * ricaricando, tornando indietro o mandando il link si ritrova la stessa schermata.
 */

export const TIPI_CATALOGO = [['anime', 'Anime'], ['film', 'Film'], ['telefilm', 'Telefilm'], ['cartone', 'Cartoni'], ['spettacolo', 'Spettacoli'], ['documentario', 'Documentari']] as const
type Tipo = (typeof TIPI_CATALOGO)[number][0]

/** `ordine` vuoto: come arrivano dal server, cioè gli ultimi arrivi nel catalogo e gli ultimi toccati nella lista. */
export interface Filtri { q: string; tipo: Tipo | ''; genere: string; lingua: Lingua | ''; ordine: '' | 'titolo' | 'voto' | 'anno'; soloWeb: boolean }
export const LIBERI: Filtri = { q: '', tipo: '', genere: '', lingua: '', ordine: '', soloWeb: false }
export const ORDINI = {
  catalogo: [['', 'Ultimi arrivi'], ['titolo', 'Titolo'], ['anno', 'Anno']],
  lista: [['', 'Ultimi toccati'], ['titolo', 'Titolo'], ['voto', 'Voto'], ['anno', 'Anno']],
} as const

export type Pagina = 'home' | 'catalogo' | 'lista' | 'insieme' | 'profilo'
export interface Dove { pagina: Pagina; titolo: number | null; filtri: Filtri; stato: Stato | null }

const TESTO = 100
const PAGINE: Pagina[] = ['home', 'catalogo', 'lista', 'insieme', 'profilo']

export function leggiDove(hash: string): Dove {
  const [strada, ...resto] = hash.replace(/^#\/?/, '').split('?')
  const [p, id] = strada.split('/')
  const pagina = PAGINE.find((x) => x === p) ?? 'home'
  const d: Dove = { pagina, titolo: Number(id) || null, filtri: LIBERI, stato: null }
  if (pagina !== 'catalogo' && pagina !== 'lista') return d
  const c = new URLSearchParams(resto.join('?'))
  const uno = <T extends string>(k: string, ammessi: readonly T[]) => ammessi.find((x) => x === c.get(k))
  return {
    ...d,
    filtri: {
      q: (c.get('q') ?? '').slice(0, TESTO),
      tipo: uno('tipo', TIPI_CATALOGO.map(([x]) => x)) ?? '',
      genere: (c.get('genere') ?? '').slice(0, TESTO),
      lingua: uno('lingua', LINGUE.map((l) => l.id)) ?? '',
      ordine: uno('ordine', ORDINI[pagina].map(([x]) => x)) ?? '',
      soloWeb: pagina === 'catalogo' && c.get('soloWeb') === '1',
    },
    stato: pagina === 'lista' ? uno('stato', STATI.map((s) => s.id)) ?? null : null,
  }
}

export function scriviDove({ pagina, titolo, filtri, stato }: Dove): string {
  const c = new URLSearchParams()
  if (stato) c.set('stato', stato)
  for (const [k, v] of Object.entries(filtri)) if (v) c.set(k, v === true ? '1' : v)
  const scelte = c.toString()
  return `#/${pagina}${titolo === null ? '' : `/${titolo}`}${scelte && `?${scelte}`}`
}

export interface Cercabile { titolo: string; romaji: string | null; inglese: string | null; tipo: string; generi: string[]; lingue?: Lingua[]; web: boolean; anno: number | null }

export function passa(t: Cercabile, { q, tipo, genere, lingua, soloWeb }: Filtri): boolean {
  const testo = normalizza(q.trim())
  return (!tipo || t.tipo === tipo) && (!genere || t.generi.includes(genere)) && (!lingua || Boolean(t.lingue?.includes(lingua))) && (!soloWeb || t.web) &&
    (!testo || [t.titolo, t.romaji, t.inglese].some((n) => n !== null && normalizza(n).includes(testo)))
}

export function ordina<T extends Cercabile>(l: T[], ordine: Filtri['ordine'], voto: (t: T) => number | null = () => null): T[] {
  if (ordine === 'titolo') return [...l].sort((a, b) => a.titolo.localeCompare(b.titolo, 'it', { numeric: true }))
  if (ordine === 'anno') return [...l].sort((a, b) => (b.anno ?? 0) - (a.anno ?? 0))
  if (ordine === 'voto') return [...l].sort((a, b) => (voto(b) ?? 0) - (voto(a) ?? 0))
  return l
}

/** I filtri da mostrare come etichette, ognuna da togliere con un clic. */
export function attivi({ tipo, genere, lingua, soloWeb }: Filtri): [keyof Filtri, string][] {
  const l: [keyof Filtri, string][] = []
  if (tipo) l.push(['tipo', TIPI_CATALOGO.find(([x]) => x === tipo)![1]])
  if (genere) l.push(['genere', genere])
  if (lingua) l.push(['lingua', nomeLingua(lingua)])
  if (soloWeb) l.push(['soloWeb', 'Nel browser'])
  return l
}

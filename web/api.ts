export type Stato = 'in_corso' | 'completato' | 'in_pausa' | 'droppato' | 'da_guardare'

export const STATI: { id: Stato; nome: string }[] = [
  { id: 'in_corso', nome: 'In corso' },
  { id: 'completato', nome: 'Completati' },
  { id: 'in_pausa', nome: 'In pausa' },
  { id: 'droppato', nome: 'Droppati' },
  { id: 'da_guardare', nome: 'Da guardare' },
]
export const nomeStato = (s: Stato) => STATI.find((x) => x.id === s)!.nome

export interface Anime {
  id: number
  anilistId: number
  malId: number | null
  titolo: string
  /** Titolo di AnimeWorld: si usa per cercare sui siti. */
  originale: string
  romaji: string | null
  inglese: string | null
  formato: string | null
  stato_uscita: string | null
  episodi: number | null
  usciti: number | null
  anno: number | null
  copertina: string | null
  generi: string[]
  prossimo_ep: number | null
  prossimo_il: number | null
}

export type Luogo = 'locale' | 'archivio'
export const nomeLuogo: Record<Luogo, string> = { locale: 'Locale', archivio: 'NAS' }

export interface Visione {
  id: number
  anime_id: number
  stato: Stato
  episodio: number
  voto: number | null
  note: string
  lingua: 'ita' | 'sub' | null
  rewatch: number
  rewatch_precedenti: number
  iniziata_il: number | null
  finita_il: number | null
  vista_il: number | null
  /** Anno di visione indicato a mano. */
  visto_anno: number | null
  amici: number[]
  anime: Anime
  luoghi: Luogo[]
  /** File del prossimo episodio da vedere, se c'è. */
  /** `nas`: lo stesso episodio sul NAS, che si vede anche dal telefono e da fuori casa. */
  prossimo: { id: number; luogo: Luogo; nas: number | null } | null
  link: { sito: string; nome: string; url: string }[]
  /** Punto in cui si è interrotto il prossimo episodio, in secondi. */
  ripresa: { secondi: number; durata: number } | null
  /** Ultimo episodio uscito da meno di 7 giorni e non ancora visto. */
  nuovo: { episodio: number; dub: boolean; uscito_il: number; siti: { nome: string; url: string }[] } | null
}

/** Episodio segnato visto da solo, alla fine del video in VLC. */
export interface Automatico { il: number; visione: number; episodio: number; prima: Pick<Visione, 'stato' | 'episodio' | 'iniziata_il' | 'finita_il' | 'vista_il'> }
/** Passaggio di un episodio dal PC al NAS. */
export interface Spostamento {
  id: number; episodio: number; fase: 'attesa' | 'cestino' | 'fatto' | 'riporta' | 'elimina'; fermo: boolean; inCorso: boolean; dal: number
  errore: string | null; nome: string | null; dove: string | null; annullabile: boolean
}
/** Ultimo episodio spostato da solo. */
export interface Spostato { id: number; il: number; animeId: number; episodio: number; titolo: string }
export interface Amico { id: number; nome: string }
export interface Relazione { tipo: string; anilistId: number; titolo: string | null; romaji?: string | null; formato: string | null; anno: number | null }
export interface VoceSerie {
  anilistId: number; animeId: number | null; titolo: string; romaji: string | null; formato: string | null
  stato_uscita: string | null; episodi: number | null; anno: number | null; copertina: string | null
}
export interface Episodio { numero: number; titolo: string | null; trama: string | null; inglese: number; data: string | null }
export interface DatiScheda {
  sinossi: string | null
  sinossiInglese: boolean
  episodi: Episodio[]
  tmdb: { url: string; primo: number | null; manuale: boolean } | null
  chiaveTmdb: boolean
  incollati: { quanti: number; cerca: string }
  serie: VoceSerie[]
  relazioni: Relazione[]
  file: { id: number; luogo: Luogo; episodio: number; nome: string }[]
  /** File collegati uno per uno, fuori dal loro gruppo. */
  singoli: { id: number; nome: string; episodio: number }[]
  luoghi: {
    luogo: Luogo; episodi: string; primo: number; mancano: number[]; assenti: string
    /** Vuoto se i file stanno tutti in una cartella. `dentro`: cartelle intermedie, se ce ne sono. */
    cartelle: { nome: string; dentro: string; episodi: string; primo: number }[]
  }[]
  archivia: { auto: boolean; righe: Spostamento[] }
  siti: { id: string; nome: string; cerca: string }[]
}
export interface FileTrovato {
  id: number; luogo: Luogo; nome: string; dove: string
  collegato: { animeId: number; titolo: string; episodio: number; singolo: boolean } | null
}
export interface Trovato {
  id: number
  title: { romaji: string | null; english: string | null }
  format: string | null
  episodes: number | null
  seasonYear: number | null
  coverImage: { large: string | null } | null
}

export async function chiama<T>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const xml = typeof corpo === 'string'
  let r: Response
  try {
    r = await fetch(`/api${url}`, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'Content-Type': xml ? 'text/xml' : 'application/json' },
      body: corpo === undefined ? undefined : xml ? corpo : JSON.stringify(corpo),
    })
  } catch {
    throw new Error("L'app non risponde. Controlla che sia ancora avviata.")
  }
  const dati = await r.json().catch(() => null)
  if (r.status === 401) dispatchEvent(new Event('accesso'))
  if (!r.ok) throw new Error(dati?.errore ?? `Errore ${r.status}`)
  return dati as T
}

const FORMATI: Record<string, string> = {
  TV: 'TV', TV_SHORT: 'TV breve', MOVIE: 'Film', SPECIAL: 'Speciale', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Musicale',
}
export const nomeFormato = (f: string | null) => (f ? FORMATI[f] ?? f : null)
export const infoBreve = (formato: string | null, anno: number | null, episodi: number | null) =>
  [nomeFormato(formato), anno, episodi && (episodi === 1 ? '1 episodio' : `${episodi} episodi`)].filter(Boolean).join(' · ')

const relativo = new Intl.RelativeTimeFormat('it', { numeric: 'auto' })
export function tempo(ms: number): string {
  const s = (ms - Date.now()) / 1000
  for (const [unita, secondi] of [['year', 31_536_000], ['month', 2_592_000], ['day', 86_400], ['hour', 3600], ['minute', 60]] as const) {
    if (Math.abs(s) >= secondi) return relativo.format(Math.round(s / secondi), unita)
  }
  return 'ora'
}
export const data = (ms: number) => new Date(ms).toLocaleDateString('it', { day: 'numeric', month: 'long', year: 'numeric' })
/** Minuti e secondi, come li mostra VLC. */
export const orologio = (s: number) => {
  const due = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${due(s % 3600 / 60)}:${due(s % 60)}` : `${Math.floor(s / 60)}:${due(s % 60)}`
}

export type Stato = 'in_corso' | 'completato' | 'in_pausa' | 'droppato' | 'da_guardare'

export const STATI: { id: Stato; nome: string }[] = [
  { id: 'in_corso', nome: 'In corso' },
  { id: 'completato', nome: 'Completati' },
  { id: 'in_pausa', nome: 'In pausa' },
  { id: 'droppato', nome: 'Droppati' },
  { id: 'da_guardare', nome: 'Da guardare' },
]
export const nomeStato = (s: Stato) => STATI.find((x) => x.id === s)!.nome

/** Che cosa non è un anime. 'anime' resta il valore di tutto il resto. */
export type Tipo = 'film' | 'telefilm' | 'cartone' | 'spettacolo' | 'documentario' | 'amatoriale'
export const TIPI: { id: Tipo; nome: string; uno: string }[] = [
  { id: 'film', nome: 'Film', uno: 'Film' },
  { id: 'telefilm', nome: 'Telefilm', uno: 'Telefilm' },
  { id: 'cartone', nome: 'Cartoni', uno: 'Cartone' },
  { id: 'spettacolo', nome: 'Spettacoli', uno: 'Spettacolo' },
  { id: 'documentario', nome: 'Documentari', uno: 'Documentario' },
  { id: 'amatoriale', nome: 'Amatoriali', uno: 'Amatoriale' },
]
export const nomeTipo = (t: string | undefined) => TIPI.find((x) => x.id === t)?.uno ?? null

export interface Anime {
  id: number
  /** Assente finché il server non viene riavviato: allora sono tutti anime. */
  tipo?: 'anime' | Tipo
  /** Solo per le serie che non sono anime: gli episodi si contano di seguito, `primo` è il numero con cui comincia la stagione. */
  stagioni?: { numero: number; episodi: number; primo: number }[] | null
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

/** Quanto basta per scrivere nome, episodi e descrizione breve di un titolo. */
export type Dati = Pick<Anime, 'titolo' | 'tipo' | 'formato' | 'episodi' | 'stagioni' | 'anno' | 'copertina'>

export type Luogo = 'locale' | 'archivio'
/** Un file da guardare. `nas`: la copia che si apre nel browser; `web`: falso se il browser non legge il formato. */
export interface DaGuardare { id: number; luogo: Luogo; nas: number | null; web?: boolean; speciale?: Speciale }
/** Speciale o riepilogo: non ha un numero, si guarda dopo l'episodio `dopo`. */
export interface Speciale { id: number; chiave: string; nome: string; dopo: number }
export const nomeLuogo: Record<Luogo, string> = { locale: 'Locale', archivio: 'NAS' }

/** `sigla`: sulle copertine e nella lista. Il giapponese sottotitolato è il caso normale e da solo non si scrive. */
export const LINGUE = [
  { id: 'sub', nome: 'Giapponese sottotitolato', sigla: 'JAP' }, { id: 'cin', nome: 'Cinese sottotitolato', sigla: 'CIN' },
  { id: 'altra', nome: 'Altra lingua sottotitolata', sigla: 'SUB' }, { id: 'ita', nome: 'Italiano', sigla: 'ITA' }, { id: 'eng', nome: 'Inglese', sigla: 'ENG' },
] as const
export type Lingua = (typeof LINGUE)[number]['id']
export const nomeLingua = (id: Lingua) => LINGUE.find((l) => l.id === id)!.nome
export const sigleLingue = (l: Lingua[]) => (l.length === 1 && l[0] === 'sub' ? '' : LINGUE.filter((x) => l.includes(x.id)).map((x) => x.sigla).join(' + '))

export interface Visione {
  id: number
  anime_id: number
  stato: Stato
  episodio: number
  voto: number | null
  note: string
  lingue: Lingua[]
  /** Lingue trovate nei file e non indicate, e lingue indicate che nei file mancano. */
  tracce?: { inPiu: Lingua[]; mancano: Lingua[] } | null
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
  /** Cartelle dei film e dei telefilm. */
  cartelle?: string[]
  /** Serie finita a cui mancano dei file. `luogo`: dove sta il grosso della serie. Assente finché il server non viene riavviato. */
  mancano?: { luogo: Luogo; quanti: number; episodi: string } | null
  /** Episodi sul NAS che nel browser non si aprono, sono muti o dipendono dal dispositivo. Assente finché il server non viene riavviato. */
  problemi?: { chiusi: number; muti: number; forse: number } | null
  /** File del prossimo episodio da vedere, se c'è. */
  prossimo: DaGuardare & { fino?: number } | null
  /** Punto in cui si è interrotto il prossimo episodio, in secondi. */
  ripresa: { secondi: number; durata: number } | null
  /** Speciali iniziati o visti, per `chiave`. Assente finché il server sul NAS non viene riavviato. */
  speciali?: Record<string, { visto: boolean; secondi: number; durata: number }>
  /** Quando il prossimo da vedere è uno speciale: l'episodio che viene dopo, e il suo punto. */
  saltato?: { prossimo: Visione['prossimo']; ripresa: Visione['ripresa'] }
  /** Ultimo episodio uscito da meno di 7 giorni e non ancora visto. */
  nuovo: { episodio: number; dub: boolean; uscito_il: number; siti: { nome: string; url: string }[] } | null
}

/** Episodio segnato visto da solo, alla fine del video in VLC. */
export interface Automatico { il: number; visione: number; episodio: number; speciale?: { id: number; nome: string }; prima: Pick<Visione, 'stato' | 'episodio' | 'iniziata_il' | 'finita_il' | 'vista_il'> }
/** Passaggio di un episodio dal PC al NAS. */
export interface Spostamento {
  id: number; episodio: number; fase: 'attesa' | 'cestino' | 'fatto' | 'riporta' | 'elimina'; fermo: boolean; inCorso: boolean; dal: number
  errore: string | null; nome: string | null; dove: string | null; annullabile: boolean
}
export interface SpostamentoSerie extends Spostamento { animeId: number; titolo: string }
/** Ultimo episodio spostato da solo. */
export interface Spostato { id: number; il: number; animeId: number; episodio: number; titolo: string }
export interface Amico { id: number; nome: string }
export interface Relazione { tipo: string; anilistId: number; titolo: string | null; romaji?: string | null; formato: string | null; anno: number | null }
export interface VoceSerie {
  anilistId: number; animeId: number | null; titolo: string; romaji: string | null; formato: string | null
  stato_uscita: string | null; episodi: number | null; anno: number | null; copertina: string | null
}
export interface Episodio { numero: number; titolo: string | null; trama: string | null; inglese: number; data: string | null }
/** Un riepilogo o uno speciale sta tra due episodi: 13,5 è "13R". */
export const dopo = (episodio: number) => episodio + 0.5
export const numeroEpisodio = (n: number) => (Number.isInteger(n) ? String(n) : `${Math.floor(n)}R`)
/** "65-66" per un file che contiene più episodi. */
export const tratto = (da: number, fino = da) => (fino > da ? `${numeroEpisodio(da)}-${fino}` : numeroEpisodio(da))
export const gliEpisodi = (da: number, fino = da) => `${fino > da ? 'gli episodi' : "l'episodio"} ${tratto(da, fino)}`
export interface DatiScheda {
  sinossi: string | null
  sinossiInglese: boolean
  episodi: Episodio[]
  tmdb: { url: string; primo: number | null; manuale: boolean } | null
  chiaveTmdb: boolean
  incollati: { quanti: number; cerca: string }
  serie: VoceSerie[]
  relazioni: Relazione[]
  /** Un file con più episodi compare una volta per ciascuno: `da` e `fino` sono il primo e l'ultimo. */
  file: { id: number; luogo: Luogo; episodio: number; da?: number; fino?: number; nome: string }[]
  /** Il file migliore per il browser, episodio per episodio. Assente finché il server sul NAS non viene riavviato. */
  sulNas?: { numero: number; fino: number; web: boolean; file: number }[]
  /** Riepiloghi e speciali senza numero proprio ("13R"): si vedono dopo l'episodio indicato. `stagione` 0: senza un posto, vanno in fondo. Assente finché il server sul NAS non viene riavviato. */
  riepiloghi?: { id: number; luogo: Luogo; nas?: number | null; web?: boolean; episodio: number; stagione?: number | null; chiave?: string; nome: string; titolo?: string | null }[]
  /** Altri file dello stesso episodio. */
  versioni?: { id: number; luogo: Luogo; episodio: number; nome: string; dove: string }[]
  /** Immagini di dischi, che l'app non apre. */
  dischi?: { stagione: number; nome: string }[]
  /** Che cosa convertire perché si veda nel browser, dal più grave. */
  problemi?: { esito: 'chiuso' | 'muto' | 'forse'; motivo: string; episodi: string; quanti: number; cartelle: string[] }[]
  /** Lingue trovate nei file. `senza`: episodi di cui si conosce la lingua, ma non è questa. */
  tracce?: { totale: number; noti: number; lingue: { id: Lingua; episodi: string; quanti: number; senza: string; quantiSenza: number }[] }
  /** Film e serie in una cartella aggiuntiva modificabile: si possono rinominare. */
  rinominaVideo?: boolean
  /** Tutti i file sono nelle cartelle aggiuntive: non si spostano. */
  soloLettura?: boolean
  /** File collegati uno per uno, fuori dal loro gruppo. */
  singoli: { id: number; nome: string; episodio: number }[]
  luoghi: {
    luogo: Luogo; episodi: string; primo: number; mancano: number[]; assenti: string
    /** Vuoto se i file stanno tutti in una cartella. `dentro`: cartelle intermedie, se ce ne sono. */
    cartelle: { nome: string; dentro: string; episodi: string; primo: number }[]
  }[]
  archivia: { auto: boolean; righe: Spostamento[] }
  siti: { id: string; nome: string; cerca: string }[]
  /** null a ospiti spenti. `motivo`: perché non lo vedono, anche se non è nascosto. */
  ospiti?: { visibile: boolean; motivo: 'nas' | 'tipo' | 'amatoriale' | null } | null
  /** A che punto sono gli amici con un accesso con cui lo guardi. null a ospiti spenti. */
  insieme?: { amico: number; nome: string; stato: Stato; episodio: number; voto: number | null }[] | null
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

export const altro = (a: Dati) => (a.tipo ?? 'anime') !== 'anime'
/** Film, spettacolo o video unico: non ha episodi da contare. */
export const unico = (a: Dati) => altro(a) && a.formato !== 'TV'
/** "2x05" per le serie con le stagioni, altrimenti il numero dell'episodio. */
export function sigla(a: Dati, n: number): string {
  const s = Number.isInteger(n) ? a.stagioni?.find((x) => n >= x.primo && n < x.primo + x.episodi) : undefined
  return s ? `${s.numero}x${String(n - s.primo + 1).padStart(2, '0')}` : numeroEpisodio(n)
}
/** Da mettere dopo un verbo: "Guarda l'episodio 2x05", "Guarda il film". */
export function nomeEpisodi(a: Dati, da: number, fino = da): string {
  if (unico(a)) return a.tipo === 'film' ? 'il film' : a.tipo === 'spettacolo' ? 'lo spettacolo' : a.tipo === 'documentario' ? 'il documentario' : 'il video'
  if (!a.stagioni) return gliEpisodi(da, fino)
  if (!Number.isInteger(da)) return 'lo speciale'
  return fino > da ? `gli episodi ${sigla(a, da)}-${sigla(a, fino)}` : `l'episodio ${sigla(a, da)}`
}
/** Il prossimo da vedere: uno speciale, se ne viene uno prima dell'episodio. */
export const numeroProssimo = (v: Pick<Visione, 'episodio' | 'prossimo'>) => (v.prossimo?.speciale ? dopo(v.prossimo.speciale.dopo) : v.episodio + 1)
export const nomeProssimo = (v: Pick<Visione, 'episodio' | 'prossimo' | 'anime'>) =>
  (v.prossimo?.speciale ? `lo speciale ${v.prossimo.speciale.nome}` : nomeEpisodi(v.anime, v.episodio + 1, v.prossimo?.fino))
export function infoAnime(a: Dati): string {
  if (!altro(a)) return infoBreve(a.formato, a.anno, a.episodi)
  const s = a.stagioni?.length ?? 0
  return [nomeTipo(a.tipo), a.anno, s > 0 && (s === 1 ? '1 stagione' : `${s} stagioni`), !unico(a) && a.episodi && (a.episodi === 1 ? '1 episodio' : `${a.episodi} episodi`)].filter(Boolean).join(' · ')
}

/** Per cercare senza badare a maiuscole e accenti. */
export const normalizza = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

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

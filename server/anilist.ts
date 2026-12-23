import type { DB } from './db.ts'

type DataAniList = { year: number | null; month: number | null; day: number | null }
export interface Media {
  id: number
  idMal: number | null
  title: { romaji: string | null; english: string | null }
  synonyms?: string[]
  format: string | null
  status: string | null
  startDate?: DataAniList | null
  endDate?: DataAniList | null
  episodes: number | null
  /** Minuti per episodio. */
  duration?: number | null
  seasonYear: number | null
  season: string | null
  coverImage: { large: string | null } | null
  description: string | null
  genres: string[] | null
  nextAiringEpisode: { episode: number; airingAt: number } | null
  relations: {
    edges: {
      relationType: string
      node: { id: number; type: string; format: string | null; seasonYear: number | null; title: { romaji: string | null; english?: string | null } }
    }[]
  } | null
}

export type CercaPerId = (campo: 'idMal_in' | 'id_in', ids: number[]) => Promise<Media[]>

const CAMPI = `id idMal title{romaji english} synonyms format status startDate{year month day} endDate{year month day} episodes duration seasonYear season coverImage{large}
description(asHtml:false) genres nextAiringEpisode{episode airingAt}
relations{edges{relationType(version:2) node{id type format seasonYear title{romaji english}}}}`

const attendi = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function interroga(query: string, variables: object): Promise<Media[]> {
  for (let tentativo = 0; ; tentativo++) {
    const r = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30_000),
    })
    if (r.status === 429 && tentativo < 3) {
      await attendi((Number(r.headers.get('retry-after')) || 60) * 1000)
      continue
    }
    const corpo = (await r.json().catch(() => null)) as {
      data?: { Page?: { media: Media[] } }
      errors?: { message: string }[]
    } | null
    if (!r.ok || !corpo?.data?.Page) {
      const dettaglio = corpo?.errors?.[0] ? `: ${corpo.errors[0].message}` : ''
      throw new Error(`AniList non ha risposto correttamente (${r.status}${dettaglio})`)
    }
    return corpo.data.Page.media
  }
}

export const cercaPerId: CercaPerId = async (campo, ids) => {
  const tutti: Media[] = []
  for (let i = 0; i < ids.length; i += 50) {
    if (i) await attendi(700)
    tutti.push(...(await interroga(
      `query($ids:[Int]){Page(perPage:50){media(${campo}:$ids,type:ANIME){${CAMPI}}}}`,
      { ids: ids.slice(i, i + 50) },
    )))
  }
  return tutti
}

export const cercaPerTitolo = (testo: string) =>
  interroga(
    `query($q:String){Page(perPage:12){media(search:$q,type:ANIME,isAdult:false,sort:SEARCH_MATCH){${CAMPI}}}}`,
    { q: testo },
  )

const ENTITA: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
}

export function testoSemplice(html: string | null): string | null {
  if (!html) return null
  return html
    .replace(/\s*<br\s*\/?>\s*/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (t, n) => ENTITA[n.toLowerCase()] ?? t)
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/** Data completa in formato ISO, oppure null se manca anche solo il giorno. */
export const dataIso = (d: DataAniList | null | undefined) =>
  d?.year && d.month && d.day ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : null

export interface RelazioneSalvata {
  tipo: string; anilistId: number; titolo: string | null; romaji: string | null; formato: string | null; anno: number | null
}
export const relazioniDi = (m: Media): RelazioneSalvata[] => (m.relations?.edges ?? [])
  .filter((e) => e.node.type === 'ANIME')
  .map((e) => ({
    tipo: e.relationType, anilistId: e.node.id, titolo: e.node.title.english ?? e.node.title.romaji, romaji: e.node.title.romaji,
    formato: e.node.format, anno: e.node.seasonYear,
  }))

/** Inserisce o aggiorna la scheda. Il titolo scelto all'inserimento non viene mai sovrascritto. */
export function salvaMedia(db: DB, m: Media, titolo?: string): number {
  const riga = db.prepare(`
    INSERT INTO anime (anilist_id, mal_id, titolo, titolo_romaji, titolo_inglese, formato, stato_uscita, episodi, anno, stagione,
      copertina, sinossi, generi, relazioni, prossimo_ep, prossimo_il, aggiornato_il, inizio, fine, durata)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(anilist_id) DO UPDATE SET mal_id=excluded.mal_id, titolo_romaji=excluded.titolo_romaji,
      titolo_inglese=excluded.titolo_inglese, formato=excluded.formato, stato_uscita=excluded.stato_uscita,
      episodi=excluded.episodi, anno=excluded.anno, stagione=excluded.stagione, copertina=excluded.copertina,
      sinossi=excluded.sinossi, generi=excluded.generi, relazioni=excluded.relazioni,
      prossimo_ep=excluded.prossimo_ep, prossimo_il=excluded.prossimo_il, aggiornato_il=excluded.aggiornato_il, inizio=excluded.inizio, fine=excluded.fine, durata=COALESCE(excluded.durata, durata)
    RETURNING id`).get(
    m.id, m.idMal, titolo ?? m.title.romaji ?? m.title.english ?? `AniList ${m.id}`, m.title.romaji, m.title.english,
    m.format, m.status, m.episodes, m.seasonYear, m.season, m.coverImage?.large ?? null, testoSemplice(m.description),
    JSON.stringify(m.genres ?? []), JSON.stringify(relazioniDi(m)),
    m.nextAiringEpisode?.episode ?? null, m.nextAiringEpisode ? m.nextAiringEpisode.airingAt * 1000 : null, Date.now(), dataIso(m.startDate), dataIso(m.endDate), m.duration ?? null,
  ) as { id: number }
  return riga.id
}

/** Aggiorna le serie non concluse più vecchie di `etaMax` ms; quelle concluse ogni settimana, per scoprire i nuovi seguiti. */
export async function aggiornaSchede(db: DB, cerca: CercaPerId, etaMax: number): Promise<number> {
  const righe = db.prepare(`SELECT anilist_id FROM anime
    WHERE tipo = 'anime' AND (COALESCE(stato_uscita,'') NOT IN ('FINISHED','CANCELLED') AND aggiornato_il <= ? OR aggiornato_il <= ?)`)
    .all(Date.now() - etaMax, Date.now() - 7 * 86_400_000) as { anilist_id: number }[]
  if (!righe.length) return 0
  const media = await cerca('id_in', righe.map((r) => r.anilist_id))
  for (const m of media) salvaMedia(db, m)
  return media.length
}

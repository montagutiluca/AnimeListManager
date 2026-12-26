import { transazione, type DB } from './db.ts'
import { dataIso, relazioniDi, type CercaPerId, type RelazioneSalvata } from './anilist.ts'
import { TITOLO } from './titoli.ts'

/** Stagioni, film e OVA della stessa storia: si seguono solo i legami prequel/seguito. */
const LEGAMI = new Set(['PREQUEL', 'SEQUEL'])
const DA_SEGNALARE = new Set(['TV', 'TV_SHORT', 'ONA', 'MOVIE'])
const GIORNO = 86_400_000

export interface Nodo {
  anilistId: number
  /** null se l'anime non è nella lista. */
  animeId: number | null
  titolo: string
  romaji: string | null
  formato: string | null
  stato_uscita: string | null
  episodi: number | null
  anno: number | null
  inizio: string | null
  copertina: string | null
  ignorato: number
  legami: number[]
}

const legamiDi = (json: string) => (JSON.parse(json) as RelazioneSalvata[])
  .filter((r) => LEGAMI.has(r.tipo) && r.formato !== 'MUSIC').map((r) => r.anilistId)

function leggiNodi(db: DB): Map<number, Nodo> {
  const righe = db.prepare(`SELECT anilist_id AS anilistId, NULL AS animeId, titolo, romaji, formato, stato_uscita, episodi, anno, inizio, copertina, ignorato, relazioni
      FROM collegato
    UNION ALL SELECT a.anilist_id, a.id, ${TITOLO}, a.titolo_romaji, a.formato, a.stato_uscita, a.episodi, a.anno, a.inizio, a.copertina, 0, a.relazioni
      FROM anime a WHERE a.tipo = 'anime'`).all() as unknown as (Nodo & { relazioni: string })[]
  // Gli anime della lista vengono dopo e sostituiscono l'eventuale copia tra i collegati.
  const nodi = new Map(righe.map(({ relazioni, ...n }) => [n.anilistId, { ...n, legami: legamiDi(relazioni) }]))
  // AniList a volte registra il legame in una sola direzione.
  for (const n of nodi.values()) for (const l of n.legami) {
    const altro = nodi.get(l)
    if (altro && !altro.legami.includes(n.anilistId)) altro.legami.push(n.anilistId)
  }
  return nodi
}

function gruppo(nodi: Map<number, Nodo>, da: number): Nodo[] {
  const visti = new Set([da])
  for (const id of visti) for (const l of nodi.get(id)?.legami ?? []) if (nodi.has(l)) visti.add(l)
  const ordine = (n: Nodo) => n.inizio ?? (n.anno ? `${n.anno}-12-31` : '9999')
  return [...visti].map((id) => nodi.get(id)!).sort((a, b) => ordine(a).localeCompare(ordine(b)) || a.anilistId - b.anilistId)
}

/** Le voci della storia di cui fa parte un anime, in ordine di uscita. Per chi deve guardarne molte insieme. */
export function catene(db: DB): (anilistId: number) => Nodo[] {
  const nodi = leggiNodi(db)
  const fatte = new Map<number, Nodo[]>()
  return (id) => {
    if (!nodi.has(id)) return []
    if (!fatte.has(id)) { const g = gruppo(nodi, id); for (const n of g) fatte.set(n.anilistId, g) }
    return fatte.get(id)!
  }
}

const pubblico = ({ legami: _l, ignorato: _i, inizio: _d, ...n }: Nodo) => n

/** Tutte le voci della serie in ordine di uscita; vuoto se l'anime è da solo. */
export function serieDi(db: DB, animeId: number) {
  const { anilist_id } = db.prepare('SELECT anilist_id FROM anime WHERE id = ?').get(animeId) as { anilist_id: number }
  if (anilist_id < 0) return []
  const g = gruppo(leggiNodi(db), anilist_id)
  return g.length > 1 ? g.map(pubblico) : []
}

/** Serie della lista a cui mancano stagioni o film; le droppate non contano. */
export function leggiMancanti(db: DB) {
  const nodi = leggiNodi(db)
  const stati = new Map<number, string[]>()
  for (const v of db.prepare('SELECT anime_id, stato FROM visione').all() as { anime_id: number; stato: string }[]) {
    stati.set(v.anime_id, [...(stati.get(v.anime_id) ?? []), v.stato])
  }
  const visti = new Set<number>()
  const serie = []
  for (const n of nodi.values()) {
    if (n.animeId === null || visti.has(n.anilistId)) continue
    const g = gruppo(nodi, n.anilistId)
    g.forEach((x) => visti.add(x.anilistId))
    const miei = g.filter((x) => x.animeId !== null)
    const miei_stati = miei.flatMap((x) => stati.get(x.animeId!) ?? [])
    if (miei_stati.includes('droppato')) continue
    const mancanti = g.filter((x) => x.animeId === null && DA_SEGNALARE.has(x.formato ?? '') && x.stato_uscita !== 'CANCELLED')
    if (!mancanti.length) continue
    serie.push({
      id: miei[0].anilistId, animeId: miei[0].animeId, titolo: miei[0].titolo, presenti: miei.length,
      seguita: miei_stati.some((s) => s !== 'da_guardare'),
      mancanti: mancanti.map((x) => ({ ...pubblico(x), ignorato: Boolean(x.ignorato) })),
    })
  }
  return serie.sort((a, b) => Number(b.seguita) - Number(a.seguita) || a.titolo.localeCompare(b.titolo, 'it', { numeric: true }))
}

export function ignoraMancante(db: DB, anilistId: number, ignorato: boolean) {
  db.prepare('UPDATE collegato SET ignorato = ? WHERE anilist_id = ?').run(ignorato ? 1 : 0, anilistId)
}

let inCorso: Promise<void> | null = null
/** Scarica le voci collegate che non sono nella lista, un passo alla volta: la terza stagione si scopre dalla seconda. */
export function aggiornaSerie(db: DB, cerca: CercaPerId): Promise<void> {
  inCorso = (inCorso ?? Promise.resolve()).catch(() => {}).then(async () => {
    const provati = new Set<number>()
    for (let giro = 0; giro < 15; giro++) {
      const nodi = leggiNodi(db)
      const vecchi = new Set((db.prepare(`SELECT anilist_id FROM collegato
        WHERE COALESCE(stato_uscita,'') NOT IN ('FINISHED','CANCELLED') AND aggiornato_il < ? OR aggiornato_il < ?`)
        .all(Date.now() - 2 * GIORNO, Date.now() - 30 * GIORNO) as { anilist_id: number }[]).map((r) => r.anilist_id))
      const servono = [...new Set([...nodi.values()].flatMap((n) => n.legami))]
        .filter((id) => !provati.has(id) && (!nodi.has(id) || vecchi.has(id)) && (nodi.get(id)?.animeId ?? null) === null)
      if (!servono.length) return
      servono.forEach((id) => provati.add(id))
      const media = await cerca('id_in', servono)
      transazione(db, () => {
        const ins = db.prepare(`INSERT INTO collegato (anilist_id, titolo, romaji, formato, stato_uscita, episodi, anno, inizio, copertina, relazioni, aggiornato_il)
          VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(anilist_id) DO UPDATE SET titolo=excluded.titolo, romaji=excluded.romaji, formato=excluded.formato,
          stato_uscita=excluded.stato_uscita, episodi=excluded.episodi, anno=excluded.anno, inizio=excluded.inizio, copertina=excluded.copertina,
          relazioni=excluded.relazioni, aggiornato_il=excluded.aggiornato_il`)
        for (const m of media) {
          ins.run(m.id, m.title.english ?? m.title.romaji ?? `AniList ${m.id}`, m.title.romaji, m.format, m.status, m.episodes, m.seasonYear,
            dataIso(m.startDate), m.coverImage?.large ?? null, JSON.stringify(relazioniDi(m)), Date.now())
        }
      })
    }
  })
  return inCorso
}

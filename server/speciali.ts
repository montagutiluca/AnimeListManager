import { basename } from 'node:path'
import type { Esito } from './compatibilita.ts'
import type { DB } from './db.ts'
import type { Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { canonico } from './nomi.ts'
import { leggiStagioni } from './stagioniVideo.ts'

/*
 * Speciali e riepiloghi: si guardano dopo un certo episodio, oppure in fondo se non hanno un posto.
 * Si registrano come gli episodi (punto di ripresa, visto, successivo) ma in tabelle loro: il numero degli episodi
 * visti resta un intero, uguale a quello di AniList e di TMDB.
 */

/** Formati che i browser aprono, tolti i file che l'elenco di VideoOptimizer dà per illeggibili. Richiede `problema_web w`. */
const WEB = ['mp4', 'm4v', 'webm', 'mkv', 'mov']
export const SQL_WEB = `(${WEB.map((e) => `f.percorso LIKE '%.${e}'`).join(' OR ')}) AND w.esito IS NOT 'chiuso'`

export interface FileSpeciale { id: number; luogo: Luogo; nome: string; web: boolean; avviso: Exclude<Esito, 'chiuso'> | null }
export interface Speciale {
  /** Resta la stessa se il file cambia nome, cartella o posto tra gli episodi. Contiene il titolo: agli ospiti non si manda. */
  chiave: string
  /** Si guarda dopo questo episodio. */
  dopo: number
  /** null se la serie non ha stagioni, 0 se lo speciale non ha un posto tra gli episodi. */
  stagione: number | null
  titolo: string | null
  /** Stesso speciale su PC e NAS, o in più versioni: prima il migliore per il browser. */
  file: FileSpeciale[]
}

/** Il titolo scritto dopo il numero, senza etichette. null se non c'è. */
const titoloDi = (nome: string) => /(?:\d+x\d+\w*(?:\s*\(S\d+\))?|\dR)\s*-\s*(.+)\.\w+$/i.exec(nome)?.[1].replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim() || null

/** Nell'ordine in cui si guardano: quelli tra gli episodi, poi quelli senza un posto. */
export function specialiDi(db: DB, animeId?: number): Map<number, Speciale[]> {
  const stagioni = leggiStagioni(db, animeId)
  const righe = db.prepare(`SELECT c.anime_id AS anime, f.id, f.luogo, f.percorso, f.stagione, c.episodio AS dopo, w.esito, ${SQL_WEB} AS web
    FROM collegamento_tutti c JOIN file f ON f.id = c.file_id LEFT JOIN problema_web w ON w.file_id = f.id
    WHERE c.riepilogo = 1 ${animeId === undefined ? '' : 'AND c.anime_id = ?'}`)
    .all(...(animeId === undefined ? [] : [animeId])) as { anime: number; id: number; luogo: Luogo; percorso: string; stagione: number; dopo: number; esito: Esito | null; web: number }[]
  const perAnime = new Map<number, (Speciale & { nome: string })[]>()
  for (const r of righe) {
    const sue = stagioni.get(r.anime)
    const s = sue?.find((x) => x.numero === r.stagione && r.dopo >= x.primo - 1 && r.dopo < x.primo + x.episodi)
    const stagione = sue ? s?.numero ?? 0 : null
    const nome = basename(r.percorso), titolo = titoloDi(nome)
    const posto = `${stagione ?? ''}|${r.dopo}`
    const chiave = titolo && canonico(titolo) || `#${posto}|${/\(S(\d+)\)/i.exec(nome)?.[1] ?? ''}`
    const file: FileSpeciale = { id: r.id, luogo: r.luogo, nome, web: Boolean(r.web), avviso: r.web && r.esito !== 'chiuso' ? r.esito : null }
    const tutti = perAnime.get(r.anime) ?? []
    perAnime.set(r.anime, tutti)
    const gia = tutti.find((x) => x.chiave === chiave && x.dopo === r.dopo && x.stagione === stagione)
    if (gia) gia.file.push(file)
    // Due speciali diversi con lo stesso titolo: a distinguerli resta il posto.
    else tutti.push({ chiave: tutti.some((x) => x.chiave === chiave) ? `${chiave}|${posto}` : chiave, dopo: r.dopo, stagione, titolo, nome, file: [file] })
  }
  const peso = (f: FileSpeciale) => (f.web ? 2 : 0) + (f.avviso ? 0 : 1)
  for (const tutti of perAnime.values()) {
    for (const s of tutti) s.file.sort((a, b) => peso(b) - peso(a) || a.nome.localeCompare(b.nome))
    tutti.sort((a, b) => Number(a.stagione === 0) - Number(b.stagione === 0) || a.dopo - b.dopo || a.nome.localeCompare(b.nome, 'it', { numeric: true }))
  }
  return perAnime
}

/** Solo quelli che un ospite può avere: sul NAS. */
export const sulNasDi = (db: DB, animeId?: number): Map<number, Speciale[]> => new Map([...specialiDi(db, animeId)]
  .map(([id, s]) => [id, s.map((x) => ({ ...x, file: x.file.filter((f) => f.luogo === 'archivio') })).filter((x) => x.file.length)]))

export function trovaSpeciale(tutti: Speciale[] | undefined, file: number): Speciale {
  const s = tutti?.find((x) => x.file.some((f) => f.id === file))
  if (!s) throw new ErroreDati('Questo speciale non è più disponibile', 404)
  return s
}

// ---------- A che punto sono ----------

/** Le visioni dell'amministratore e quelle degli ospiti stanno in tabelle separate. */
const TABELLE = { mia: ['speciale_visione', 'visione_id'], ospite: ['ospite_speciale', 'ospite_visione_id'] } as const
export type Chi = keyof typeof TABELLE
export interface Punto { visto: boolean; secondi: number; durata: number }

export function leggiPunti(db: DB, chi: Chi, id?: number): Map<number, Map<string, Punto>> {
  const [tabella, colonna] = TABELLE[chi]
  const uno = id === undefined ? '' : `WHERE ${colonna} = ?`
  const m = new Map<number, Map<string, Punto>>()
  for (const r of db.prepare(`SELECT ${colonna} AS id, chiave, secondi, durata, visto_il FROM ${tabella} ${uno}`)
    .all(...(id === undefined ? [] : [id])) as { id: number; chiave: string; secondi: number; durata: number; visto_il: number | null }[]) {
    if (!m.has(r.id)) m.set(r.id, new Map())
    m.get(r.id)!.set(r.chiave, { visto: r.visto_il !== null, secondi: r.secondi, durata: r.durata })
  }
  return m
}
export const puntoDi = (db: DB, chi: Chi, id: number, chiave: string): Punto | undefined => leggiPunti(db, chi, id).get(id)?.get(chiave)

/** Il punto in cui ci si è fermati. */
export function salvaPunto(db: DB, chi: Chi, id: number, chiave: string, secondi: number, durata: number) {
  const [tabella, colonna] = TABELLE[chi]
  db.prepare(`INSERT INTO ${tabella} (${colonna}, chiave, secondi, durata, il) VALUES (?,?,?,?,?)
    ON CONFLICT(${colonna}, chiave) DO UPDATE SET secondi=excluded.secondi, durata=excluded.durata, il=excluded.il`).run(id, chiave, Math.floor(secondi), Math.floor(durata), Date.now())
}
export function scriviVisto(db: DB, chi: Chi, id: number, chiave: string, ora: number) {
  const [tabella, colonna] = TABELLE[chi]
  db.prepare(`INSERT INTO ${tabella} (${colonna}, chiave, visto_il, il) VALUES (?1,?2,?3,?3)
    ON CONFLICT(${colonna}, chiave) DO UPDATE SET secondi=0, durata=0, visto_il=COALESCE(visto_il, ?3), il=?3`).run(id, chiave, ora)
}
export function togliPunto(db: DB, chi: Chi, id: number, chiave: string) {
  const [tabella, colonna] = TABELLE[chi]
  db.prepare(`DELETE FROM ${tabella} WHERE ${colonna} = ? AND chiave = ?`).run(id, chiave)
}
/** Tornando indietro si tolgono anche gli speciali che vengono dopo l'episodio a cui si torna. */
export function togliOltre(db: DB, chi: Chi, id: number, animeId: number, episodio: number) {
  for (const s of specialiDi(db, animeId).get(animeId) ?? []) if (s.stagione !== 0 && s.dopo > episodio) togliPunto(db, chi, id, s.chiave)
}

/**
 * Lo speciale da vedere adesso, prima del prossimo episodio. Visto uno si passa al seguente, come tra gli episodi: saltarne uno non blocca.
 * Quelli senza un posto vengono dopo l'ultimo episodio, uno di seguito all'altro.
 */
export function prossimoSpeciale(tutti: Speciale[] | undefined, punti: Map<string, Punto> | undefined, episodio: number, totale: number | null): Speciale | null {
  if (!tutti) return null
  const seguente = (fila: Speciale[]) => fila[fila.findLastIndex((s) => punti?.get(s.chiave)?.visto) + 1] ?? null
  return seguente(tutti.filter((s) => s.stagione !== 0 && s.dopo === episodio))
    ?? (totale !== null && episodio >= totale ? seguente(tutti.filter((s) => s.stagione === 0)) : null)
}

/** Dopo l'ultimo episodio ci sono ancora speciali: la serie non è finita. Un anime sì, perché per AniList finisce lì. */
export function restano(db: DB, chi: Chi, id: number, animeId: number): boolean {
  const a = db.prepare('SELECT tipo, episodi FROM anime WHERE id = ?').get(animeId) as { tipo: string; episodi: number | null }
  if (a.tipo === 'anime' || a.episodi === null) return false
  const tutti = chi === 'mia' ? specialiDi(db, animeId).get(animeId) : sulNasDi(db, animeId).get(animeId)?.filter((s) => s.file[0].web)
  return prossimoSpeciale(tutti, leggiPunti(db, chi, id).get(id), a.episodi, a.episodi) !== null
}

type Prossimo = { id: number; luogo: Luogo; fino: number; nas: number | null } | null
/** Per la lista dell'amministratore: lo speciale prende il posto del prossimo episodio, che resta in `saltato`. */
export function conSpeciali<V extends { id: number; anime_id: number; stato: string; episodio: number; anime: { episodi: number | null }; prossimo: Prossimo; ripresa: { secondi: number; durata: number } | null }>(db: DB, visioni: V[]) {
  const tutti = specialiDi(db), punti = leggiPunti(db, 'mia')
  return visioni.map((v) => {
    const suoi = punti.get(v.id)
    const base = { ...v, speciali: Object.fromEntries(suoi ?? []) }
    const s = v.stato === 'completato' ? null : prossimoSpeciale(tutti.get(v.anime_id), suoi, v.episodio, v.anime.episodi)
    if (!s) return base
    const nas = s.file.find((f) => f.luogo === 'archivio'), qui = s.file.find((f) => f.luogo === 'locale') ?? nas!
    const p = suoi?.get(s.chiave)
    return {
      ...base, saltato: { prossimo: v.prossimo, ripresa: v.ripresa }, ripresa: p?.durata ? { secondi: p.secondi, durata: p.durata } : null,
      prossimo: { id: qui.id, luogo: qui.luogo, nas: nas?.id ?? null, web: nas?.web ?? false, speciale: { id: qui.id, chiave: s.chiave, nome: s.titolo ?? qui.nome.replace(/\.\w+$/, ''), dopo: s.dopo } },
    }
  })
}

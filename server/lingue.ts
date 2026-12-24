import { elencaEpisodi, leggiStagioni } from './stagioniVideo.ts'
import { intervalli } from './archivio.ts'
import type { DB } from './db.ts'

/*
 * Lingue in cui si guarda un titolo: le sceglie l'amministratore, anche più d'una. In "visione.lingua" stanno separate da virgole.
 * A parte si ricava che cosa c'è davvero nei file, dalle tracce (elenco di VideoOptimizer) o dal nome, per segnalare le differenze.
 */
export const LINGUE = ['sub', 'cin', 'altra', 'ita', 'eng'] as const
export type Lingua = (typeof LINGUE)[number]
/** Versioni in lingua originale con i sottotitoli: giapponese, cinese, altre. */
const SOTTOTITOLATE: readonly Lingua[] = ['sub', 'cin', 'altra']

const ordina = (l: Iterable<string>): Lingua[] => { const s = new Set(l); return LINGUE.filter((x) => s.has(x)) }
export const leggiLingue = (testo: string | null): Lingua[] => ordina(testo?.split(',') ?? [])
export const scriviLingue = (l: string[]): string | null => ordina(l).join(',') || null

const CODICI: Record<string, Lingua> = {
  ita: 'ita', it: 'ita', eng: 'eng', en: 'eng', jpn: 'sub', ja: 'sub', jp: 'sub',
  chi: 'cin', zho: 'cin', zh: 'cin', cmn: 'cin', yue: 'cin',
  ...Object.fromEntries('kor ko fre fra fr ger deu de spa es por pt rus ru tha th pol pl tur tr swe sv dan da nor no dut nld nl fin fi hin hi ara ar'.split(' ').map((c) => [c, 'altra' as const])),
}

/** Codici delle tracce audio e dei sottotitoli, separati da virgole. Vuoto: le tracce non lo dicono, o non c'è da fidarsi. */
export function daTracce(audio: string, sottotitoli: string): Lingua[] {
  const l = new Set(audio.split(',').flatMap((c) => CODICI[c.trim().toLowerCase()] ?? []))
  // Molti programmi scrivono "eng" quando non sanno la lingua: da solo e senza sottotitoli non dice nulla.
  if (l.size === 1 && l.has('eng') && !sottotitoli) return []
  // Una traccia originale accanto all'italiano, senza sottotitoli, non è una versione sottotitolata. Da sola sì: i sottotitoli sono nell'immagine.
  if (l.has('ita') && !sottotitoli) for (const x of SOTTOTITOLATE) l.delete(x)
  return ordina(l)
}

/** "SUB ITA" o "ITA" nel nome del file, senza contare le cartelle. */
export function dalNome(percorso: string): Lingua | null {
  const nome = percorso.slice(Math.max(percorso.lastIndexOf('/'), percorso.lastIndexOf('\\')) + 1)
  if (/(?<!\p{L})sub[ _.-]?ita(?!\p{L})/iu.test(nome)) return 'sub'
  return /(?<!\p{L})ITA(?!\p{L})/u.test(nome) ? 'ita' : null
}

/** `generica`: sottotitolato secondo il nome, che non dice da quale lingua. */
interface Nota { lingue: Set<Lingua>; generica: boolean }

/** Per ogni titolo e ogni episodio, che cosa c'è nei suoi file: null se non si sa. Più versioni dello stesso episodio si sommano. */
function neiFile(db: DB, ids: number[]): Map<number, Map<number, Nota | null>> {
  const righe = db.prepare(`SELECT c.anime_id AS anime, c.episodio, c.fino, f.percorso, t.lingue
    FROM collegamento c JOIN file f ON f.id = c.file_id LEFT JOIN traccia t ON t.file_id = f.id WHERE c.anime_id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(ids)) as { anime: number; episodio: number; fino: number; percorso: string; lingue: string | null }[]
  const m = new Map<number, Map<number, Nota | null>>()
  for (const r of righe) {
    const suoi = m.get(r.anime) ?? new Map<number, Nota | null>()
    m.set(r.anime, suoi)
    const nome = r.lingue ? null : dalNome(r.percorso)
    const lingue = r.lingue ? leggiLingue(r.lingue) : nome ? [nome] : []
    for (let n = r.episodio; n <= Math.max(r.episodio, r.fino); n++) {
      const x = suoi.get(n) ?? null
      if (!lingue.length) { suoi.set(n, x); continue }
      suoi.set(n, { lingue: new Set([...(x?.lingue ?? []), ...lingue]), generica: x?.generica || nome === 'sub' })
    }
  }
  return m
}

const contiene = (n: Nota, l: Lingua) => n.lingue.has(l) || (n.generica && SOTTOTITOLATE.includes(l))

/** Per la lista: lingue trovate nei file e non indicate (`inPiu`), e lingue indicate che ad almeno un episodio mancano (`mancano`). */
export function conTracce<V extends { anime_id: number; lingue: Lingua[] }>(db: DB, visioni: V[]) {
  const tutti = neiFile(db, visioni.map((v) => v.anime_id))
  return visioni.map((v) => {
    const noti = [...(tutti.get(v.anime_id)?.values() ?? [])].filter((n) => n !== null)
    const sottotitolata = v.lingue.some((l) => SOTTOTITOLATE.includes(l))
    const inPiu = LINGUE.filter((l) => !v.lingue.includes(l) && noti.some((n) => n.lingue.has(l) && !(l === 'sub' && n.generica && sottotitolata)))
    const mancano = v.lingue.filter((l) => noti.some((n) => !contiene(n, l)))
    return { ...v, tracce: inPiu.length || mancano.length ? { inPiu, mancano } : null }
  })
}

/** Per la scheda: in quali episodi c'è ogni lingua. `noti`: episodi di cui si conosce la lingua. */
export function tracceDi(db: DB, id: number) {
  const stagioni = leggiStagioni(db, id).get(id)
  const elenca = (n: number[]) => (n.length === 0 ? '' : stagioni ? elencaEpisodi(stagioni, n) : intervalli(n))
  const episodi = [...(neiFile(db, [id]).get(id) ?? [])].sort((a, b) => a[0] - b[0])
  const noti = episodi.flatMap(([n, x]) => (x ? [[n, x] as const] : []))
  return {
    totale: episodi.length, noti: noti.length,
    lingue: LINGUE.flatMap((id) => {
      const con = noti.filter(([, x]) => x.lingue.has(id)).map(([n]) => n)
      const senza = noti.filter(([, x]) => !x.lingue.has(id)).map(([n]) => n)
      return con.length ? [{ id, episodi: elenca(con), quanti: con.length, senza: elenca(senza), quantiSenza: senza.length }] : []
    }),
  }
}

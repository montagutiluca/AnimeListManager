import { dirname } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { TIPI_OSPITI, leggiJson, tipiAmmessi, tipiSpenti } from './ammessi.ts'
import { intervalli } from './archivio.ts'
import type { Esito } from './compatibilita.ts'
import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { leggiLingue, type Lingua } from './lingue.ts'
import { episodiUsciti } from './lista.ts'
import { SQL_WEB, sulNasDi } from './speciali.ts'
import { elencaEpisodi, leggiStagioni, type Stagione } from './stagioniVideo.ts'
import { TITOLO } from './titoli.ts'
import { testiDi } from './tmdb.ts'
import { ultimoSuiSiti } from './uscite.ts'

/*
 * Ciò che gli ospiti possono vedere: titoli nella lista dell'amministratore, con file sul NAS, non nascosti.
 * Le risposte si costruiscono qui da zero: niente nomi di file, percorsi, voti o note dell'amministratore.
 */

export interface Titolo {
  id: number; tipo: string; titolo: string; romaji: string | null; inglese: string | null; formato: string | null
  anno: number | null; episodi: number | null; copertina: string | null; generi: string[]; stagioni: Stagione[] | null
  /** Indicate dall'amministratore, in una qualunque delle sue visioni. */
  lingue: Lingua[]
}
/** Un episodio sul NAS. `fino`: ultimo episodio contenuto nello stesso file. `avviso`: si apre, ma muto o non su tutti i dispositivi. */
export interface Presente { numero: number; fino: number; web: boolean; avviso: Exclude<Esito, 'chiuso'> | null; file: number }
interface Scelto extends Presente { peso: number; percorso: string; motivo: string | null }

const salvaJson = (db: DB, chiave: string, valore: unknown) =>
  db.prepare('INSERT INTO impostazione VALUES (?,?) ON CONFLICT(chiave) DO UPDATE SET valore=excluded.valore').run(chiave, JSON.stringify(valore))

export const massimoVideo = (db: DB) => leggiJson<number>(db, 'ospiti_video', 3)

/** Titoli visibili agli ospiti, dagli ultimi arrivati sul NAS. `web`: almeno un episodio si apre nel browser. */
export function visibili(db: DB, animeId?: number): Map<number, { web: boolean }> {
  const ammessi = tipiAmmessi(db)
  const uno = animeId === undefined ? '' : 'AND x.anime_id = ?'
  // I file hanno numeri crescenti: il più alto è l'ultimo arrivato. I dischi (.iso) non stanno in "collegamento".
  const righe = db.prepare(`SELECT x.anime_id AS id, max(x.web) AS web FROM (
      SELECT c.anime_id, f.id AS file_id, ${SQL_WEB} AS web FROM collegamento c JOIN file f ON f.id = c.file_id LEFT JOIN problema_web w ON w.file_id = f.id WHERE f.luogo = 'archivio'
      UNION ALL SELECT b.anime_id, f.id, 0 FROM abbinamento b JOIN file f ON f.gruppo = b.gruppo WHERE f.luogo = 'archivio' AND f.percorso LIKE '%.iso'
    ) x JOIN anime a ON a.id = x.anime_id
    WHERE a.tipo IN (${ammessi.map(() => '?').join(',')}) ${uno}
      AND EXISTS (SELECT 1 FROM visione v WHERE v.anime_id = a.id) AND NOT EXISTS (SELECT 1 FROM catalogo_nascosto n WHERE n.anime_id = a.id)
    GROUP BY x.anime_id ORDER BY max(x.file_id) DESC`).all(...ammessi, ...(animeId === undefined ? [] : [animeId])) as { id: number; web: number }[]
  return new Map(righe.map((r) => [r.id, { web: Boolean(r.web) }]))
}

/** Dati di base delle schede, senza dire se sono nel catalogo. */
export function leggiTitoli(db: DB, ids: number[]): Map<number, Titolo> {
  const righe = db.prepare(`SELECT id, tipo, ${TITOLO} AS titolo, titolo_romaji AS romaji, titolo_inglese AS inglese, formato, anno, episodi, copertina, generi,
      (SELECT group_concat(v.lingua) FROM visione v WHERE v.anime_id = a.id) AS lingue
    FROM anime a WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as (Omit<Titolo, 'generi' | 'stagioni' | 'lingue'> & { generi: string; lingue: string | null })[]
  const stagioni = leggiStagioni(db, ids.length === 1 ? ids[0] : undefined)
  return new Map(righe.map((r) => [r.id, { ...r, generi: JSON.parse(r.generi) as string[], stagioni: stagioni.get(r.id) ?? null, lingue: leggiLingue(r.lingue) }]))
}

export function catalogo(db: DB) {
  const v = visibili(db)
  const titoli = leggiTitoli(db, [...v.keys()])
  return { titoli: [...v].map(([id, { web }]) => ({ ...titoli.get(id)!, web })) }
}

const qualita = (p: string) => (/\b(fhd|full hd|1080p)\b/i.test(p.replace(/_/g, ' ')) ? 2 : /\b(hd|720p)\b/i.test(p.replace(/_/g, ' ')) ? 1 : 0)

/** Il file migliore per ogni episodio: prima quello che il browser apre, poi quello senza difetti, poi la qualità. */
function migliori(db: DB, ids: number[]): Map<number, Scelto[]> {
  const righe = db.prepare(`SELECT c.anime_id AS anime, c.episodio, c.fino, f.id AS file, f.percorso, w.esito, w.motivo, ${SQL_WEB} AS web
    FROM collegamento c JOIN file f ON f.id = c.file_id LEFT JOIN problema_web w ON w.file_id = f.id WHERE f.luogo = 'archivio' AND c.anime_id IN (SELECT value FROM json_each(?)) ORDER BY f.percorso`)
    .all(JSON.stringify(ids)) as { anime: number; episodio: number; fino: number; file: number; percorso: string; esito: Esito | null; motivo: string | null; web: number }[]
  const m = new Map<number, Map<number, Scelto>>()
  for (const r of righe) {
    const suoi = m.get(r.anime) ?? new Map<number, Scelto>()
    m.set(r.anime, suoi)
    const avviso = r.web && r.esito !== 'chiuso' ? r.esito : null
    const peso = r.web * 100 + (avviso === 'muto' ? 0 : avviso ? 10 : 20) + qualita(r.percorso)
    for (let n = r.episodio; n <= Math.max(r.episodio, r.fino); n++) {
      if (peso > (suoi.get(n)?.peso ?? -1)) suoi.set(n, { numero: n, fino: Math.max(r.episodio, r.fino), web: Boolean(r.web), avviso, file: r.file, peso, percorso: r.percorso, motivo: r.motivo })
    }
  }
  return new Map([...m].map(([id, e]) => [id, [...e.values()].sort((a, b) => a.numero - b.numero)]))
}
/** Episodi sul NAS per ogni titolo, con il file migliore di ciascuno. */
export const presenti = (db: DB, ids: number[]): Map<number, Presente[]> =>
  new Map([...migliori(db, ids)].map(([id, e]) => [id, e.map(({ numero, fino, web, avviso, file }) => ({ numero, fino, web, avviso, file }))]))

const esitoDi = (e: Presente): Esito | null => (e.web ? e.avviso : 'chiuso')

type Prossimo = { nas: number | null } | null
/** Per la lista dell'amministratore: quanti episodi sul NAS nel browser non vanno, e come. Del prossimo, il file da aprire e se il browser lo legge. */
export function conProblemi<V extends { anime_id: number; episodio: number; prossimo: Prossimo }>(db: DB, visioni: V[]) {
  const tutti = presenti(db, visioni.map((v) => v.anime_id))
  return visioni.map((v) => {
    const n = { chiusi: 0, muti: 0, forse: 0 }
    for (const e of tutti.get(v.anime_id) ?? []) { const x = esitoDi(e); if (x) n[x === 'chiuso' ? 'chiusi' : x === 'muto' ? 'muti' : 'forse']++ }
    const p = v.prossimo?.nas ? tutti.get(v.anime_id)?.find((e) => e.numero === v.episodio + 1) : undefined
    return { ...v, prossimo: v.prossimo && { ...v.prossimo, ...(p && { nas: p.file, web: p.web }) }, problemi: n.chiusi || n.muti || n.forse ? n : null }
  })
}

/** Per la scheda dell'amministratore: quali episodi convertire, perché e in quali cartelle stanno. */
export function problemiDi(db: DB, id: number) {
  const stagioni = leggiStagioni(db, id).get(id)
  const gruppi = new Map<string, { esito: Esito; motivo: string; numeri: number[]; cartelle: Set<string> }>()
  for (const e of migliori(db, [id]).get(id) ?? []) {
    const esito = esitoDi(e)
    if (!esito) continue
    const motivo = e.motivo ?? `contenitore ${e.percorso.slice(e.percorso.lastIndexOf('.')).toLowerCase()}`
    const g = gruppi.get(`${esito}|${motivo}`) ?? { esito, motivo, numeri: [], cartelle: new Set<string>() }
    gruppi.set(`${esito}|${motivo}`, g)
    g.numeri.push(e.numero)
    g.cartelle.add(dirname(e.percorso).replace(/^@/, ''))
  }
  const ordine = ['chiuso', 'muto', 'forse']
  return [...gruppi.values()].sort((a, b) => ordine.indexOf(a.esito) - ordine.indexOf(b.esito))
    .map(({ numeri, cartelle, ...g }) => ({ ...g, episodi: stagioni ? elencaEpisodi(stagioni, numeri) : intervalli(numeri), quanti: numeri.length, cartelle: [...cartelle] }))
}

/** Episodi usciti, per dire se quello dopo manca perché non c'è ancora. null: non si sa. */
function usciti(db: DB, id: number): number | null {
  const a = db.prepare('SELECT tipo, episodi, stato_uscita, prossimo_ep, prossimo_il FROM anime WHERE id = ?').get(id) as { tipo: string } & Parameters<typeof episodiUsciti>[0]
  if (a.tipo !== 'anime') return a.episodi
  const [calendario, siti] = [episodiUsciti(a), ultimoSuiSiti(db, id)]
  return siti === null ? calendario : Math.max(calendario ?? 0, siti)
}

/** Per il lettore dell'amministratore: il file che il browser apre meglio, episodio per episodio. */
export const sulNas = (db: DB, id: number) => (presenti(db, [id]).get(id) ?? []).map(({ numero, fino, web, file }) => ({ numero, fino, web, file }))

/** Speciali sul NAS, come li vede un ospite: niente nomi di file. `id` serve ad aprirli. */
export const specialiOspite = (db: DB, id: number) => (sulNasDi(db, id).get(id) ?? []).map(({ dopo, stagione, titolo, file: [f] }) => ({ id: f.id, dopo, stagione, titolo, web: f.web, avviso: f.avviso }))

/** Scheda di un titolo. `sempre`: anche se non è più nel catalogo, perché sta nella lista di chi la chiede. */
export function schedaOspite(db: DB, id: number, sempre = false) {
  const v = visibili(db, id).get(id)
  if (!v && !sempre) throw new ErroreDati('Titolo non trovato', 404)
  const testi = testiDi(db, id)
  const nomi = new Map((testi.episodi as { numero: number; titolo: string | null }[]).map((e) => [e.numero, e.titolo]))
  return {
    ...leggiTitoli(db, [id]).get(id)!, web: v?.web ?? false, disponibile: v !== undefined, usciti: usciti(db, id), sinossi: testi.sinossi, sinossiInglese: testi.sinossiInglese,
    presenti: v ? (presenti(db, [id]).get(id) ?? []).map(({ numero, fino, web, avviso }) => ({ numero, fino, web, avviso, titolo: nomi.get(numero) ?? null })) : [],
    speciali: v ? specialiOspite(db, id) : [],
  }
}

/** Per la scheda dell'amministratore. `motivo`: perché gli ospiti non lo vedono anche se non è nascosto. */
export function visibilita(db: DB, id: number) {
  const { tipo } = db.prepare('SELECT tipo FROM anime WHERE id = ?').get(id) as { tipo: string }
  const visibile = !db.prepare('SELECT 1 FROM catalogo_nascosto WHERE anime_id = ?').get(id)
  const motivo = tipo === 'amatoriale' ? 'amatoriale' : !visibile ? null : tipiSpenti(db).includes(tipo) ? 'tipo' : visibili(db, id).size ? null : 'nas'
  return { visibile, motivo }
}

const params = { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } as const
type Id = { Params: { id: number } }

/** Comandi dell'amministratore: che cosa vedono gli ospiti, e una prova con i propri occhi. */
export function rotteCatalogo(app: FastifyInstance, db: DB) {
  const stato = () => ({
    spenti: tipiSpenti(db), video: massimoVideo(db), visibili: visibili(db).size,
    nascosti: (db.prepare('SELECT count(*) AS n FROM catalogo_nascosto').get() as { n: number }).n,
  })
  app.get('/api/visibilita', async () => stato())
  app.put<{ Body: { spenti?: string[]; video?: number } }>('/api/visibilita', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: { spenti: { type: 'array', uniqueItems: true, items: { type: 'string', enum: TIPI_OSPITI } }, video: { type: 'integer', minimum: 1, maximum: 10 } },
      },
    },
  }, async (r) => {
    if (r.body.spenti) salvaJson(db, 'ospiti_tipi_spenti', r.body.spenti)
    if (r.body.video) salvaJson(db, 'ospiti_video', r.body.video)
    return stato()
  })
  app.put<Id & { Body: { visibile: boolean } }>('/api/anime/:id/visibile', {
    schema: { params, body: { type: 'object', required: ['visibile'], properties: { visibile: { type: 'boolean' } } } },
  }, async (r) => {
    if (!db.prepare('SELECT 1 FROM anime WHERE id = ?').get(r.params.id)) throw new ErroreDati('Titolo non trovato', 404)
    db.prepare(r.body.visibile ? 'DELETE FROM catalogo_nascosto WHERE anime_id = ?' : 'INSERT OR IGNORE INTO catalogo_nascosto VALUES (?)').run(r.params.id)
    return visibilita(db, r.params.id)
  })
  app.get('/api/come-ospite/catalogo', async () => catalogo(db))
  app.get<Id>('/api/come-ospite/titoli/:id', { schema: { params } }, async (r) => ({ ...schedaOspite(db, r.params.id), mia: null, insieme: null }))
}

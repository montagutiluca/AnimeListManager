import { ErroreDati } from './errori.ts'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { transazione, type DB } from './db.ts'
import { annota } from './statistiche.ts'
import { dopoAnnulla, dopoModifica, dopoRitiro, specialeInsieme } from './insieme.ts'
import { leggiPunti, prossimoSpeciale, puntoDi, restano, scriviVisto, specialiDi, togliOltre, togliPunto, trovaSpeciale } from './speciali.ts'
import { TITOLO } from './titoli.ts'
import { salvaMedia, type CercaPerId } from './anilist.ts'
import { leggiLingue, scriviLingue } from './lingue.ts'
import { leggiStagioni } from './stagioniVideo.ts'

export const STATI = ['in_corso', 'completato', 'in_pausa', 'droppato', 'da_guardare'] as const
export type Stato = (typeof STATI)[number]

/** Errore dovuto ai dati inviati: il messaggio viene mostrato all'utente. */

interface RigaVisione {
  id: number
  anime_id: number
  stato: Stato
  episodio: number
  voto: number | null
  note: string
  lingua: string | null
  rewatch: number
  rewatch_precedenti: number
  iniziata_il: number | null
  finita_il: number | null
  vista_il: number | null
  visto_anno: number | null
  creata_il: number
}

export interface RigaAnime {
  id: number
  /** 'anime', oppure uno dei tipi degli altri video. */
  tipo: string
  anilistId: number
  malId: number | null
  titolo: string
  /** Titolo di AnimeWorld, utile per cercare sui siti. */
  originale: string
  romaji: string | null
  inglese: string | null
  formato: string | null
  stato_uscita: string | null
  episodi: number | null
  anno: number | null
  stagione: string | null
  copertina: string | null
  generi: string
  prossimo_ep: number | null
  prossimo_il: number | null
}

/** Episodi già usciti, oppure null se non si sa. */
export function episodiUsciti(
  a: Pick<RigaAnime, 'episodi' | 'stato_uscita' | 'prossimo_ep' | 'prossimo_il'>,
  ora = Date.now(),
): number | null {
  if (a.stato_uscita === 'FINISHED') return a.episodi
  if (a.stato_uscita === 'NOT_YET_RELEASED') return 0
  if (a.prossimo_ep && a.prossimo_il) return a.prossimo_il <= ora ? a.prossimo_ep : a.prossimo_ep - 1
  return null
}

export function leggiLista(db: DB) {
  const righe = db.prepare(`SELECT id, tipo, anilist_id AS anilistId, mal_id AS malId, ${TITOLO} AS titolo, titolo AS originale, titolo_romaji AS romaji,
    titolo_inglese AS inglese, formato, stato_uscita, episodi, anno, stagione, copertina, generi, prossimo_ep, prossimo_il
    FROM anime a`).all() as unknown as RigaAnime[]
  const stagioni = leggiStagioni(db)
  const anime = new Map(righe.map((a) => [a.id, {
    ...a, generi: JSON.parse(a.generi) as string[], usciti: a.tipo === 'anime' ? episodiUsciti(a) : a.episodi, stagioni: stagioni.get(a.id) ?? null,
  }]))
  const amici = new Map<number, number[]>()
  for (const r of db.prepare('SELECT visione_id, amico_id FROM visione_amico').all() as { visione_id: number; amico_id: number }[]) {
    amici.set(r.visione_id, [...(amici.get(r.visione_id) ?? []), r.amico_id])
  }
  return (db.prepare('SELECT * FROM visione ORDER BY id').all() as unknown as RigaVisione[])
    .map(({ lingua, ...v }) => ({ ...v, lingue: leggiLingue(lingua), amici: amici.get(v.id) ?? [], anime: anime.get(v.anime_id)! }))
}

export function leggiScheda(db: DB, animeId: number) {
  const a = db.prepare('SELECT relazioni FROM anime WHERE id = ?').get(animeId) as
    { relazioni: string } | undefined
  if (!a) throw new ErroreDati('Anime non trovato', 404)
  return { relazioni: JSON.parse(a.relazioni) }
}

function trovaVisione(db: DB, id: number): RigaVisione {
  const v = db.prepare('SELECT * FROM visione WHERE id = ?').get(id) as RigaVisione | undefined
  if (!v) throw new ErroreDati('Voce non trovata', 404)
  return v
}

function totaleEpisodi(db: DB, animeId: number): number | null {
  return (db.prepare('SELECT episodi FROM anime WHERE id = ?').get(animeId) as { episodi: number | null }).episodi
}

const amiciDi = (db: DB, visione: number) => (db.prepare('SELECT amico_id AS id FROM visione_amico WHERE visione_id = ?').all(visione) as { id: number }[]).map((r) => r.id)

function impostaAmici(db: DB, visioneId: number, amici: number[]) {
  db.prepare('DELETE FROM visione_amico WHERE visione_id = ?').run(visioneId)
  const ins = db.prepare('INSERT OR IGNORE INTO visione_amico SELECT ?, id FROM amico WHERE id = ?')
  for (const a of amici) ins.run(visioneId, a)
}

export interface Modifica {
  stato?: Stato
  episodio?: number
  voto?: number | null
  note?: string
  lingue?: string[]
  amici?: number[]
}

/** Che cosa cambia in una visione: vale per l'amministratore e per gli ospiti. `restaAltro`: dopo l'ultimo episodio ci sono speciali da vedere. */
export function calcola(v: Posizione, m: Pick<Modifica, 'stato' | 'episodio'>, totale: number | null, ora = Date.now(), restaAltro: () => boolean = () => false): Posizione {
  let episodio = m.episodio ?? v.episodio
  if (m.episodio !== undefined && totale !== null && episodio > totale) {
    throw new ErroreDati(`Questa serie ha ${totale} episodi`)
  }
  let stato = m.stato ?? v.stato
  if (m.stato === undefined && episodio !== v.episodio) {
    if (totale !== null && episodio === totale && !restaAltro()) stato = 'completato'
    else if (episodio > v.episodio || v.stato === 'completato') stato = 'in_corso'
  }
  // Segnare "completato" a mano equivale ad aver visto tutti gli episodi.
  if (m.stato === 'completato' && m.episodio === undefined && totale !== null) episodio = totale
  const avanzato = episodio > v.episodio
  return {
    stato, episodio, vista_il: avanzato ? ora : v.vista_il,
    iniziata_il: v.iniziata_il ?? (avanzato || (stato === 'in_corso' && v.stato === 'da_guardare') ? ora : null),
    finita_il: stato !== 'completato' ? null : v.stato === 'completato' ? v.finita_il : ora,
  }
}

export function modificaVisione(db: DB, id: number, m: Modifica) {
  transazione(db, () => {
    const v = trovaVisione(db, id)
    const ora = Date.now()
    const n = calcola(v, m, totaleEpisodi(db, v.anime_id), ora, () => restano(db, 'mia', id, v.anime_id))
    if (n.episodio < v.episodio) togliOltre(db, 'mia', id, v.anime_id, n.episodio)
    db.prepare(`UPDATE visione SET stato=?, episodio=?, voto=?, note=?, lingua=?, iniziata_il=?, finita_il=?, vista_il=?
      WHERE id=?`).run(
      n.stato, n.episodio, m.voto === undefined ? v.voto : m.voto, m.note ?? v.note,
      m.lingue ? scriviLingue(m.lingue) : v.lingua, n.iniziata_il, n.finita_il, n.vista_il, id)
    annota(db, id, v.episodio, n.episodio, ora)
    const amiciPrima = m.amici && amiciDi(db, id)
    if (m.amici) impostaAmici(db, id, m.amici)
    dopoModifica(db, id, v, amiciPrima)
    if (amiciPrima) dopoRitiro(db, id, amiciPrima.filter((a) => !m.amici!.includes(a)))
  })
}

/** Stesso stato per più voci. Restituisce com'erano, per poter annullare. */
export function modificaInsieme(db: DB, ids: number[], stato: Stato): (Posizione & { id: number })[] {
  const prima = ids.map((id) => {
    const { episodio, stato: s, iniziata_il, finita_il, vista_il } = trovaVisione(db, id)
    return { id, stato: s, episodio, iniziata_il, finita_il, vista_il }
  })
  for (const id of ids) modificaVisione(db, id, { stato })
  return prima
}

export function avanza(db: DB, id: number, delta: number) {
  const v = trovaVisione(db, id)
  const totale = totaleEpisodi(db, v.anime_id)
  // Già all'ultimo episodio ma non ancora segnata come completata.
  if (delta > 0 && totale !== null && v.episodio >= totale) return modificaVisione(db, id, { stato: 'completato' })
  modificaVisione(db, id, { episodio: Math.max(0, Math.min(totale ?? Infinity, v.episodio + delta)) })
}

/** Uno speciale visto, o da rimettere tra quelli da vedere. `file`: uno qualunque dei suoi. */
export function segnaSpeciale(db: DB, id: number, file: number, visto: boolean) {
  transazione(db, () => {
    const v = trovaVisione(db, id)
    const { chiave } = trovaSpeciale(specialiDi(db, v.anime_id).get(v.anime_id), file)
    if (!visto) {
      specialeInsieme(db, id, chiave, null)
      return togliPunto(db, 'mia', id, chiave)
    }
    if (puntoDi(db, 'mia', id, chiave)?.visto) return
    const ora = Date.now()
    scriviVisto(db, 'mia', id, chiave, ora)
    db.prepare("UPDATE visione SET stato = CASE stato WHEN 'completato' THEN stato ELSE 'in_corso' END, vista_il = ?1, iniziata_il = COALESCE(iniziata_il, ?1) WHERE id = ?2").run(ora, id)
    specialeInsieme(db, id, chiave, ora)
    const totale = totaleEpisodi(db, v.anime_id)
    // Era l'ultimo da vedere.
    if (v.stato !== 'completato' && totale !== null && v.episodio >= totale && !restano(db, 'mia', id, v.anime_id)) modificaVisione(db, id, { stato: 'completato' })
  })
}

/** Un passo avanti o indietro, a mano: può essere uno speciale. */
export function passo(db: DB, id: number, delta: 1 | -1, soloEpisodio = false): { stato: Stato; speciale: number | null } {
  return transazione(db, () => {
    const v = trovaVisione(db, id)
    const tutti = soloEpisodio ? undefined : specialiDi(db, v.anime_id).get(v.anime_id)
    const punti = leggiPunti(db, 'mia', id).get(id)
    const s = delta > 0 ? v.stato === 'completato' ? null : prossimoSpeciale(tutti, punti, v.episodio, totaleEpisodi(db, v.anime_id))
      : tutti?.findLast((x) => x.stagione !== 0 && x.dopo === v.episodio && punti?.get(x.chiave)?.visto) ?? null
    if (s) segnaSpeciale(db, id, s.file[0].id, delta > 0)
    else avanza(db, id, delta)
    return { stato: trovaVisione(db, id).stato, speciale: s?.file[0].id ?? null }
  })
}

export interface Posizione {
  stato: Stato
  episodio: number
  iniziata_il: number | null
  finita_il: number | null
  vista_il: number | null
}

/** Annulla un avanzamento: rimette la visione com'era, date comprese. */
export function ripristina(db: DB, id: number, p: Posizione) {
  const v = trovaVisione(db, id)
  transazione(db, () => {
    db.prepare('UPDATE visione SET stato=?, episodio=?, iniziata_il=?, finita_il=?, vista_il=? WHERE id=?')
      .run(p.stato, p.episodio, p.iniziata_il, p.finita_il, p.vista_il, id)
    // Annullare toglie gli episodi dal diario; non ne aggiunge.
    if (p.episodio < v.episodio) {
      annota(db, id, v.episodio, p.episodio)
      togliOltre(db, 'mia', id, v.anime_id, p.episodio)
    }
    dopoAnnulla(db, id, p)
  })
}

export function creaVisione(db: DB, animeId: number, o: { stato: Stato; rewatch?: boolean; amici?: number[] }): number {
  return transazione(db, () => {
    if (!db.prepare('SELECT 1 FROM anime WHERE id = ?').get(animeId)) throw new ErroreDati('Anime non trovato', 404)
    const ora = Date.now()
    const episodio = o.stato === 'completato' ? totaleEpisodi(db, animeId) ?? 0 : 0
    const { id } = db.prepare(`INSERT INTO visione (anime_id, stato, episodio, rewatch, iniziata_il, creata_il)
      VALUES (?,?,?,?,?,?) RETURNING id`)
      .get(animeId, o.stato, episodio, o.rewatch ? 1 : 0, o.stato === 'in_corso' ? ora : null, ora) as { id: number }
    if (o.amici) {
      impostaAmici(db, id, o.amici)
      dopoModifica(db, id, { stato: o.stato, episodio, iniziata_il: null, finita_il: null, vista_il: null }, [])
    }
    return id
  })
}

export function eliminaVisione(db: DB, id: number) {
  transazione(db, () => {
    const v = trovaVisione(db, id)
    dopoRitiro(db, id)
    db.prepare('DELETE FROM visione WHERE id = ?').run(id)
    // La scheda resta se la segue un ospite: con lei sparirebbero anche i suoi voti e le sue note.
    db.prepare(`DELETE FROM anime WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM visione WHERE anime_id = ?1)
      AND NOT EXISTS (SELECT 1 FROM ospite_visione WHERE anime_id = ?1)`).run(v.anime_id)
  })
}

const STATI_XML: Record<string, Stato> = {
  Watching: 'in_corso', Completed: 'completato', 'On-Hold': 'in_pausa', Dropped: 'droppato', 'Plan to Watch': 'da_guardare',
}

export function leggiXml(xml: string) {
  if (XMLValidator.validate(xml) !== true) throw new ErroreDati('Il file non è un XML valido')
  const doc = new XMLParser({ parseTagValue: false, isArray: (n) => n === 'anime' }).parse(xml)
  const voci = doc?.myanimelist?.anime as Record<string, string>[] | undefined
  if (!voci) throw new ErroreDati('Il file non contiene una lista anime in formato MyAnimeList')
  return voci.map((v) => {
    const malId = Number(v.series_animedb_id)
    const originale = String(v.series_title ?? '').trim()
    const stato = STATI_XML[v.my_status]
    if (!Number.isInteger(malId) || malId <= 0) throw new ErroreDati(`ID MyAnimeList mancante per "${originale}"`)
    if (!stato) throw new ErroreDati(`Stato sconosciuto "${v.my_status}" per "${originale}"`)
    return {
      malId,
      stato,
      titolo: originale.replace(/\s*\(ITA\)\s*$/, ''),
      lingua: /\(ITA\)\s*$/.test(originale) ? 'ita' : null,
      episodio: Number(v.my_watched_episodes) || 0,
      voto: Number(v.my_score) || null,
      note: String(v.my_comments ?? '').trim(),
      rewatch: Number(v.my_times_watched) || 0,
    }
  })
}

/** Aggiunge solo le voci mancanti: dopo la prima importazione fa fede l'app. */
export const importa = (db: DB, xml: string, cerca: CercaPerId) => importaVoci(db, leggiXml(xml), cerca)

export async function importaVoci(db: DB, voci: ReturnType<typeof leggiXml>, cerca: CercaPerId) {
  const presenti = new Set((db.prepare('SELECT mal_id FROM anime').all() as { mal_id: number | null }[]).map((r) => r.mal_id))
  const nuove = voci.filter((v) => !presenti.has(v.malId))
  const trovati = nuove.length ? await cerca('idMal_in', nuove.map((v) => v.malId)) : []
  const media = new Map(trovati.map((m) => [m.idMal, m]))
  const nonTrovate: string[] = []
  let aggiunte = 0
  transazione(db, () => {
    const giaInLista = db.prepare('SELECT 1 FROM visione WHERE anime_id = ?')
    const ins = db.prepare(`INSERT INTO visione (anime_id, stato, episodio, voto, note, lingua, rewatch_precedenti, creata_il)
      VALUES (?,?,?,?,?,?,?,?)`)
    for (const v of nuove) {
      const m = media.get(v.malId)
      if (!m) {
        nonTrovate.push(v.titolo)
        continue
      }
      const id = salvaMedia(db, m, v.titolo || undefined)
      if (giaInLista.get(id)) continue
      ins.run(id, v.stato, v.episodio, v.voto, v.note, v.lingua, v.rewatch, Date.now())
      aggiunte++
    }
  })
  return { totali: voci.length, aggiunte, giaPresenti: voci.length - aggiunte - nonTrovate.length, nonTrovate }
}

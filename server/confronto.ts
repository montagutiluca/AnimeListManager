import { transazione, type DB } from './db.ts'
import { annota } from './statistiche.ts'
import { importaVoci, leggiXml, type Stato } from './lista.ts'
import type { CercaPerId } from './anilist.ts'
import { dopoModifica } from './insieme.ts'
import { TITOLO } from './titoli.ts'

export const CAMPI = ['avanzamento', 'voto', 'note'] as const
export type Campo = (typeof CAMPI)[number]

interface Mia {
  id: number
  malId: number | null
  titolo: string
  originale: string
  stato: Stato
  episodio: number
  voto: number | null
  note: string
  iniziata_il: number | null
  finita_il: number | null
  vista_il: number | null
}

/** Una riga per anime: la prima visione che non sia un rewatch, perché AnimeWorld ne tiene una sola. */
function leggiMie(db: DB): Mia[] {
  const righe = db.prepare(`SELECT v.id, v.anime_id, a.mal_id AS malId, ${TITOLO} AS titolo, a.titolo AS originale, v.stato, v.episodio, v.voto, v.note,
    v.iniziata_il, v.finita_il, v.vista_il
    FROM visione v JOIN anime a ON a.id = v.anime_id WHERE a.tipo = 'anime' ORDER BY v.rewatch, v.id`).all() as unknown as (Mia & { anime_id: number })[]
  const viste = new Set<number>()
  return righe.filter((r) => !viste.has(r.anime_id) && viste.add(r.anime_id))
}

/** Differenze tra l'app e un export di AnimeWorld. Non modifica nulla. */
export function confronta(db: DB, xml: string) {
  const voci = new Map(leggiXml(xml).map((v) => [v.malId, v]))
  const mie = leggiMie(db)
  const conosciuti = new Set(mie.map((m) => m.malId))
  const diversi = []
  const soloApp = []
  let uguali = 0
  for (const m of mie) {
    const v = m.malId === null ? undefined : voci.get(m.malId)
    if (!v) {
      soloApp.push({ id: m.id, titolo: m.titolo, originale: m.originale, stato: m.stato, episodio: m.episodio })
      continue
    }
    // `consigliato`: prendere il dato di AnimeWorld non fa perdere nulla di quanto c'è nell'app.
    const campi: { campo: Campo; consigliato: boolean }[] = []
    if (m.stato !== v.stato || m.episodio !== v.episodio) {
      const avanti = v.episodio > m.episodio || (v.episodio === m.episodio && v.stato === 'completato')
      campi.push({ campo: 'avanzamento', consigliato: avanti })
    }
    if (m.voto !== v.voto) campi.push({ campo: 'voto', consigliato: m.voto === null })
    if (m.note.trim() !== v.note) campi.push({ campo: 'note', consigliato: !m.note.trim() })
    if (!campi.length) {
      uguali++
      continue
    }
    const dati = (x: { stato: Stato; episodio: number; voto: number | null; note: string }) =>
      ({ stato: x.stato, episodio: x.episodio, voto: x.voto, note: x.note })
    diversi.push({ malId: v.malId, id: m.id, titolo: m.titolo, originale: m.originale, campi, app: dati(m), animeworld: dati(v) })
  }
  const soloAnimeworld = [...voci.values()].filter((v) => !conosciuti.has(v.malId))
    .map((v) => ({ malId: v.malId, titolo: v.titolo, stato: v.stato, episodio: v.episodio }))
  return { uguali, diversi, soloAnimeworld, soloApp }
}

/** Porta nell'app solo ciò che è stato scelto: campi delle voci già presenti e voci nuove. */
export async function applica(
  db: DB, xml: string, scelte: { campi: { malId: number; campo: Campo }[]; nuovi: number[] }, cerca: CercaPerId,
) {
  const voci = leggiXml(xml)
  const perId = new Map(voci.map((v) => [v.malId, v]))
  const nuovi = new Set(scelte.nuovi)
  const esito = await importaVoci(db, voci.filter((v) => nuovi.has(v.malId)), cerca)
  const aggiornati = new Set<number>()
  transazione(db, () => {
    const mie = new Map(leggiMie(db).map((m) => [m.malId, m]))
    const ora = Date.now()
    for (const { malId, campo } of scelte.campi) {
      const m = mie.get(malId)
      const v = perId.get(malId)
      if (!m || !v) continue
      if (campo === 'voto') db.prepare('UPDATE visione SET voto = ? WHERE id = ?').run(v.voto, m.id)
      else if (campo === 'note') db.prepare('UPDATE visione SET note = ? WHERE id = ?').run(v.note, m.id)
      else {
        const finita = v.stato !== 'completato' ? null : m.stato === 'completato' ? m.finita_il : ora
        const iniziata = m.iniziata_il ?? (m.stato === 'da_guardare' && v.stato === 'in_corso' ? ora : null)
        db.prepare('UPDATE visione SET stato = ?, episodio = ?, iniziata_il = ?, finita_il = ?, vista_il = ? WHERE id = ?')
          .run(v.stato, v.episodio, iniziata, finita, v.episodio > m.episodio ? ora : m.vista_il, m.id)
        // Quando AnimeWorld è più avanti non dice da quando: si tolgono solo gli episodi in più.
        if (v.episodio < m.episodio) annota(db, m.id, m.episodio, v.episodio)
        dopoModifica(db, m.id, { stato: m.stato, episodio: m.episodio, iniziata_il: null, finita_il: null, vista_il: null })
      }
      aggiornati.add(malId)
    }
  })
  return { aggiornati: aggiornati.size, aggiunti: esito.aggiunte, nonTrovati: esito.nonTrovate }
}

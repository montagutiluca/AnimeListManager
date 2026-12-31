import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { TITOLO } from './titoli.ts'

/*
 * Statistiche per anno di visione. Le date partono dal 20/12/2026: AnimeWorld non esporta quando si è visto un anime.
 * L'anno viene, nell'ordine, da quello indicato a mano, poi dalla data in cui la serie è stata finita.
 */

/** Oltre questi episodi in un colpo solo si sta registrando una serie già vista, non guardandola oggi. */
export const BLOCCO = 12

/** Tiene il diario degli episodi in pari con l'avanzamento: chi torna indietro toglie anche le date. */
export function annota(db: DB, visione: number, prima: number, dopo: number, il = Date.now()) {
  if (dopo > prima && dopo - prima <= BLOCCO) db.prepare('INSERT INTO visto (visione_id, da, a, il) VALUES (?,?,?,?)').run(visione, prima + 1, dopo, il)
  if (dopo < prima) {
    db.prepare('DELETE FROM visto WHERE visione_id = ? AND da > ?').run(visione, dopo)
    db.prepare('UPDATE visto SET a = ? WHERE visione_id = ? AND a > ?').run(dopo, visione, dopo)
  }
}

interface Riga {
  id: number; anime_id: number; stato: string; episodio: number; voto: number | null; rewatch: number
  iniziata_il: number | null; finita_il: number | null; visto_anno: number | null
  titolo: string; romaji: string | null; copertina: string | null; anno: number | null; formato: string | null; durata: number | null; generi: string
}

const annoDi = (il: number) => new Date(il).getFullYear()
/** Anno in cui la serie è stata finita, se si sa. */
export function annoVisione(v: Pick<Riga, 'stato' | 'episodio' | 'iniziata_il' | 'finita_il' | 'visto_anno'>, conDiario: boolean): number | null {
  if (v.stato !== 'completato') return null
  if (v.visto_anno) return v.visto_anno
  if (!v.finita_il || (!conDiario && v.iniziata_il === v.finita_il && v.episodio > BLOCCO)) return null
  return annoDi(v.finita_il)
}

const conta = <T extends string | number>(voci: T[]) => {
  const n = new Map<T, number>()
  for (const x of voci) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].map(([nome, quanti]) => ({ nome, quanti }))
}
const perQuantita = <T extends { nome: string | number; quanti: number }>(v: T[]) => v.sort((a, b) => b.quanti - a.quanti || String(a.nome).localeCompare(String(b.nome)))

/** Anime e altri video hanno statistiche separate. */
export function leggiStatistiche(db: DB, altri = false) {
  const righe = db.prepare(`SELECT v.id, v.anime_id, v.stato, v.episodio, v.voto, v.rewatch, v.iniziata_il, v.finita_il, v.visto_anno,
    ${TITOLO} AS titolo, a.titolo_romaji AS romaji, a.copertina, a.anno, a.formato, a.durata, a.generi FROM visione v JOIN anime a ON a.id = v.anime_id WHERE (a.tipo <> 'anime') = ?`).all(altri ? 1 : 0) as unknown as Riga[]
  const sue = new Set(righe.map((v) => v.id))
  const diario = (db.prepare('SELECT visione_id, da, a, il FROM visto').all() as { visione_id: number; da: number; a: number; il: number }[]).filter((d) => sue.has(d.visione_id))
  // Gli speciali valgono un episodio, ma non entrano nel conto di quelli della serie.
  const speciali = (db.prepare('SELECT visione_id, visto_il AS il FROM speciale_visione WHERE visto_il IS NOT NULL').all() as { visione_id: number; il: number }[]).filter((d) => sue.has(d.visione_id))
  const amici = new Map<number, string[]>()
  for (const r of db.prepare('SELECT v.visione_id AS id, a.nome FROM visione_amico v JOIN amico a ON a.id = v.amico_id').all() as { id: number; nome: string }[]) {
    amici.set(r.id, [...(amici.get(r.id) ?? []), r.nome])
  }
  const datati = new Map<number, number>()
  for (const d of diario) datati.set(d.visione_id, (datati.get(d.visione_id) ?? 0) + d.a - d.da + 1)
  const perId = new Map(righe.map((v) => [v.id, v]))
  const finita = new Map(righe.map((v) => [v.id, annoVisione(v, datati.has(v.id))]))

  const periodo = (anno: number | null) => {
    const finite = righe.filter((v) => v.stato === 'completato' && (anno === null || finita.get(v.id) === anno))
    // Episodi per visione: quelli con una data, più quelli senza data delle serie finite nell'anno.
    const episodi = new Map<number, number>()
    const mesi = Array<number>(12).fill(0)
    if (anno === null) for (const v of righe) episodi.set(v.id, v.episodio)
    else {
      for (const d of diario) if (annoDi(d.il) === anno) {
        episodi.set(d.visione_id, (episodi.get(d.visione_id) ?? 0) + d.a - d.da + 1)
        mesi[new Date(d.il).getMonth()] += d.a - d.da + 1
      }
      for (const v of finite) episodi.set(v.id, (episodi.get(v.id) ?? 0) + Math.max(0, v.episodio - (datati.get(v.id) ?? 0)))
    }
    for (const d of speciali) if (anno === null || annoDi(d.il) === anno) {
      episodi.set(d.visione_id, (episodi.get(d.visione_id) ?? 0) + 1)
      if (anno !== null) mesi[new Date(d.il).getMonth()]++
    }
    let totale = 0, minuti = 0, senzaDurata = 0
    for (const [id, n] of episodi) {
      const { durata } = perId.get(id)!
      totale += n
      if (durata) minuti += n * durata
      else senzaDurata += n
    }
    const votate = finite.filter((v) => v.voto)
    const migliore = Math.max(0, ...votate.map((v) => v.voto!))
    const migliori = votate.filter((v) => v.voto === migliore).sort((a, b) => a.titolo.localeCompare(b.titolo, 'it'))
    const decenni = conta(finite.flatMap((v) => (v.anno ? [Math.floor(v.anno / 10) * 10] : []))).sort((a, b) => a.nome - b.nome)
    return {
      anno, finiti: finite.length, rewatch: finite.filter((v) => v.rewatch).length, episodi: totale, minuti, senzaDurata,
      votoMedio: votate.length ? votate.reduce((s, v) => s + v.voto!, 0) / votate.length : null,
      voti: Array.from({ length: 10 }, (_, i) => votate.filter((v) => v.voto === i + 1).length),
      generi: perQuantita(conta(finite.flatMap((v) => JSON.parse(v.generi) as string[]))).slice(0, 8),
      amici: perQuantita(conta(finite.flatMap((v) => amici.get(v.id) ?? []))),
      decenni, mesi: mesi.some(Boolean) ? mesi : null,
      migliori: { voto: migliore, totale: migliori.length, anime: migliori.slice(0, 12).map((v) => ({ visione: v.id, titolo: v.titolo, copertina: v.copertina })) },
    }
  }
  const anni = [...new Set([...finita.values(), ...diario.map((d) => annoDi(d.il)), ...speciali.map((d) => annoDi(d.il))])].filter((x) => x !== null).sort((a, b) => b - a)
  return {
    periodi: [periodo(null), ...anni.map(periodo)],
    senzaAnno: righe.filter((v) => v.stato === 'completato' && finita.get(v.id) === null)
      .sort((a, b) => (a.anno ?? 9999) - (b.anno ?? 9999) || a.titolo.localeCompare(b.titolo, 'it'))
      .map((v) => ({ visione: v.id, titolo: v.titolo, romaji: v.romaji, copertina: v.copertina, uscita: v.anno, formato: v.formato })),
  }
}

/** Anno di visione indicato a mano; null lo toglie. */
export function impostaAnno(db: DB, visioni: number[], anno: number | null) {
  if (anno !== null && anno > new Date().getFullYear()) throw new ErroreDati('Quest\'anno non è ancora arrivato')
  return transazione(db, () => {
    for (const id of visioni) {
      const v = db.prepare(`SELECT v.stato, a.anno, ${TITOLO} AS titolo FROM visione v JOIN anime a ON a.id = v.anime_id WHERE v.id = ?`).get(id) as { stato: string; anno: number | null; titolo: string } | undefined
      if (!v) throw new ErroreDati('Voce non trovata', 404)
      if (anno !== null && v.stato !== 'completato') throw new ErroreDati(`"${v.titolo}" non è tra i completati`)
      // La stagione invernale comincia a dicembre dell'anno prima.
      if (anno !== null && v.anno && anno < v.anno - 1) throw new ErroreDati(`"${v.titolo}" è uscito nel ${v.anno}`)
      db.prepare('UPDATE visione SET visto_anno = ? WHERE id = ?').run(anno, id)
    }
    return visioni.length
  })
}

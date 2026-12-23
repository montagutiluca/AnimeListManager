import type { DB } from './db.ts'
import { DISCO } from './nomiVideo.ts'

/*
 * Le serie che non sono anime stanno in una scheda sola. Gli episodi si contano di seguito, da 1 all'ultimo,
 * così visione, ripresa e diario funzionano come per gli anime; qui si passa da quel numero a "2x05".
 */

export interface Stagione { numero: number; episodi: number; /** Numero del primo episodio nel conteggio unico. */ primo: number }

/** Mette in fila le stagioni con almeno un episodio. */
export function inFila(righe: { numero: number; episodi: number }[]): Stagione[] {
  let primo = 1
  return righe.filter((r) => r.numero > 0 && r.episodi > 0).sort((a, b) => a.numero - b.numero).map(({ numero, episodi }) => {
    const s = { numero, episodi, primo }
    primo += episodi
    return s
  })
}

export function leggiStagioni(db: DB, animeId?: number): Map<number, Stagione[]> {
  const righe = db.prepare(`SELECT anime_id, numero, episodi FROM stagione_video ${animeId === undefined ? '' : 'WHERE anime_id = ?'}`)
    .all(...(animeId === undefined ? [] : [animeId])) as { anime_id: number; numero: number; episodi: number }[]
  const m = new Map<number, { numero: number; episodi: number }[]>()
  for (const r of righe) m.set(r.anime_id, [...(m.get(r.anime_id) ?? []), r])
  return new Map([...m].map(([id, r]) => [id, inFila(r)]))
}

export const stagioneDi = (s: Stagione[], n: number) => s.find((x) => n >= x.primo && n < x.primo + x.episodi)
/** 30 -> "2x08" */
export function sigla(s: Stagione[], n: number): string {
  const x = stagioneDi(s, n)
  return x ? `${x.numero}x${String(n - x.primo + 1).padStart(2, '0')}` : String(n)
}

/** Elenco compatto: "1x03-1x05, 2x01", oppure "stagione 3" se manca tutta. */
export function elencaEpisodi(s: Stagione[], ep: number[]): string {
  const ci = new Set(ep)
  const t: string[] = []
  for (const x of s) {
    const suoi = Array.from({ length: x.episodi }, (_, i) => x.primo + i).filter((e) => ci.has(e))
    if (suoi.length === x.episodi && s.length > 1) { t.push(`stagione ${x.numero}`); continue }
    for (let i = 0; i < suoi.length; i++) {
      const da = suoi[i]
      while (suoi[i + 1] === suoi[i] + 1) i++
      t.push(da === suoi[i] ? sigla(s, da) : `${sigla(s, da)}-${sigla(s, suoi[i])}`)
    }
  }
  return t.join(', ')
}

/** Stagioni presenti solo come immagini di dischi: ci sono, anche se non si possono aprire. */
export function dischiDi(db: DB, animeId?: number) {
  return (db.prepare(`SELECT DISTINCT b.anime_id AS animeId, f.stagione, f.percorso FROM file f JOIN abbinamento b ON b.gruppo = f.gruppo
    WHERE f.percorso LIKE '%.iso' AND b.anime_id IS NOT NULL ${animeId === undefined ? '' : 'AND b.anime_id = ?'} ORDER BY f.percorso`)
    .all(...(animeId === undefined ? [] : [animeId])) as { animeId: number; stagione: number; percorso: string }[]).filter((d) => DISCO.test(d.percorso))
}

/** Episodi che stanno su quei dischi, per serie. */
export function episodiSuDisco(db: DB, stagioni: Map<number, Stagione[]>, animeId?: number): Map<number, Set<number>> {
  const m = new Map<number, Set<number>>()
  for (const d of dischiDi(db, animeId)) {
    const s = stagioni.get(d.animeId)?.find((x) => x.numero === d.stagione)
    if (!s) continue
    const e = m.get(d.animeId) ?? new Set<number>()
    for (let i = 0; i < s.episodi; i++) e.add(s.primo + i)
    m.set(d.animeId, e)
  }
  return m
}

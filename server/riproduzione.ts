import type { DB } from './db.ts'
import { avanza, segnaSpeciale, type Posizione, type Stato } from './lista.ts'
import { puntoDi, salvaPunto, specialiDi, trovaSpeciale } from './speciali.ts'
import { SOGLIA, type Segnale } from './vlc.ts'

/** Bastano pochi secondi: chi apre un episodio vuole vedere che è iniziato. */
export const MINIMO = 10
/** Riprendendo si torna indietro di qualche secondo. */
export const MARGINE = 5
const RECENTE = 12 * 3_600_000

export interface Automatico { il: number; visione: number; episodio: number; /** Segnato uno speciale: `episodio` non è cambiato. */ speciale?: { id: number; nome: string }; prima: Posizione }

/** Avanzamento ricavato dal video in riproduzione. */
export function creaRiproduzione(db: DB, visto?: (visione: number, episodio: number) => void) {
  let ultimo: Automatico | null = null
  const cerca = (id: number) => db.prepare('SELECT stato, episodio, iniziata_il, finita_il, vista_il FROM visione WHERE id = ?').get(id) as (Posizione & { stato: Stato }) | undefined
  /** Uno speciale conta sempre, finché non è visto: non c'è un numero da rispettare. */
  const speciale = (file: number, visione: number, secondi: number, durata: number) => {
    const v = cerca(visione)
    const { anime_id } = (db.prepare('SELECT anime_id FROM visione WHERE id = ?').get(visione) ?? {}) as { anime_id?: number }
    if (!v || anime_id === undefined || durata <= 0 || secondi > durata) return
    const s = trovaSpeciale(specialiDi(db, anime_id).get(anime_id), file)
    if (puntoDi(db, 'mia', visione, s.chiave)?.visto) return
    if (secondi / durata >= SOGLIA) {
      segnaSpeciale(db, visione, file, true)
      ultimo = { il: Date.now(), visione, episodio: v.episodio, speciale: { id: file, nome: s.titolo ?? s.file[0].nome.replace(/\.\w+$/, '') }, prima: { ...v } }
    } else if (secondi >= MINIMO) salvaPunto(db, 'mia', visione, s.chiave, secondi, durata)
  }
  const specialeVisto = (visione: number, file: number) => {
    const { anime_id } = (db.prepare('SELECT anime_id FROM visione WHERE id = ?').get(visione) ?? { anime_id: -1 }) as { anime_id: number }
    return puntoDi(db, 'mia', visione, trovaSpeciale(specialiDi(db, anime_id).get(anime_id), file).chiave)
  }
  return {
    /** Conta solo il prossimo episodio: riguardarne uno vecchio, o saltare avanti, non cambia l'avanzamento. Uno speciale arriva come numero di file negativo (vedi `numeroDi`). */
    registra({ visione, episodio, secondi, durata }: Segnale) {
      if (episodio < 0) return speciale(-episodio, visione, secondi, durata)
      const v = cerca(visione)
      if (!v || v.stato === 'completato' || episodio !== v.episodio + 1 || durata <= 0 || secondi > durata) return
      if (secondi / durata >= SOGLIA) {
        // Un file con più episodi ("65-66") li fa vedere tutti: se ce n'è anche uno separato, vale quello.
        const { fino } = db.prepare(`SELECT min(c.fino) AS fino FROM collegamento c JOIN visione v ON v.anime_id = c.anime_id
          WHERE v.id = ?1 AND ?2 BETWEEN c.episodio AND c.fino`).get(visione, episodio) as { fino: number | null }
        const ultimoVisto = Math.max(episodio, fino ?? episodio)
        avanza(db, visione, ultimoVisto - episodio + 1)
        db.prepare('DELETE FROM ripresa WHERE visione_id = ?').run(visione)
        ultimo = { il: Date.now(), visione, episodio: ultimoVisto, prima: { ...v } }
        visto?.(visione, episodio)
      } else if (secondi >= MINIMO) {
        db.prepare(`INSERT INTO ripresa (visione_id, episodio, secondi, durata, il) VALUES (?,?,?,?,?)
          ON CONFLICT(visione_id) DO UPDATE SET episodio=excluded.episodio, secondi=excluded.secondi, durata=excluded.durata, il=excluded.il`)
          .run(visione, episodio, Math.floor(secondi), Math.floor(durata), Date.now())
      }
    },
    specialeVisto,
    inizio(visione: number, episodio: number): number {
      if (episodio < 0) {
        const p = specialeVisto(visione, -episodio)
        return p && !p.visto ? Math.max(0, p.secondi - MARGINE) : 0
      }
      const r = db.prepare('SELECT secondi FROM ripresa WHERE visione_id = ? AND episodio = ?').get(visione, episodio) as { secondi: number } | undefined
      return r ? Math.max(0, r.secondi - MARGINE) : 0
    },
    /** Ultimo episodio segnato da solo, per mostrarlo con "Annulla". */
    ultimo: () => (ultimo && Date.now() - ultimo.il < RECENTE ? ultimo : null),
  }
}
/**
 * Il numero che accompagna un video aperto. Uno speciale non ha un numero di episodio: vale quello del suo file, negativo.
 * Passa così com'è anche dall'aiutante sul PC, che lo rimanda con la posizione di VLC senza doverlo capire.
 */
export const numeroDi = (x: { episodio?: number; speciale?: number }) => (x.speciale ? -x.speciale : x.episodio)
export type Riproduzione = ReturnType<typeof creaRiproduzione>

export function conRipresa<V extends { id: number; episodio: number; stato: string }>(db: DB, visioni: V[]) {
  const riprese = new Map((db.prepare('SELECT visione_id, episodio, secondi, durata FROM ripresa').all() as { visione_id: number; episodio: number; secondi: number; durata: number }[]).map((r) => [r.visione_id, r]))
  return visioni.map((v) => {
    const r = riprese.get(v.id)
    return { ...v, ripresa: r && v.stato !== 'completato' && r.episodio === v.episodio + 1 ? { secondi: r.secondi, durata: r.durata } : null }
  })
}

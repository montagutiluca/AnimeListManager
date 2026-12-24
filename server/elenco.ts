import { readFile, stat } from 'node:fs/promises'
import { inEsclusiva } from './archivio.ts'
import { carica, stato } from './compatibilita.ts'
import type { DB } from './db.ts'
import type { Disco } from './disco.ts'

/** VideoOptimizer scrive il suo elenco nella cartella dei dati dell'app: qui ci si accorge che è cambiato e lo si legge. */
export function creaElenco(db: DB, disco: Disco, file: string, rileggiCartelle: () => Promise<void>) {
  let visto = ''
  let errore: string | null = null
  let inCorso: Promise<void> | null = null
  async function leggi(anche: boolean) {
    const s = await stat(file).catch(() => null)
    if (!s) return
    const segno = `${s.mtimeMs}|${s.size}`
    if (segno === visto && !anche) return
    visto = segno
    try {
      // Dopo una conversione i file hanno cambiato nome: prima si aggiornano le cartelle.
      if (!anche) await rileggiCartelle()
      const testo = await readFile(file, 'utf8')
      await inEsclusiva(() => carica(db, disco, testo, Math.round(s.mtimeMs)))
      errore = null
    } catch (e) {
      errore = (e as Error).message
      console.error('Elenco di VideoOptimizer non letto:', errore)
    }
  }
  return {
    /** `anche`: anche se non è cambiato, perché le cartelle sono appena state rilette e possono esserci file nuovi. */
    controlla: (anche = false): Promise<void> => (inCorso ??= leggi(anche).finally(() => { inCorso = null })),
    stato: () => ({ ...stato(db), errore }),
  }
}
export type Elenco = ReturnType<typeof creaElenco>

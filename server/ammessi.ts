import type { DB } from './db.ts'

/** Tipi degli altri video. */
export const TIPI = ['film', 'telefilm', 'cartone', 'spettacolo', 'documentario', 'amatoriale'] as const
/** I video personali non si mostrano mai agli ospiti: per questo qui non ci sono. */
export const TIPI_OSPITI = ['anime', ...TIPI.filter((t) => t !== 'amatoriale')]

export const leggiJson = <T>(db: DB, chiave: string, base: T): T => {
  const r = db.prepare('SELECT valore FROM impostazione WHERE chiave = ?').get(chiave) as { valore: string } | undefined
  return r ? JSON.parse(r.valore) as T : base
}
export const tipiSpenti = (db: DB) => leggiJson<string[]>(db, 'ospiti_tipi_spenti', [])
export const tipiAmmessi = (db: DB) => TIPI_OSPITI.filter((t) => !tipiSpenti(db).includes(t))

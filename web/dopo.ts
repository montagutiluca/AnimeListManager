/** Un episodio sul NAS. `web`: il browser lo apre. */
export interface SulNas { episodio: number; fino: number; web: boolean }
export type Perche = 'cerco' | 'ignoto' | 'ultimo' | 'non_uscito' | 'assente' | 'pc' | 'formato'
export interface Successivo<T> { episodio: number; file: T | null; perche: Perche | null }

/**
 * L'episodio dopo quello aperto: il file, oppure perché non si può aprire.
 * `file`: "cerco" finché non si conoscono, "ignoto" se non si è riusciti a leggerli. `pc`: episodi che stanno anche o solo sul PC.
 */
export function successivo<T extends SulNas>(file: T[] | 'cerco' | 'ignoto', aperto: { episodio: number; fino: number }, serie: { episodi: number | null; usciti: number | null; pc?: number[] }): Successivo<T> {
  const noti = typeof file === 'string' ? [] : file
  // Un file con più episodi si salta per intero; dopo un riepilogo (13,5) viene il 14.
  const episodio = Math.floor(Math.max(aperto.fino, noti.find((f) => f.episodio === aperto.episodio)?.fino ?? 0)) + 1
  const suo = noti.find((f) => f.episodio === episodio)
  if (suo) return suo.web ? { episodio, file: suo, perche: null } : { episodio, file: null, perche: 'formato' }
  const perche = serie.episodi !== null && episodio > serie.episodi ? 'ultimo'
    : typeof file === 'string' ? file
    : serie.pc?.includes(episodio) ? 'pc'
    : serie.usciti !== null && episodio > serie.usciti ? 'non_uscito' : 'assente'
  return { episodio, file: null, perche }
}

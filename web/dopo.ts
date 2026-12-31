/** Un episodio sul NAS. `web`: il browser lo apre. */
export interface SulNas { episodio: number; fino: number; web: boolean }
export type Perche = 'cerco' | 'ignoto' | 'ultimo' | 'non_uscito' | 'assente' | 'pc' | 'formato'
export interface Successivo<T, S = SpecialeSulNas> { episodio: number; file: T | null; perche: Perche | null; /** Viene uno speciale: `episodio` è a metà tra due. */ speciale?: S }
/** `dopo`: episodio dopo cui si guarda. `stagione` 0: senza un posto, dopo l'ultimo episodio. */
export interface SpecialeSulNas { id: number; dopo: number; stagione: number | null; web: boolean }

/**
 * L'episodio dopo quello aperto: il file, oppure perché non si può aprire.
 * `file`: "cerco" finché non si conoscono, "ignoto" se non si è riusciti a leggerli. `pc`: episodi che stanno anche o solo sul PC.
 */
export function successivo<T extends SulNas, S extends SpecialeSulNas>(file: T[] | 'cerco' | 'ignoto', aperto: { episodio: number; fino: number; speciale?: number }, serie: { episodi: number | null; usciti: number | null; pc?: number[]; speciali?: S[] }): Successivo<T, S> {
  const noti = typeof file === 'string' ? [] : file
  // Un file con più episodi si salta per intero; dopo un riepilogo (13,5) viene il 14.
  // Uno speciale che il browser non apre si salta: non deve fermare la serie.
  const speciali = serie.speciali?.filter((s) => s.web) ?? [], io = serie.speciali?.find((s) => s.id === aperto.speciale)
  const fuori = speciali.filter((s) => s.stagione === 0)
  const ecco = (s: S) => ({ episodio: s.dopo + 0.5, file: null, perche: null, speciale: s })
  if (io?.stagione === 0) {
    const s = fuori[fuori.indexOf(io) + 1]
    return s ? ecco(s) : { episodio: aperto.episodio, file: null, perche: 'ultimo' }
  }
  const visto = Math.floor(Math.max(aperto.fino, noti.find((f) => f.episodio === aperto.episodio)?.fino ?? 0))
  const qui = speciali.filter((s) => s.stagione !== 0 && s.dopo === visto)
  const prima = qui[io ? qui.indexOf(io) + 1 : 0]
  if (prima) return ecco(prima)
  const episodio = Math.floor(Math.max(aperto.fino, noti.find((f) => f.episodio === aperto.episodio)?.fino ?? 0)) + 1
  const suo = noti.find((f) => f.episodio === episodio)
  if (suo) return suo.web ? { episodio, file: suo, perche: null } : { episodio, file: null, perche: 'formato' }
  if (fuori.length && serie.episodi !== null && episodio > serie.episodi) return ecco(fuori[0])
  const perche = serie.episodi !== null && episodio > serie.episodi ? 'ultimo'
    : typeof file === 'string' ? file
    : serie.pc?.includes(episodio) ? 'pc'
    : serie.usciti !== null && episodio > serie.usciti ? 'non_uscito' : 'assente'
  return { episodio, file: null, perche }
}

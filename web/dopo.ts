import type { Stato } from './api.ts'

/**
 * Il file da proporre alla fine di un episodio, anche quando lo si riguarda.
 * Se l'episodio aperto è quello che fa avanzare la lista, prima deve risultare visto: passando oltre, la lista resterebbe indietro.
 */
export function dopo<T extends { episodio: number; fino?: number }>(file: T[], aperto: { episodio: number; fino: number }, punto: { stato: Stato; episodio: number }): T | null {
  if (!Number.isInteger(aperto.episodio) || (punto.stato !== 'completato' && aperto.episodio === punto.episodio + 1)) return null
  const ultimo = Math.max(aperto.fino, file.find((f) => f.episodio === aperto.episodio)?.fino ?? 0)
  return file.find((f) => f.episodio === ultimo + 1) ?? null
}

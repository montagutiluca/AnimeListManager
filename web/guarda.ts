import { nomeEpisodi, type DaGuardare, type Dati, type DatiScheda, type Luogo } from './api.ts'

/*
 * I video si aprono nel browser; VLC è la riserva, per ciò che il browser non può aprire.
 */

/** Contenitori che i browser non sanno aprire. */
export const SOLO_VLC = /\.(avi|wmv|ogm|ts|mpg|mpeg|flv|divx)$/i

/** Il file di un episodio. Se sta in più posti, nel browser va quello che il server indica come migliore. */
export function fileEpisodio(scheda: DatiScheda, episodio: number): DaGuardare | null {
  const suoi = scheda.file.filter((f) => f.episodio === episodio)
  if (!suoi.length) return null
  const scelto = scheda.sulNas?.find((f) => f.numero === episodio)
  const nas = scelto?.file ?? suoi.find((f) => f.luogo === 'archivio')?.id ?? null
  return { id: suoi[0].id, luogo: suoi[0].luogo, nas, web: nas !== null && scelto?.web !== false }
}
/** Un file preciso: una versione, un riepilogo, uno speciale. */
export const unFile = (f: { id: number; luogo: Luogo; nome: string }): DaGuardare => ({ id: f.id, luogo: f.luogo, nas: f.luogo === 'archivio' ? f.id : null, web: !SOLO_VLC.test(f.nome) })

/** Perché nel browser non si apre; null se si apre. */
export function percheNo(anime: Dati, f: DaGuardare, episodio: number): string | null {
  const nome = nomeEpisodi(anime, episodio)
  const lui = nome[0].toUpperCase() + nome.slice(1)
  if (f.nas === null) return `${lui} è solo sul PC di casa: nel browser non si apre.`
  return f.web === false ? `${lui} è in un formato che il browser non legge.` : null
}

/** Dal telefono e dal portatile VLC riceve il video dal NAS: un file che sta solo sul PC non ci arriva. */
export const puoInVlc = (f: DaGuardare, schermo: 'qui' | 'vlc' | null) => schermo !== 'qui' || f.nas !== null

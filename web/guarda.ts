import { dopo, nomeEpisodi, type DaGuardare, type Dati, type DatiScheda, type Luogo, type Visione } from './api.ts'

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

type Riepilogo = NonNullable<DatiScheda['riepiloghi']>[number]
/** "Serie - 4x15 (S1) - Il ponte.mp4" -> "Il ponte" */
export const nomeSpeciale = (r: Riepilogo) => r.titolo ?? r.nome.replace(/\.\w+$/, '')
export const fileSpeciale = (r: Riepilogo): DaGuardare => ({
  ...(r.nas === undefined ? unFile(r) : { id: r.id, luogo: r.luogo, nas: r.nas, web: r.web }),
  ...(r.chiave !== undefined && { speciale: { id: r.id, chiave: r.chiave, nome: nomeSpeciale(r), dopo: r.episodio } }),
})
/** Aperto da qui conta: è il prossimo episodio, oppure uno speciale non ancora visto. */
export function siSegna(v: Visione, f: DaGuardare, episodio: number): boolean {
  return f.speciale ? !v.speciali?.[f.speciale.chiave]?.visto : v.stato !== 'completato' && episodio === v.episodio + 1
}
/** Secondi da cui riprendere, qualcuno prima di dove ci si era fermati. */
export function daDove(v: Visione, f: DaGuardare, episodio: number): number {
  if (!siSegna(v, f, episodio)) return 0
  const r = f.speciale ? v.speciali?.[f.speciale.chiave] : v.saltato ? v.saltato.ripresa : v.ripresa
  return r ? Math.max(0, r.secondi - 5) : 0
}
/** Gli speciali, per proporre quello dopo nel lettore. */
export const perLettore = (r: Riepilogo) => ({ id: r.id, dopo: r.episodio, stagione: r.stagione ?? null, web: r.nas != null && r.web !== false, nas: r.nas ?? null, chiave: r.chiave ?? '', nome: nomeSpeciale(r) })
export const numeroSpeciale = (r: { dopo: number }) => dopo(r.dopo)

/** Perché nel browser non si apre; null se si apre. */
export function percheNo(anime: Dati, f: DaGuardare, episodio: number): string | null {
  const nome = f.speciale ? `lo speciale ${f.speciale.nome}` : nomeEpisodi(anime, episodio)
  const lui = nome[0].toUpperCase() + nome.slice(1)
  if (f.nas === null) return `${lui} è solo sul PC di casa: nel browser non si apre.`
  return f.web === false ? `${lui} è in un formato che il browser non legge.` : null
}

/** Dal telefono e dal portatile VLC riceve il video dal NAS: un file che sta solo sul PC non ci arriva. */
export const puoInVlc = (f: DaGuardare, schermo: 'qui' | 'vlc' | null) => schermo !== 'qui' || f.nas !== null

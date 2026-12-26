import type { SpostamentoSerie } from './api.ts'

export interface Serie { animeId: number; titolo: string; righe: SpostamentoSerie[]; finiti: number; totale: number; fermi: number; inCorso: SpostamentoSerie | undefined }

/** Una voce per serie: prima quella che si sta spostando, poi quelle ferme, quelle in coda e infine le finite. */
export function perSerie(righe: SpostamentoSerie[]): Serie[] {
  const serie = new Map<number, SpostamentoSerie[]>()
  for (const r of righe) serie.set(r.animeId, [...(serie.get(r.animeId) ?? []), r])
  const posto = (s: Serie) => (s.inCorso ? 0 : s.fermi ? 1 : s.finiti < s.totale ? 2 : 3)
  return [...serie].map(([animeId, r]): Serie => ({
    animeId, titolo: r[0].titolo, righe: r.sort((a, b) => a.episodio - b.episodio), totale: r.length,
    finiti: r.filter((x) => x.fase === 'fatto').length, fermi: r.filter((x) => x.fermo).length, inCorso: r.find((x) => x.inCorso),
  })).sort((a, b) => posto(a) - posto(b))
}

export function riassunto(righe: SpostamentoSerie[]): string {
  const inCorso = righe.filter((r) => r.inCorso).length
  const fermi = righe.filter((r) => r.fermo).length
  const finiti = righe.filter((r) => r.fase === 'fatto' && !r.fermo).length
  const attesa = righe.length - inCorso - fermi - finiti
  return [
    inCorso && `${inCorso} in corso`, attesa && `${attesa} in attesa`,
    fermi && (fermi === 1 ? '1 fermo' : `${fermi} fermi`), finiti && (finiti === 1 ? '1 finito' : `${finiti} finiti`),
  ].filter(Boolean).join(', ') || 'Nessuno spostamento in corso'
}

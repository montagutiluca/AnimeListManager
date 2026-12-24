import { open } from 'node:fs/promises'
import type { Battuta, Contenitore } from './contenitore.ts'

/*
 * Sottotitoli letti dal video la prima volta che servono, e tenuti in memoria. Di solito l'indice del file dice dove sono e basta un attimo;
 * altrimenti si scorre tutto il video, cominciando dal punto che si sta guardando: chi guarda riceve intanto quelli già trovati.
 */
interface Lavoro { battute: Map<number, Battuta[]>; finito: boolean; errore: Error | null; fine: Promise<void> }
const TENUTI = 24
const INSIEME = 2
const ATTESA = 1500

export function creaSottotitoli() {
  const lavori = new Map<string, Lavoro>()
  let attivi = 0
  const coda: (() => void)[] = []
  const turno = async () => { if (attivi < INSIEME) attivi++; else await new Promise<void>((ok) => coda.push(ok)) }
  const lascia = () => { const altro = coda.shift(); if (altro) altro(); else attivi-- }

  function avvia(c: Contenitore, percorso: string, indici: number[], vicino: number): Lavoro {
    const l: Lavoro = { battute: new Map(indici.map((i) => [i, []])), finito: false, errore: null, fine: Promise.resolve() }
    l.fine = (async () => {
      await turno()
      try {
        const fh = await open(percorso)
        try { await c.battute(fh, indici, vicino, (i, b) => l.battute.get(i)!.push(b)) } finally { await fh.close() }
      } catch (e) { l.errore = e as Error } finally { l.finito = true; lascia() }
    })()
    return l
  }
  return {
    async chiedi(file: number, c: Contenitore, percorso: string, indice: number, vicino: number): Promise<{ completo: boolean; battute: Battuta[] }> {
      const solo = c.indicizzato(indice)
      const chiave = `${file}:${c.byte}:${solo ? indice : 'tutti'}`
      let l = lavori.get(chiave)
      lavori.delete(chiave)
      if (!l || (l.finito && l.errore)) l = avvia(c, percorso, solo ? [indice] : c.sottotitoli.filter((s) => s.testo && !c.indicizzato(s.indice)).map((s) => s.indice), vicino)
      lavori.set(chiave, l)
      for (const [k, x] of lavori) { if (lavori.size <= TENUTI) break; if (x.finito) lavori.delete(k) }
      let sveglia: NodeJS.Timeout | undefined
      await Promise.race([l.fine, new Promise<void>((ok) => { sveglia = setTimeout(ok, ATTESA) })])
      clearTimeout(sveglia)
      const trovate = l.battute.get(indice)!
      // Un file rovinato a metà: si tiene ciò che si è trovato.
      if (l.errore && !trovate.length) throw l.errore
      const battute = trovate.map((b) => [...b] as Battuta).sort((a, b) => a[0] - b[0])
      // Senza durata una battuta resta fino alla prossima, al massimo cinque secondi.
      battute.forEach((b, i) => { if (Number.isNaN(b[1])) b[1] = Math.min(battute[i + 1]?.[0] ?? Infinity, b[0] + 5) })
      return { completo: l.finito, battute: battute.map(([da, a, testo, alto]) => [Math.round(da * 1000) / 1000, Math.round(a * 1000) / 1000, testo, alto]) }
    },
  }
}

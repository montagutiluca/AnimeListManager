/** Un video fermo da tanto non occupa più il posto: chi l'ha lasciato aperto non blocca gli altri. */
const FERMO = 2 * 60_000

/** Video contemporanei degli ospiti: uno a testa, e un massimo in tutto. `chiave`: il collegamento che occupa il posto. */
export function creaPosti(massimo: () => number, ora = Date.now) {
  const presi = new Map<number, { chiave: string; il: number }>()
  return {
    /** Prende il posto, o conferma quello che ha. false: sono tutti occupati. */
    prendi(chi: number, chiave: string): boolean {
      const suo = presi.get(chi)
      if (suo?.chiave === chiave && ora() - suo.il <= FERMO) { suo.il = ora(); return true }
      for (const [k, p] of presi) if (ora() - p.il > FERMO) presi.delete(k)
      if (!presi.has(chi) && presi.size >= massimo()) return false
      presi.set(chi, { chiave, il: ora() })
      return true
    },
    lascia(chi: number, chiave: string) { if (presi.get(chi)?.chiave === chiave) presi.delete(chi) },
  }
}

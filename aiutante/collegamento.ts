import { randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { basename, dirname, extname, isAbsolute, normalize } from 'node:path'
import type { Disco, Luogo } from '../server/disco.ts'
import type { Comando, Risposta } from '../server/ponte.ts'
import { COMPAGNO, VIDEO } from '../server/nomi.ts'
import type { Segnala, Segui } from '../server/vlc.ts'

/*
 * L'aiutante chiede al NAS se c'è qualcosa da fare e risponde.
 * Esegue solo poche azioni, e solo dentro le due cartelle dei video: non si fida di ciò che riceve.
 */

export interface Opzioni {
  indirizzo: string
  gettone: string
  disco: Disco
  fine: AbortSignal
  /** Mostra una notifica di Windows. */
  avvisa?: (titolo: string, testo: string) => Promise<void>
  /** Cartella da tenere d'occhio per comunicare i file nuovi. */
  osserva?: string
  scrivi?: (testo: string) => void
}

export class Scollegato extends Error {}

const aspetta = (ms: number, fine: AbortSignal) => new Promise<void>((ok) => {
  const basta = () => { clearTimeout(t); fine.removeEventListener('abort', basta); ok() }
  const t = setTimeout(basta, ms)
  fine.addEventListener('abort', basta)
})

function controlla(p: unknown): string {
  if (typeof p !== 'string' || !p || p.length > 1000) throw new Error('Percorso non valido')
  const n = normalize(p)
  if (isAbsolute(n) || /^\.\.(?:[\\/]|$)/.test(n) || /[:*?"<>|\0]/.test(n)) throw new Error('Percorso fuori dalle cartelle dei video')
  return n
}

function controllaSegui(s: unknown): Segui | undefined {
  const { visione, episodio, inizio } = (s ?? {}) as Segui
  return Number.isInteger(visione) && Number.isInteger(episodio) && Number.isFinite(inizio) && inizio >= 0 ? { visione, episodio, inizio } : undefined
}

export async function esegui(disco: Disco, c: Comando, avvisa?: Opzioni['avvisa']): Promise<unknown> {
  if (c.tipo === 'avvisa') {
    if (!avvisa || typeof c.titolo !== 'string' || typeof c.testo !== 'string') throw new Error('Notifica non valida')
    await avvisa(c.titolo.slice(0, 200), c.testo.slice(0, 500))
    return null
  }
  if (c.luogo !== 'locale' && c.luogo !== 'archivio') throw new Error('Cartella sconosciuta')
  const luogo: Luogo = c.luogo
  if (c.tipo === 'leggi') return disco.leggi(luogo)
  const p = controlla(c.percorso)
  if (c.tipo === 'cartella') return disco.cartella(luogo, p)
  if (c.tipo === 'apri') {
    if (!VIDEO.test(p)) throw new Error('Non è un video')
    return { seguito: await disco.apri(luogo, p, c.come === 'cartella' ? 'cartella' : 'video', controllaSegui(c.segui)) }
  }
  if (c.tipo === 'sposta') {
    const a = controlla(c.a)
    // Solo cambi di nome: stessa cartella e stessa estensione.
    if (dirname(a) !== dirname(p) || extname(a).toLowerCase() !== extname(p).toLowerCase() || !basename(a)) throw new Error('Si può cambiare solo il nome')
    await disco.sposta(luogo, p, a)
    return null
  }
  // Da qui in poi si spostano file: solo video e ciò che li accompagna.
  if (!VIDEO.test(p) && !COMPAGNO.test(p)) throw new Error('Non è un video')
  const impronta = /^[0-9a-f]{64}$/.test(String(c.impronta)) ? c.impronta! : null
  if (c.tipo === 'copia') {
    const a = controlla(c.a)
    if (c.verso !== (luogo === 'locale' ? 'archivio' : 'locale')) throw new Error('Si copia solo tra PC e NAS')
    if (extname(a).toLowerCase() !== extname(p).toLowerCase()) throw new Error('L\'estensione non può cambiare')
    return disco.copia(luogo, p, c.verso, a)
  }
  if (c.tipo === 'concludi' && luogo === 'locale' && impronta) {
    await disco.concludi(luogo, p, impronta)
    return null
  }
  if (c.tipo === 'cestina' && luogo === 'locale' && Number.isInteger(c.byte) && Number.isInteger(c.modificato)) {
    await disco.cestina(p, { byte: c.byte!, modificato: c.modificato! })
    return null
  }
  throw new Error('Comando sconosciuto')
}

const creaChiama = ({ indirizzo, gettone, fine }: Pick<Opzioni, 'indirizzo' | 'gettone' | 'fine'>) =>
  async (metodo: string, rotta: string, corpo?: unknown) => {
    const r = await fetch(`${indirizzo}/api/aiutante/${rotta}`, {
      method: metodo,
      headers: { authorization: `Bearer ${gettone}`, ...(corpo !== undefined && { 'content-type': 'application/json' }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.any([fine, AbortSignal.timeout(60_000)]),
      // Il gettone non deve finire altrove.
      redirect: 'error',
    })
    if (r.status === 401) throw new Scollegato('Questo PC non è più collegato')
    if (!r.ok) throw new Error(`il NAS ha risposto ${r.status}`)
    return r.json()
  }

/** Manda all'app la posizione del video aperto in VLC. */
export const creaSegnala = (o: Pick<Opzioni, 'indirizzo' | 'gettone' | 'fine'>): Segnala => {
  const chiama = creaChiama(o)
  return (s) => chiama('POST', 'posizione', s)
}

export async function collega({ indirizzo, gettone, disco, fine, osserva, avvisa, scrivi = () => {} }: Opzioni): Promise<void> {
  const chiama = creaChiama({ indirizzo, gettone, fine })

  let mandato = ''
  let attivo = false
  let invio: Promise<void> = Promise.resolve()
  const mandaElenco = () => {
    invio = invio.then(async () => {
      if (!attivo) return
      const esito = await disco.leggi('locale').then((file) => ({ file }), (e: NodeJS.ErrnoException) => ({ errore: e.code ?? e.message }))
      const testo = JSON.stringify(esito)
      if (testo === mandato) return
      await chiama('PUT', 'elenco', esito)
      mandato = testo
    }).catch((e) => { if (!fine.aborted) scrivi(`Elenco non inviato: ${e.message}`) })
  }

  let attesa: NodeJS.Timeout | undefined
  const cambiata = () => { clearTimeout(attesa); attesa = setTimeout(mandaElenco, 5000) }
  let guardia: ReturnType<typeof watch> | undefined
  try {
    if (osserva) guardia = watch(osserva, { recursive: true }, cambiata).on('error', () => {})
  } catch { /* la cartella non c'è: resta il controllo periodico */ }
  const periodico = setInterval(mandaElenco, 10 * 60_000)

  // Uno alla volta, ma senza fermare l'ascolto. Le copie hanno una coda loro: intanto si può aprire un video.
  const code = { breve: Promise.resolve(), lunga: Promise.resolve() }
  const svolgi = (c: Comando) => {
    const quale = c.tipo === 'copia' || c.tipo === 'concludi' ? 'lunga' : 'breve'
    code[quale] = code[quale].then(async () => {
      const r: Risposta = await esegui(disco, c, avvisa).then((dati) => ({ id: c.id, dati }), (e) => ({
        id: c.id, errore: String(e.message).slice(0, 2000), ...((e.codice ?? e.code) !== undefined && { codice: e.codice ?? e.code }),
      }))
      await chiama('POST', 'risposta', r)
    }).catch((e) => { if (!fine.aborted) scrivi(`Risposta non inviata: ${e.message}`) })
  }

  const avvio = randomUUID()
  let pausa = 1000
  try {
    while (!fine.aborted) {
      try {
        // Il primo contatto dice se il gettone vale ancora e se il NAS c'è.
        if (!attivo) {
          attivo = true
          mandato = ''
          mandaElenco()
        }
        const { comandi } = await chiama('GET', `comandi?avvio=${avvio}`) as { comandi: Comando[] }
        if (pausa > 1000) scrivi('Collegato.')
        pausa = 1000
        comandi.forEach(svolgi)
      } catch (e) {
        if (fine.aborted) break
        if (e instanceof Scollegato) throw e
        attivo = false
        if (pausa === 1000) scrivi(`NAS non raggiungibile (${(e as Error).message}). Riprovo.`)
        pausa = Math.min(pausa * 2, 60_000)
        await aspetta(pausa, fine)
      }
    }
  } finally {
    guardia?.close()
    clearInterval(periodico)
    clearTimeout(attesa)
  }
}

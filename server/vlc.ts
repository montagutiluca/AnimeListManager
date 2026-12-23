import { randomBytes } from 'node:crypto'
import { createServer, type AddressInfo } from 'node:net'

/*
 * Segue un video aperto in VLC tramite il suo controllo locale:
 * risponde solo su questo computer, con una password casuale diversa ogni volta.
 */

/** Oltre questa parte del video l'episodio vale come visto: di solito qui comincia la sigla finale. */
export const SOGLIA = 0.9

export interface Segui { visione: number; episodio: number; inizio: number }
export interface Segnale { visione: number; episodio: number; secondi: number; durata: number }
export type Segnala = (s: Segnale) => Promise<unknown>

const portaLibera = () => new Promise<number>((ok, no) => {
  const s = createServer().once('error', no)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)) })
})

export async function preparaVlc(file: string, inizio: number) {
  const porta = await portaLibera()
  const parola = randomBytes(18).toString('base64url')
  return {
    porta, parola,
    argomenti: ['--extraintf=http', '--http-host=127.0.0.1', `--http-port=${porta}`, `--http-password=${parola}`,
      // Una finestra propria: in una già aperta queste opzioni non varrebbero.
      '--no-one-instance', '--no-one-instance-when-started-from-file',
      // Il punto di ripresa lo decide l'app: VLC non deve chiederlo di nuovo.
      '--qt-continue=0', file, ...(inizio > 0 ? [`:start-time=${Math.floor(inizio)}`] : [])],
  }
}

const aspetta = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms).unref() })

interface Stato { state?: string; time?: number; length?: number; information?: { category?: { meta?: { filename?: string } } } }

/** Finisce quando VLC si chiude, oppure appena l'episodio risulta visto: così un "Annulla" non viene rifatto. */
export async function seguiVlc(o: { porta: number; parola: string; nome: string; segui: Segui; segnala: Segnala; passo?: number; ogni?: number }): Promise<void> {
  const { passo = 5000, ogni = 10_000 } = o
  const testata = { authorization: `Basic ${Buffer.from(`:${o.parola}`).toString('base64')}` }
  let ultimo: Segnale | null = null
  let mandato = -1
  let quando = 0, vuoti = 0, oltre = 0, partito = false
  const manda = async () => {
    if (!ultimo) return false
    const s = ultimo
    try { await o.segnala(s) } catch { return false }
    mandato = s.secondi
    quando = Date.now()
    return true
  }
  for (;;) {
    await aspetta(passo)
    let s: Stato
    try {
      const r = await fetch(`http://127.0.0.1:${o.porta}/requests/status.json`, { headers: testata, signal: AbortSignal.timeout(4000), redirect: 'error' })
      if (!r.ok) throw new Error(`risposta ${r.status}`)
      s = await r.json() as Stato
      partito = true
      vuoti = 0
    } catch {
      if (++vuoti >= (partito ? 2 : 6)) break
      continue
    }
    const nome = s.information?.category?.meta?.filename
    // Nella stessa finestra può essere stato aperto un altro video.
    // Arrivato in fondo, VLC resta aperto ma fermo.
    if (s.state === 'stopped' && oltre && await manda()) return
    if (!s.time || !s.length || s.length <= 0 || (nome && nome.toLowerCase() !== o.nome.toLowerCase())) continue
    ultimo = { visione: o.segui.visione, episodio: o.segui.episodio, secondi: Math.min(s.time, s.length), durata: s.length }
    // Due letture di fila, per non contare un salto involontario.
    oltre = ultimo.secondi / ultimo.durata >= SOGLIA ? oltre + 1 : 0
    if (oltre >= 2 ? await manda() : false) return
    if (!oltre && Date.now() - quando >= ogni && ultimo.secondi !== mandato) await manda()
  }
  for (let i = 0; ultimo && (ultimo as Segnale).secondi !== mandato && i < 4; i++) {
    if (await manda()) return
    await aspetta(passo * 2)
  }
}

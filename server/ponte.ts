import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { sep } from 'node:path'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { discoDiretto, inLettura, RADICI_PC, type Disco, type Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'
import type { Copia } from './trasferimento.ts'
import type { Segnale, Segui } from './vlc.ts'

/*
 * Collegamento con l'aiutante sul PC, quando l'app sta sul NAS.
 * È sempre il PC a chiamare: tiene aperta una richiesta e riceve i comandi nella risposta.
 * Così sul PC non si apre nessuna porta.
 */

export interface Comando { id: number; tipo: 'leggi' | 'cartella' | 'sposta' | 'apri' | 'avvisa' | 'copia' | 'concludi' | 'cestina'; luogo?: Luogo; verso?: Luogo; impronta?: string; byte?: number; modificato?: number; titolo?: string; testo?: string; percorso?: string; a?: string; come?: 'video' | 'cartella'; segui?: Segui }
export interface Risposta { id: number; dati?: unknown; errore?: string; codice?: string | number }

const ATTESA = 25_000
const VALIDITA = 10 * 60_000
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const uguali = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))
/** Il PC scrive i percorsi con "\", il NAS con "/". */
const daPc = (p: string) => (sep === '/' ? p.replaceAll('\\', '/') : p)

export const PC_ASSENTE = 'PC spento o aiutante chiuso'

export type Ponte = ReturnType<typeof creaPonte>

export function creaPonte(percorso: string) {
  let socio: { impronta: string; nome: string } | null = existsSync(percorso) ? JSON.parse(readFileSync(percorso, 'utf8')) : null
  let invito: { codice: string; fino: number; errori: number } | null = null
  // Mai da zero: dopo un riavvio la risposta a un comando vecchio non deve valere per uno nuovo.
  let numero = Date.now()
  let avvio = ''
  let visto = 0
  let consegna: ((c: Comando[]) => void) | null = null
  let daConsegnare: Comando[] = []
  const attese = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>()

  const collegato = () => socio !== null && (consegna !== null || Date.now() - visto < 10_000)
  const manda = () => {
    if (!consegna || !daConsegnare.length) return
    const c = consegna
    consegna = null
    c(daConsegnare.splice(0))
  }

  function chiedi<T>(c: Omit<Comando, 'id'>, secondi = 15): Promise<T> {
    if (!collegato()) return Promise.reject(new ErroreDati(socio ? `${PC_ASSENTE}: per questa azione serve il PC acceso` : 'Prima collega il PC da Impostazioni', 503))
    const id = ++numero
    return new Promise<T>((ok, no) => {
      const t = setTimeout(() => {
        attese.delete(id)
        const mai = daConsegnare.some((x) => x.id === id)
        daConsegnare = daConsegnare.filter((x) => x.id !== id)
        // Se il comando è partito non si sa se il PC lo ha eseguito.
        no(Object.assign(new ErroreDati('Il PC non risponde', 504), mai ? {} : { code: 'INCERTO' }))
      }, secondi * 1000)
      attese.set(id, { ok: (v) => { clearTimeout(t); ok(v as T) }, no: (e) => { clearTimeout(t); no(e) } })
      daConsegnare.push({ ...c, id })
      manda()
    })
  }

  /** Il NAS legge da sé il proprio archivio; tutto il resto passa dal PC. */
  function disco(archivio: string, altre: Record<string, string> = {}, scrivi: string[] = []): Disco {
    const qui = discoDiretto({ locale: '', archivio }, undefined, undefined, undefined, altre, scrivi)
    return {
      percorsi: RADICI_PC,
      altre: qui.altre,
      scrivibili: qui.scrivibili,
      diretto: (l, p) => (l === 'archivio' ? qui.diretto(l, p) : null),
      leggi: async (l, altra) => l === 'archivio' ? qui.leggi(l, altra)
        : (await chiedi<string[]>({ tipo: 'leggi', luogo: l }, 60).catch((e) => { throw collegato() ? e : new Error(PC_ASSENTE) })).map(daPc),
      cartella: (l, p) => l === 'archivio' ? qui.cartella(l, p) : chiedi({ tipo: 'cartella', luogo: l, percorso: p }),
      sposta: (l, da, a) => l === 'archivio' ? qui.sposta(l, da, a) : chiedi({ tipo: 'sposta', luogo: l, percorso: da, a }, 30),
      togliVuota: (p) => qui.togliVuota!(p),
      // Un aiutante non aggiornato apre il video, ma non lo segue.
      apri: async (l, p, come, segui) => (await chiedi<{ seguito?: boolean } | null>({ tipo: 'apri', luogo: l, percorso: p, come, segui }))?.seguito === true,
      // Copie lunghe: un film può richiedere parecchi minuti.
      copia: (l, da, verso, a) => inLettura(da) || inLettura(a) ? Promise.reject(new ErroreDati('Film e telefilm sono in sola lettura', 403)) : chiedi<Copia>({ tipo: 'copia', luogo: l, percorso: da, verso, a }, 45 * 60),
      concludi: (l, a, impronta) => l === 'archivio' ? qui.concludi(l, a, impronta) : chiedi({ tipo: 'concludi', luogo: l, percorso: a, impronta }, 15 * 60),
      cestina: (p, { byte, modificato }) => chiedi({ tipo: 'cestina', luogo: 'locale', percorso: p, byte, modificato }, 120),
      elimina: (p, impronta) => qui.elimina(p, impronta),
    }
  }

  function rotte(app: FastifyInstance, ricevi: (luogo: Luogo, esito: { file?: string[]; errore?: string }) => Promise<void>, segnala: (s: Segnale) => void) {
    const autentica = (req: FastifyRequest) => {
      const gettone = /^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization ?? '')?.[1]
      if (!socio || !gettone || !uguali(sha(gettone), socio.impronta)) throw new ErroreDati('Questo PC non è più collegato', 401)
      visto = Date.now()
    }

    app.get('/api/aiutante', async () => ({ serve: true, nome: socio?.nome ?? null, collegato: collegato() }))

    app.post('/api/aiutante/codice', async () => {
      invito = { codice: randomBytes(4).toString('hex'), fino: Date.now() + VALIDITA, errori: 0 }
      return { codice: invito.codice }
    })

    app.delete('/api/aiutante', async () => {
      socio = null
      rmSync(percorso, { force: true })
      for (const a of attese.values()) a.no(new ErroreDati('PC scollegato', 503))
      attese.clear()
      daConsegnare = []
      consegna?.([])
      consegna = null
      return { ok: true }
    })

    app.post<{ Body: { codice: string; nome: string } }>('/api/aiutante/collega', {
      bodyLimit: 4096,
      schema: {
        body: { type: 'object', required: ['codice', 'nome'], properties: { codice: { type: 'string', maxLength: 40 }, nome: { type: 'string', minLength: 1, maxLength: 60 } } },
      },
    }, async (r) => {
      if (!invito || invito.fino < Date.now() || invito.errori >= 5) throw new ErroreDati('Codice scaduto: creane uno nuovo da Impostazioni', 403)
      if (!uguali(r.body.codice.trim().toLowerCase(), invito.codice)) {
        invito.errori++
        throw new ErroreDati('Codice sbagliato', 403)
      }
      invito = null
      const gettone = randomBytes(32).toString('base64url')
      socio = { impronta: sha(gettone), nome: r.body.nome }
      writeFileSync(`${percorso}.nuovo`, JSON.stringify(socio), { mode: 0o600 })
      renameSync(`${percorso}.nuovo`, percorso)
      return { gettone }
    })

    app.get<{ Querystring: { avvio?: string } }>('/api/aiutante/comandi', async (req, rep) => {
      autentica(req)
      const nuovo = String(req.query.avvio ?? '').slice(0, 60)
      if (nuovo !== avvio) {
        // L'aiutante è ripartito: ai comandi già consegnati non risponderà più nessuno.
        avvio = nuovo
        for (const [id, a] of attese) {
          if (daConsegnare.some((c) => c.id === id)) continue
          attese.delete(id)
          a.no(Object.assign(new ErroreDati('L\'aiutante si è riavviato', 504), { code: 'INCERTO' }))
        }
      }
      consegna?.([])
      const comandi = await new Promise<Comando[]>((ok) => {
        const fine = (c: Comando[]) => { clearTimeout(t); if (consegna === fine) consegna = null; ok(c) }
        const t = setTimeout(() => fine([]), ATTESA)
        consegna = fine
        rep.raw.once('close', () => fine([]))
        manda()
      })
      visto = Date.now()
      return { comandi }
    })

    app.post<{ Body: Risposta }>('/api/aiutante/risposta', {
      schema: {
        body: {
          type: 'object', required: ['id'],
          properties: { id: { type: 'integer' }, dati: {}, errore: { type: 'string', maxLength: 2000 }, codice: { type: ['string', 'integer'] } },
        },
      },
    }, async (req) => {
      autentica(req)
      const { id, dati, errore, codice } = req.body
      const a = attese.get(id)
      attese.delete(id)
      if (errore === undefined) a?.ok(dati)
      else a?.no(Object.assign(new ErroreDati(errore, typeof codice === 'number' ? codice : 500), typeof codice === 'string' ? { code: codice } : {}))
      return { ok: true }
    })

    const numero = { type: 'number', minimum: 0, maximum: 1e9 } as const
    app.post<{ Body: Segnale }>('/api/aiutante/posizione', {
      bodyLimit: 4096,
      schema: {
        body: { type: 'object', required: ['visione', 'episodio', 'secondi', 'durata'], properties: { visione: { type: 'integer' }, episodio: { type: 'integer' }, secondi: numero, durata: numero } },
      },
    }, async (req) => {
      autentica(req)
      segnala(req.body)
      return { ok: true }
    })

    app.put<{ Body: { file?: string[]; errore?: string } }>('/api/aiutante/elenco', {
      schema: {
        body: { type: 'object', properties: { file: { type: 'array', maxItems: 200_000, items: { type: 'string', maxLength: 1000 } }, errore: { type: 'string', maxLength: 500 } } },
      },
    }, async (req) => {
      autentica(req)
      await ricevi('locale', { errore: req.body.errore, file: req.body.file?.map(daPc) })
      return { ok: true }
    })
  }

  return { disco, rotte, collegato, avvisa: (titolo: string, testo: string) => chiedi<null>({ tipo: 'avvisa', titolo, testo }), /** Rotte che l'aiutante usa senza la password, con il proprio gettone. */ libere: new Set(['collega', 'comandi', 'risposta', 'elenco', 'posizione'].map((r) => `/api/aiutante/${r}`)) }
}

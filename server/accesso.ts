import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { pulisciOspiti, rotteInviti, type Persona } from './inviti.ts'

/*
 * Password e sessioni, per quando l'app è raggiungibile da altri dispositivi.
 * Stanno in un file a parte: le copie del database non contengono la password, nemmeno cifrata.
 */

interface Sessione { impronta: string; usata: number }
/**
 * `sessioni` sono solo dell'amministratore. Quelle degli ospiti stanno a parte perché la versione 1.0,
 * che non conosce i ruoli, darebbe accesso completo a chiunque trovi in `sessioni`.
 */
export interface Archivio { sale: string; impronta: string; sessioni: Sessione[]; ospiti?: { sessioni: (Sessione & { chi: string })[]; persone: Record<string, Persona> } }

declare module 'fastify' {
  interface FastifyRequest {
    ospite: number | null
    /** Per gli ospiti: chiama `chiudi` appena la loro sessione finisce. Restituisce come smettere. */
    finche(chiudi: () => void): () => void
  }
}

const GIORNO = 86_400_000
const DURATA = 90 * GIORNO
const TENTATIVI = 5
const PAUSA = 15 * 60_000
/** Prove da fuori sulla password dell'amministratore, da qualunque indirizzo: poi una al minuto, finché non passa un'ora tranquilla. */
const DA_FUORI = 30
const COOKIE = 'alm'

export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const uguali = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))

let coda: Promise<unknown> = Promise.resolve()
/** Un calcolo alla volta: molte prove insieme non devono occupare il processore del NAS. */
export function cifra(password: string, sale: string): Promise<string> {
  const p = coda.then(() => new Promise<string>((ok, no) =>
    scrypt(password.normalize('NFC'), sale, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k.toString('hex'))))))
  coda = p.catch(() => {})
  return p
}

/** L'ospite che sta chiedendo, preso dalla sessione. */
export function ospiteDi(req: FastifyRequest): number {
  if (req.ospite === null) throw new ErroreDati('Questa parte è solo per gli ospiti', 403)
  return req.ospite
}

export interface Accesso { percorso: string; codice: string }

/** Prepara l'accesso; finché non c'è una password, il codice per crearla si legge solo nel registro del programma. */
export function apriAccesso(percorso: string): Accesso {
  const codice = randomBytes(5).toString('hex')
  if (!existsSync(percorso)) console.log(`Primo accesso. Codice per creare la password: ${codice}`)
  return { percorso, codice }
}

export function proteggi(app: FastifyInstance, accesso: Accesso | undefined, libere: Set<string>, db: DB, ospiti = false) {
  app.decorateRequest('ospite', null)
  app.decorateRequest('finche', () => () => {})
  if (!accesso) {
    app.get('/api/accesso', async () => ({ attivo: false, impostata: false, dentro: true, ruolo: 'admin', ospiti: false }))
    app.get('/api/ospiti', async () => ({ attivi: false, persone: [] }))
    return { amicoEliminato: () => {} }
  }
  const { percorso, codice } = accesso
  let dati: Archivio | null = existsSync(percorso) ? JSON.parse(readFileSync(percorso, 'utf8')) : null
  const salva = () => {
    writeFileSync(`${percorso}.nuovo`, JSON.stringify(dati), { mode: 0o600 })
    renameSync(`${percorso}.nuovo`, percorso)
  }

  const improntaDi = (req: FastifyRequest) => {
    const gettone = req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([n]) => n === COOKIE)?.[1]
    return gettone && sha(gettone)
  }
  const sessione = (impronta: string | undefined) => {
    if (!impronta || !dati) return undefined
    const valida = (s: Sessione) => s.impronta === impronta && Date.now() - s.usata < DURATA
    const s = dati.sessioni.find(valida)
    if (s) return { s, ospite: null }
    const o = ospiti ? dati.ospiti?.sessioni.find(valida) : undefined
    // Eliminato l'amico, finisce anche il suo accesso.
    const amico = o && db.prepare('SELECT amico_id AS id FROM ospite_chiave WHERE chiave = ?').get(o.chi) as { id: number } | undefined
    return o && amico ? { s: o, ospite: amico.id } : undefined
  }
  const biscotto = (req: FastifyRequest, rep: FastifyReply, valore: string, durata: number) =>
    rep.header('Set-Cookie', `${COOKIE}=${valore}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${durata}${req.protocol === 'https' ? '; Secure' : ''}`)
  const entra = (req: FastifyRequest, rep: FastifyReply, chi?: string) => {
    const gettone = randomBytes(32).toString('base64url')
    const ora = Date.now(), s = { impronta: sha(gettone), usata: ora }
    const vive = <T extends Sessione>(l: T[]) => l.filter((x) => ora - x.usata < DURATA)
    if (chi === undefined) dati!.sessioni = [...vive(dati!.sessioni), s].slice(-50)
    else {
      const o = dati!.ospiti!, sue = o.sessioni.filter((x) => x.chi === chi)
      o.sessioni = [...vive(o.sessioni.filter((x) => x.chi !== chi)), ...[...vive(sue), { ...s, chi }].slice(-10)]
    }
    salva()
    biscotto(req, rep, gettone, DURATA / 1000)
  }

  const errori = new Map<string, { n: number; fino: number }>()
  /** Conta la prova prima di controllarla: così tante richieste insieme non superano il limite. */
  const prova = (chi: string) => {
    const ora = Date.now()
    for (const [k, e] of errori) if (e.fino < ora) errori.delete(k)
    const e = errori.get(chi) ?? { n: 0, fino: 0 }
    if (e.n >= TENTATIVI) throw new ErroreDati(`Troppi tentativi. Riprova tra ${Math.ceil((e.fino - ora) / 60_000)} minuti`, 429)
    errori.set(chi, { n: e.n + 1, fino: ora + PAUSA })
  }
  /** Toglie solo la prova riuscita: chi ha una password propria non azzera gli errori fatti provando quella di altri. */
  const riuscita = (chi: string) => { const e = errori.get(chi); if (e) e.n-- }

  const daFuori = { n: 0, ultima: 0 }
  /** Chi cambia indirizzo a ogni prova aggira il limite sopra. In casa non vale: l'amministratore deve poter entrare anche durante un attacco. */
  const provaDaFuori = () => {
    const passati = Date.now() - daFuori.ultima
    if (passati > 60 * 60_000) daFuori.n = 0
    if (daFuori.n >= DA_FUORI && passati < 60_000) throw new ErroreDati('Troppi tentativi da fuori casa. Riprova tra un minuto', 429)
    daFuori.n++
    daFuori.ultima = Date.now()
  }

  /** Video in corso degli ospiti: vanno chiusi quando la sessione finisce, non alla richiesta successiva. */
  const inCorso = new Set<{ impronta: string; chiudi: () => void }>()
  const ricontrolla = () => { for (const v of [...inCorso]) if (!sessione(v.impronta)) v.chiudi() }
  const imposta = async (password: string) => {
    const sale = randomBytes(16).toString('hex')
    return { sale, impronta: await cifra(password, sale) }
  }
  const giusta = async (password: string) => uguali(await cifra(password, dati!.sale), dati!.impronta)

  // Si guarda la rotta riconosciuta e non l'indirizzo scritto: "/%61pi/lista" arriva comunque a /api/lista.
  const aperte = new Set(['/api/accesso', '/api/accesso/ospite', '/api/accesso/invito', '/api/accesso/invito/usa'])
  app.addHook('onRequest', async (req, rep) => {
    const rotta = req.routeOptions.url
    if (rotta === undefined || !rotta.startsWith('/api/')) return
    const impronta = improntaDi(req)
    const chi = sessione(impronta)
    req.ospite = chi?.ospite ?? null
    if (req.ospite !== null) req.finche = (chiudi) => {
      const v = { impronta: impronta!, chiudi }
      inCorso.add(v)
      return () => { inCorso.delete(v) }
    }
    if (aperte.has(rotta) || libere.has(rotta)) return
    if (!chi) return rep.code(401).send({ errore: 'Serve la password' })
    // Tutto è dell'amministratore, salvo ciò che sta sotto /api/ospite/: una rotta nuova nasce chiusa agli ospiti.
    if (req.ospite !== null && !rotta.startsWith('/api/ospite/') && rotta !== '/api/accesso/esci') return rep.code(403).send({ errore: 'Questa parte è solo per l\'amministratore' })
    if (Date.now() - chi.s.usata > GIORNO) { chi.s.usata = Date.now(); salva() }
  })

  app.get('/api/accesso', async (req) => {
    const chi = sessione(improntaDi(req))
    return { attivo: true, impostata: dati !== null, dentro: chi !== undefined, ruolo: !chi ? null : chi.ospite === null ? 'admin' : 'ospite', ospiti }
  })

  const password = { type: 'string', minLength: 1, maxLength: 200 } as const
  const nuova = { ...password, minLength: 10 } as const

  app.post<{ Body: { password: string; codice?: string } }>('/api/accesso', {
    bodyLimit: 4096,
    schema: { body: { type: 'object', required: ['password'], properties: { password, codice: { type: 'string', maxLength: 40 } } } },
  }, async (req, rep) => {
    prova(`admin ${req.ip}`)
    if (req.protocol === 'https') provaDaFuori()
    if (dati) {
      if (!await giusta(req.body.password)) throw new ErroreDati('Password sbagliata', 403)
    } else {
      if (!uguali(req.body.codice?.trim().toLowerCase() ?? '', codice)) throw new ErroreDati('Codice sbagliato: lo trovi nel registro del contenitore', 403)
      if (req.body.password.length < 10) throw new ErroreDati('La password deve avere almeno 10 caratteri')
      const fatta = await imposta(req.body.password)
      if (dati) throw new ErroreDati('La password è già stata creata', 409)
      dati = { ...fatta, sessioni: [] }
    }
    errori.delete(`admin ${req.ip}`)
    if (req.protocol === 'https') daFuori.n = 0
    entra(req, rep)
    return { ok: true }
  })

  app.put<{ Body: { attuale: string; nuova: string } }>('/api/accesso/password', {
    bodyLimit: 4096,
    schema: { body: { type: 'object', required: ['attuale', 'nuova'], properties: { attuale: password, nuova } } },
  }, async (req, rep) => {
    prova(`admin ${req.ip}`)
    if (!await giusta(req.body.attuale)) throw new ErroreDati('La password attuale non è giusta', 403)
    errori.delete(`admin ${req.ip}`)
    const fatta = await imposta(req.body.nuova)
    // Gli altri dispositivi dell'amministratore devono rientrare; gli ospiti hanno la loro password.
    dati = { ...dati!, ...fatta, sessioni: [] }
    entra(req, rep)
    return { ok: true }
  })

  app.post('/api/accesso/esci', async (req, rep) => {
    const chi = sessione(improntaDi(req))
    dati!.sessioni = dati!.sessioni.filter((x) => x !== chi?.s)
    if (dati!.ospiti) dati!.ospiti.sessioni = dati!.ospiti.sessioni.filter((x) => x !== chi?.s)
    salva()
    ricontrolla()
    biscotto(req, rep, '', 0)
    return { ok: true }
  })

  rotteInviti(app, db, { dati: () => dati, salva, prova, riuscita, entra, ricontrolla }, ospiti)

  return {
    amicoEliminato() {
      if (!dati?.ospiti) return
      pulisciOspiti(db, dati)
      salva()
      ricontrolla()
    },
  }
}

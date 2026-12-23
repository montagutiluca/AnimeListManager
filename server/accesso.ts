import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { ErroreDati } from './errori.ts'

/*
 * Password e sessioni, per quando l'app è raggiungibile da altri dispositivi.
 * Stanno in un file a parte: le copie del database non contengono la password, nemmeno cifrata.
 */

interface Archivio { sale: string; impronta: string; sessioni: { impronta: string; usata: number }[] }

const GIORNO = 86_400_000
const DURATA = 90 * GIORNO
const TENTATIVI = 5
const PAUSA = 15 * 60_000
const COOKIE = 'alm'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const uguali = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))

let coda: Promise<unknown> = Promise.resolve()
/** Un calcolo alla volta: molte prove insieme non devono occupare il processore del NAS. */
function cifra(password: string, sale: string): Promise<string> {
  const p = coda.then(() => new Promise<string>((ok, no) =>
    scrypt(password.normalize('NFC'), sale, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k.toString('hex'))))))
  coda = p.catch(() => {})
  return p
}

export interface Accesso { percorso: string; codice: string }

/** Prepara l'accesso; finché non c'è una password, il codice per crearla si legge solo nel registro del programma. */
export function apriAccesso(percorso: string): Accesso {
  const codice = randomBytes(5).toString('hex')
  if (!existsSync(percorso)) console.log(`Primo accesso. Codice per creare la password: ${codice}`)
  return { percorso, codice }
}

export function proteggi(app: FastifyInstance, accesso: Accesso | undefined, libere = new Set<string>()) {
  if (!accesso) {
    app.get('/api/accesso', async () => ({ attivo: false, impostata: false, dentro: true }))
    return
  }
  const { percorso, codice } = accesso
  let dati: Archivio | null = existsSync(percorso) ? JSON.parse(readFileSync(percorso, 'utf8')) : null
  const salva = () => {
    writeFileSync(`${percorso}.nuovo`, JSON.stringify(dati), { mode: 0o600 })
    renameSync(`${percorso}.nuovo`, percorso)
  }

  const sessione = (req: FastifyRequest) => {
    const gettone = req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([n]) => n === COOKIE)?.[1]
    if (!gettone || !dati) return undefined
    const impronta = sha(gettone)
    const s = dati.sessioni.find((s) => s.impronta === impronta)
    return s && Date.now() - s.usata < DURATA ? s : undefined
  }
  const biscotto = (req: FastifyRequest, rep: FastifyReply, valore: string, durata: number) =>
    rep.header('Set-Cookie', `${COOKIE}=${valore}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${durata}${req.protocol === 'https' ? '; Secure' : ''}`)
  const entra = (req: FastifyRequest, rep: FastifyReply) => {
    const gettone = randomBytes(32).toString('base64url')
    const ora = Date.now()
    dati!.sessioni = [...dati!.sessioni.filter((s) => ora - s.usata < DURATA), { impronta: sha(gettone), usata: ora }].slice(-50)
    salva()
    biscotto(req, rep, gettone, DURATA / 1000)
  }

  const errori = new Map<string, { n: number; fino: number }>()
  /** Conta la prova prima di controllarla: così tante richieste insieme non superano il limite. */
  const prova = (ip: string) => {
    const ora = Date.now()
    for (const [k, e] of errori) if (e.fino < ora) errori.delete(k)
    const e = errori.get(ip) ?? { n: 0, fino: 0 }
    if (e.n >= TENTATIVI) throw new ErroreDati(`Troppi tentativi. Riprova tra ${Math.ceil((e.fino - ora) / 60_000)} minuti`, 429)
    errori.set(ip, { n: e.n + 1, fino: ora + PAUSA })
  }
  const imposta = async (password: string) => {
    const sale = randomBytes(16).toString('hex')
    return { sale, impronta: await cifra(password, sale), sessioni: [] }
  }
  const giusta = async (password: string) => uguali(await cifra(password, dati!.sale), dati!.impronta)

  // Si guarda la rotta riconosciuta e non l'indirizzo scritto: "/%61pi/lista" arriva comunque a /api/lista.
  app.addHook('onRequest', async (req, rep) => {
    const rotta = req.routeOptions.url
    if (rotta === undefined || !rotta.startsWith('/api/') || rotta === '/api/accesso' || libere.has(rotta)) return
    const s = sessione(req)
    if (!s) return rep.code(401).send({ errore: 'Serve la password' })
    if (Date.now() - s.usata > GIORNO) { s.usata = Date.now(); salva() }
  })

  app.get('/api/accesso', async (req) => ({ attivo: true, impostata: dati !== null, dentro: sessione(req) !== undefined }))

  const password = { type: 'string', minLength: 1, maxLength: 200 } as const
  const nuova = { ...password, minLength: 10 } as const

  app.post<{ Body: { password: string; codice?: string } }>('/api/accesso', {
    bodyLimit: 4096,
    schema: { body: { type: 'object', required: ['password'], properties: { password, codice: { type: 'string', maxLength: 40 } } } },
  }, async (req, rep) => {
    prova(req.ip)
    if (dati) {
      if (!await giusta(req.body.password)) throw new ErroreDati('Password sbagliata', 403)
    } else {
      if (!uguali(req.body.codice?.trim().toLowerCase() ?? '', codice)) throw new ErroreDati('Codice sbagliato: lo trovi nel registro del contenitore', 403)
      if (req.body.password.length < 10) throw new ErroreDati('La password deve avere almeno 10 caratteri')
      const fatta = await imposta(req.body.password)
      if (dati) throw new ErroreDati('La password è già stata creata', 409)
      dati = fatta
    }
    errori.delete(req.ip)
    entra(req, rep)
    return { ok: true }
  })

  app.put<{ Body: { attuale: string; nuova: string } }>('/api/accesso/password', {
    bodyLimit: 4096,
    schema: { body: { type: 'object', required: ['attuale', 'nuova'], properties: { attuale: password, nuova } } },
  }, async (req, rep) => {
    prova(req.ip)
    if (!await giusta(req.body.attuale)) throw new ErroreDati('La password attuale non è giusta', 403)
    errori.delete(req.ip)
    // Gli altri dispositivi devono rientrare.
    dati = await imposta(req.body.nuova)
    entra(req, rep)
    return { ok: true }
  })

  app.post('/api/accesso/esci', async (req, rep) => {
    const s = sessione(req)
    dati!.sessioni = dati!.sessioni.filter((x) => x !== s)
    salva()
    biscotto(req, rep, '', 0)
    return { ok: true }
  })
}

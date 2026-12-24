import { randomBytes } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { cifra, sha, uguali, type Archivio } from './accesso.ts'
import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'

/*
 * Accesso degli amici: invito, password scelta da loro, blocco.
 * Le credenziali sono legate a una chiave casuale e non al numero dell'amico: SQLite può ridare a un nuovo amico
 * il numero di uno eliminato, che erediterebbe così il suo accesso.
 */

export interface Persona { sale?: string; impronta?: string; invito?: { impronta: string; fino: number }; bloccato?: boolean; ultimo?: number }
export type StatoOspite = 'no' | 'invito' | 'scaduto' | 'attivo' | 'bloccato'

const DURATA_INVITO = 7 * 86_400_000
const PROVE_PER_NOME = 10
const PAUSA_NOME = 60_000
const ORA = 3_600_000
const SBAGLIATI = 'Nome o password non corretti'
const SCADUTO = 'Questo invito è scaduto o è già stato usato. Chiedine uno nuovo a chi te lo ha mandato'

const chiaro = (nome: string) => nome.normalize('NFC').trim().toLocaleLowerCase('it')

/** Ciò che l'accesso mette a disposizione: il file delle password è uno solo e lo scrive lui. */
export interface Porta {
  dati: () => Archivio | null
  salva: () => void
  prova: (chiave: string) => void
  riuscita: (chiave: string) => void
  entra: (req: FastifyRequest, rep: FastifyReply, chi: string) => void
  /** Chiude i video di chi non ha più una sessione valida. */
  ricontrolla: () => void
}

export function rotteInviti(app: FastifyInstance, db: DB, porta: Porta, attivi: boolean) {
  const chiaveDi = (id: number) => (db.prepare('SELECT chiave FROM ospite_chiave WHERE amico_id = ?').get(id) as { chiave: string } | undefined)?.chiave
  const nomeDi = (chiave: string) => (db.prepare('SELECT a.nome FROM ospite_chiave c JOIN amico a ON a.id = c.amico_id WHERE c.chiave = ?').get(chiave) as { nome: string } | undefined)?.nome
  const ospiti = () => porta.dati()!.ospiti ??= { sessioni: [], persone: {} }
  const fuori = (chiave: string) => { ospiti().sessioni = ospiti().sessioni.filter((s) => s.chi !== chiave) }
  const valido = (p: Persona | undefined) => p?.invito !== undefined && p.invito.fino > Date.now()

  const params = { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } as const
  const password = { type: 'string', minLength: 1, maxLength: 200 } as const
  const gettone = { type: 'string', pattern: '^[\\w-]{43}$' } as const
  type Id = { Params: { id: number } }

  // ---------- Amministratore ----------
  app.get('/api/ospiti', async () => {
    if (!attivi) return { attivi, persone: [] }
    const persone = ospiti().persone
    return { attivi, persone: (db.prepare('SELECT a.id, c.chiave FROM amico a LEFT JOIN ospite_chiave c ON c.amico_id = a.id').all() as { id: number; chiave: string | null }[]).map(({ id, chiave }) => {
      const p = chiave === null ? undefined : persone[chiave]
      const stato: StatoOspite = !p ? 'no' : valido(p) && (p.bloccato || !p.impronta) ? 'invito' : p.bloccato ? 'bloccato' : p.impronta ? 'attivo' : p.invito ? 'scaduto' : 'no'
      const usate = ospiti().sessioni.filter((s) => s.chi === chiave).map((s) => s.usata)
      return { id, stato, invitoFino: valido(p) ? p!.invito!.fino : null, ultimo: p?.ultimo ? Math.max(p.ultimo, ...usate) : null }
    }) }
  })

  app.post<Id>('/api/ospiti/:id/invito', { schema: { params } }, async (r) => {
    if (!attivi) throw new ErroreDati('Gli accessi per gli amici non sono attivi', 409)
    if (!db.prepare('SELECT 1 FROM amico WHERE id = ?').get(r.params.id)) throw new ErroreDati('Amico non trovato', 404)
    let chiave = chiaveDi(r.params.id)
    if (!chiave) {
      chiave = randomBytes(12).toString('hex')
      db.prepare('INSERT INTO ospite_chiave VALUES (?, ?)').run(r.params.id, chiave)
    }
    const segreto = randomBytes(32).toString('base64url')
    const fino = Date.now() + DURATA_INVITO
    ospiti().persone[chiave] = { ...ospiti().persone[chiave], invito: { impronta: sha(segreto), fino } }
    porta.salva()
    return { gettone: segreto, fino }
  })

  app.put<Id & { Body: { bloccato: boolean } }>('/api/ospiti/:id/blocco', {
    schema: { params, body: { type: 'object', required: ['bloccato'], properties: { bloccato: { type: 'boolean' } } } },
  }, async (r) => {
    const chiave = attivi ? chiaveDi(r.params.id) : undefined
    const p = chiave && ospiti().persone[chiave]
    if (!p) throw new ErroreDati('Questo amico non ha un accesso', 409)
    if (r.body.bloccato) { p.bloccato = true; delete p.invito; fuori(chiave) } else delete p.bloccato
    porta.salva()
    porta.ricontrolla()
    return { ok: true }
  })

  if (!attivi) return

  // ---------- Chi non è ancora entrato ----------
  const nomi = new Map<string, { n: number; ultima: number }>()
  /** Rallenta chi prova molte password sullo stesso nome cambiando indirizzo. Vale anche per i nomi che non esistono. */
  const provaNome = (nome: string) => {
    const ora = Date.now()
    for (const [k, e] of nomi) if (ora - e.ultima > ORA) nomi.delete(k)
    const e = nomi.get(nome) ?? { n: 0, ultima: 0 }
    if (e.n >= PROVE_PER_NOME && ora - e.ultima < PAUSA_NOME) throw new ErroreDati('Troppi tentativi. Riprova tra un minuto', 429)
    nomi.set(nome, { n: e.n + 1, ultima: ora })
  }

  app.post<{ Body: { nome: string; password: string } }>('/api/accesso/ospite', {
    bodyLimit: 4096,
    schema: { body: { type: 'object', required: ['nome', 'password'], properties: { nome: { type: 'string', minLength: 1, maxLength: 100 }, password } } },
  }, async (req, rep) => {
    const nome = chiaro(req.body.nome)
    porta.prova(`ospite ${req.ip}`)
    provaNome(nome)
    const trovati = (db.prepare('SELECT a.nome, c.chiave FROM amico a JOIN ospite_chiave c ON c.amico_id = a.id').all() as { nome: string; chiave: string }[]).filter((a) => chiaro(a.nome) === nome)
    // Due nomi che differiscono solo per una maiuscola accentata: vale quello scritto uguale.
    const chi = (trovati.length === 1 ? trovati[0] : trovati.find((a) => a.nome === req.body.nome.trim()))?.chiave
    const leggi = () => { const p = chi && porta.dati()?.ospiti?.persone[chi]; return p && p.impronta && !p.bloccato ? p : undefined }
    const p = leggi()
    // Il calcolo si fa comunque: dal tempo di risposta non si deve capire se il nome esiste.
    const fatta = await cifra(req.body.password, p?.sale ?? 'nessuno')
    // Nel frattempo può essere stato bloccato, o avere cambiato password.
    if (!p || leggi()?.impronta !== p.impronta || !uguali(fatta, p.impronta!)) throw new ErroreDati(SBAGLIATI, 403)
    porta.riuscita(`ospite ${req.ip}`)
    nomi.delete(nome)
    p.ultimo = Date.now()
    porta.entra(req, rep, chi!)
    return { ok: true }
  })

  const invitato = (segreto: string) => {
    const impronta = sha(segreto)
    const voce = Object.entries(porta.dati()?.ospiti?.persone ?? {}).find(([, p]) => valido(p) && p.invito!.impronta === impronta)
    const nome = voce && nomeDi(voce[0])
    if (!voce || nome === undefined) throw new ErroreDati(SCADUTO, 410)
    return { chi: voce[0], nome }
  }

  app.post<{ Body: { gettone: string } }>('/api/accesso/invito', {
    bodyLimit: 4096, schema: { body: { type: 'object', required: ['gettone'], properties: { gettone } } },
  }, async (req) => ({ nome: invitato(req.body.gettone).nome }))

  app.post<{ Body: { gettone: string; password: string } }>('/api/accesso/invito/usa', {
    bodyLimit: 4096, schema: { body: { type: 'object', required: ['gettone', 'password'], properties: { gettone, password } } },
  }, async (req, rep) => {
    invitato(req.body.gettone)
    const nuova = await nuovaPassword(req.body.password)
    // Il calcolo è lento: se intanto l'invito è stato usato o annullato, non vale più.
    const { chi } = invitato(req.body.gettone)
    fuori(chi)
    ospiti().persone[chi] = { ...nuova, ultimo: Date.now() }
    porta.entra(req, rep, chi)
    porta.ricontrolla()
    return { ok: true }
  })

  // ---------- Ospite ----------
  app.put<{ Body: { attuale: string; nuova: string } }>('/api/ospite/password', {
    bodyLimit: 4096, schema: { body: { type: 'object', required: ['attuale', 'nuova'], properties: { attuale: password, nuova: password } } },
  }, async (req, rep) => {
    if (req.ospite === null) throw new ErroreDati('Questa parte è solo per gli ospiti', 403)
    porta.prova(`ospite ${req.ip}`)
    const chi = chiaveDi(req.ospite)!
    const p = ospiti().persone[chi]
    if (!p?.impronta || !uguali(await cifra(req.body.attuale, p.sale!), p.impronta)) throw new ErroreDati('La password attuale non è giusta', 403)
    porta.riuscita(`ospite ${req.ip}`)
    const nuova = await nuovaPassword(req.body.nuova)
    // Bloccato, eliminato o reinvitato durante il calcolo: non deve rientrare da qui.
    if (ospiti().persone[chi] !== p || p.bloccato) throw new ErroreDati('Il tuo accesso è cambiato: rientra', 403)
    Object.assign(p, nuova)
    fuori(chi)
    porta.entra(req, rep, chi)
    porta.ricontrolla()
    return { ok: true }
  })
}

async function nuovaPassword(password: string) {
  if (password.length < 10) throw new ErroreDati('La password deve avere almeno 10 caratteri')
  const sale = randomBytes(16).toString('hex')
  return { sale, impronta: await cifra(password, sale) }
}

/** Dopo aver eliminato un amico: le credenziali senza più un nome si buttano. */
export function pulisciOspiti(db: DB, dati: Archivio) {
  if (!dati.ospiti) return
  const vive = new Set((db.prepare('SELECT chiave FROM ospite_chiave').all() as { chiave: string }[]).map((r) => r.chiave))
  dati.ospiti.persone = Object.fromEntries(Object.entries(dati.ospiti.persone).filter(([k]) => vive.has(k)))
  dati.ospiti.sessioni = dati.ospiti.sessioni.filter((s) => vive.has(s.chi))
}

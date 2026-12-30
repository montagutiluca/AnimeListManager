import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance, RouteOptions } from 'fastify'
import { scansiona } from '../server/archivio.ts'
import { apriDb } from '../server/db.ts'
import { creaSincro } from '../server/sincro.ts'
import { casa, type Metodo } from './aiuti-ospiti.ts'

// ---------- 4.1 Il ruolo lo decide solo la sessione ----------
test('un cookie inventato, modificato o scaduto non apre nulla', async (t) => {
  const { app, titolo, admin, giulia } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  const buono = giulia.cookie.slice(4), capo = admin.cookie.slice(4)
  const cambiato = (g: string) => (g[0] === 'A' ? 'B' : 'A') + g.slice(1)
  const prova = async (cookie: string) => Promise.all(['/api/lista', '/api/ospite/lista'].map(async (url) => (await app.inject({ url, headers: { host: 'nas', cookie } })).statusCode))
  for (const c of ['alm=admin', 'alm=', 'alm=1', 'ruolo=admin', `alm=${cambiato(buono)}`, `alm=${cambiato(capo)}`, `alm=${capo.slice(0, -1)}`, `ALM=${capo}`, `alm=${buono}${capo}`, 'alm=__proto__', 'alm=%00'])
    assert.deepEqual(await prova(c), [401, 401], c)
  // Aggiungere un ruolo accanto alla propria sessione non lo cambia.
  assert.deepEqual(await prova(`${giulia.cookie}; ruolo=admin; ospite=0`), [403, 200])
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 91 * 86_400_000 })
  assert.deepEqual([await prova(giulia.cookie), await prova(admin.cookie)], [[401, 401], [401, 401]])
})

test('un ospite non legge né cambia la lista di un altro, qualunque numero mandi', async (t) => {
  const { db, titolo, giulia, marco } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1', 'a mkv 2', 'a mkv 3'] })
  titolo(2, 'Beta', { file: ['a mkv 1'] })
  await marco('POST', '/ospite/lista', { id: 1 })
  await marco('PATCH', '/ospite/lista/1', { stato: 'in_corso', episodio: 2, voto: 9, note: 'solo di Marco' })
  const di = (amico: number) => db.prepare('SELECT * FROM ospite_visione WHERE amico_id = ? ORDER BY id').all(amico)
  const prima = di(2)
  const voce = (prima[0] as { id: number }).id
  const altro = { ospite: 2, amico: 2, amico_id: 2, id: 1, visione: voce }
  const chieste: [Metodo, string, object?][] = [
    ['GET', '/ospite/lista?ospite=2&amico_id=2'], ['GET', '/ospite/titoli/1?ospite=2'], ['GET', '/ospite/insieme?amico=2'], ['GET', '/ospite/io?id=2'],
    ['PATCH', '/ospite/lista/1', { note: 'cambiata' }], ['DELETE', '/ospite/lista/1'], ['POST', '/ospite/lista', altro],
    ['PATCH', '/ospite/lista/1', { episodio: 1, note: 'mia' }], ['PATCH', '/ospite/lista/1', { ...altro, note: 'mia' }],
    ['PUT', '/ospite/lista/1/posizione', { ...altro, stato: 'completato', episodio: 3, iniziata_il: null, finita_il: null, vista_il: null }],
    ['POST', '/ospite/lista/1/non-visto', altro], ['POST', '/ospite/titoli/1/video', { ...altro, episodio: 1, secondi: 10, durata: 10 }],
    ['PUT', '/ospite/titoli/1/preferenze', { ...altro, velocita: 2 }],
    ...[voce, voce + 1, 2, 0, -1].map((n): [Metodo, string, object?] => ['PATCH', `/ospite/lista/${n}`, { note: 'altra' }]),
    ['DELETE', '/ospite/lista/1?amico_id=2'],
  ]
  for (const [m, url, corpo] of chieste) {
    const r = await giulia(m, url, corpo)
    assert.ok(r.codice < 500, `${m} ${url}: ${r.codice}`)
    assert.doesNotMatch(r.testo, /solo di Marco|"Marco"/, `${m} ${url}`)
    assert.deepEqual(di(2), prima, `${m} ${url} ha cambiato la lista di Marco`)
  }
})

test('uscito o bloccato, il vecchio cookie non vale più', async (t) => {
  const { titolo, admin, giulia, marco } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  await giulia('POST', '/accesso/esci')
  assert.equal((await giulia('GET', '/ospite/lista')).codice, 401)
  assert.equal((await admin('PUT', '/ospiti/2/blocco', { bloccato: true })).codice, 200)
  assert.equal((await marco('GET', '/ospite/lista')).codice, 401)
  // Tolto il blocco deve comunque rientrare con la password.
  await admin('PUT', '/ospiti/2/blocco', { bloccato: false })
  assert.equal((await marco('GET', '/ospite/lista')).codice, 401)
})

test('una richiesta partita da un altro sito viene rifiutata', async (t) => {
  const { app, titolo, admin } = casa(t)
  titolo(1, 'Alfa')
  const manda = (headers: Record<string, string>) => app.inject({ method: 'DELETE', url: '/api/visioni/1', headers: { host: 'nas', cookie: admin.cookie, ...headers } })
  for (const origin of ['https://altro.example', 'null', 'http://nas.altro.example', 'non un indirizzo']) assert.equal((await manda({ origin })).statusCode, 403, origin)
  assert.equal((await manda({ host: 'altro.example' })).statusCode, 403)
  assert.equal((await manda({ origin: 'http://nas:4777' })).statusCode, 200)
})

// ---------- 4.2 Testi ostili ----------
interface Schema { type?: string | string[]; enum?: unknown[]; properties?: Record<string, Schema>; items?: Schema; minimum?: number; maxLength?: number; minItems?: number }
const tipo = (s: Schema) => (Array.isArray(s.type) ? s.type[0] : s.type) ?? (s.properties ? 'object' : 'string')
const libero = (s: Schema): boolean => tipo(s) === 'string' ? !s.enum : tipo(s) === 'object' ? Object.values(s.properties ?? {}).some(libero) : tipo(s) === 'array' ? s.items !== undefined && libero(s.items) : false
/** Un corpo accettabile, con il testo ostile in ogni campo libero. */
function riempi(s: Schema, testo: string): unknown {
  if (s.enum) return s.enum[0]
  switch (tipo(s)) {
    case 'object': return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, riempi(v, testo)]))
    case 'array': return s.items ? [riempi(s.items, testo)] : []
    case 'integer': case 'number': return Math.max(1, s.minimum ?? 1)
    case 'boolean': return false
    default: return testo.slice(0, s.maxLength ?? testo.length)
  }
}
const OSTILI = ["'", '"', "' OR 1=1 --", "'; DROP TABLE anime; --", "x' UNION SELECT note, note, note FROM visione --", '%', '_', '%_%', '\\', 'a\0b', '../../fuori', '..\\..\\fuori', '<img src=x onerror=alert(1)>', '${7*7}', '𝕏\u202E\uD800', 'x'.repeat(100_000)]

/** Le rotte con i loro schemi, come le registra il server: una aggiunta in futuro finisce qui da sola. */
function conRotte(t: TestContext) {
  const rotte: { metodo: Metodo; url: string; schema: Record<string, Schema> }[] = []
  const nasce = (m: unknown) => (m as { fastify: FastifyInstance }).fastify.addHook('onRoute', (r: RouteOptions) => {
    for (const metodo of [r.method].flat()) if (metodo !== 'HEAD' && r.url.startsWith('/api/')) rotte.push({ metodo: metodo as Metodo, url: r.url, schema: (r.schema ?? {}) as Record<string, Schema> })
  })
  subscribe('fastify.initialization', nasce)
  try {
    return { rotte, ...casa(t, true, (cartella, db) => ({ sincro: creaSincro(db, { percorso: join(cartella, 'anilist.json'), aggiungi: async () => new Map(), chiama: async () => { throw new Error('niente rete') } }) })) }
  } finally { unsubscribe('fastify.initialization', nasce) }
}

test('nessun testo cambia una query, esce dalle cartelle o fa trapelare qualcosa', async (t) => {
  const { rotte, db, app, cartella, titolo, admin, giulia } = conRotte(t)
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('niente rete') })
  const guasti = t.mock.method(console, 'error', () => {})
  titolo(1, 'Alfa', { file: ['a mkv 1', 'a mkv 2'] })
  titolo(2, 'Beta', { tipo: 'telefilm', file: ['a mkv 1'] })
  titolo(3, 'Gamma')
  await giulia('POST', '/ospite/lista', { id: 1 })
  const tabelle = () => db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all()
  const conta = () => ['anime', 'visione', 'amico', 'file', 'ospite_chiave', 'ospite_visione'].map((n) => (db.prepare(`SELECT count(*) AS n FROM ${n}`).get() as { n: number }).n)
  const segreti = () => [db.prepare('SELECT id, note FROM visione WHERE anime_id = 3').all(), db.prepare('SELECT chiave FROM ospite_chiave').all()]
  const fuori = () => readdirSync(join(cartella, '..')).filter((n) => /fuori/.test(n))
  const primaFuori = fuori(), prima = { tabelle: tabelle(), conta: conta(), segreti: segreti() }

  const scelte = rotte.filter(({ schema: s }) => [s.body, s.querystring, s.params].some((x) => x && libero(x)) || Object.values(s.querystring ?? {}).some((x) => x?.type === 'string'))
  for (const attesa of ['GET /api/cerca', 'GET /api/file', 'POST /api/amici', 'PATCH /api/visioni/:id', 'PATCH /api/ospite/lista/:id', 'PUT /api/anime/:id/titolo', 'POST /api/accesso/ospite', 'POST /api/accesso/invito'])
    assert.ok(scelte.some((r) => `${r.metodo} ${r.url}` === attesa) || attesa === 'GET /api/cerca', attesa)
  assert.ok(scelte.length >= 25, `solo ${scelte.length} rotte con testo`)

  const tutte = [...scelte, { metodo: 'GET' as Metodo, url: '/api/cerca', schema: { querystring: { type: 'object', properties: { q: { type: 'string' } } } } as Record<string, Schema> }]
  for (const { metodo, url, schema } of tutte) for (const testo of OSTILI) {
    const strada = url.replace(/:(\w+)/g, (_, n) => encodeURIComponent(schema.params?.properties?.[n]?.type === 'integer' ? '1' : testo.slice(0, 100).toWellFormed()))
    const campi = schema.querystring ? riempi(schema.querystring.type === 'object' ? schema.querystring : { properties: schema.querystring as unknown as Record<string, Schema> }, testo.slice(0, 2000)) as Record<string, string> : {}
    const domanda = new URLSearchParams(Object.entries(campi).map(([k, v]) => [k, String(v)])).toString()
    const cookie = (url.startsWith('/api/ospite/') ? giulia : admin).cookie
    const r = await app.inject({ method: metodo, url: `${strada}${domanda && `?${domanda}`}`, headers: { host: 'nas', cookie }, payload: schema.body ? riempi(schema.body, testo) as object : undefined })
    const dove = `${metodo} ${url} con ${JSON.stringify(testo.slice(0, 40))}`
    // Un servizio esterno che non risponde è l'unico guasto ammesso.
    if (!r.body.includes('niente rete')) assert.notEqual(r.statusCode, 500, `${dove}: ${r.body.slice(0, 200)} ${guasti.mock.calls.at(-1)?.arguments[0]}`)
    assert.doesNotMatch(r.body, /SQLITE|syntax error|no such (table|column)|unrecognized token/i, dove)
    if (url.startsWith('/api/ospite/') || url.startsWith('/api/accesso')) assert.doesNotMatch(r.body, /nota segreta/, dove)
    assert.deepEqual(tabelle(), prima.tabelle, dove)
    assert.deepEqual(segreti(), prima.segreti, dove)
    conta().forEach((n, i) => assert.ok(n >= prima.conta[i], `${dove}: sparite righe`))
  }
  assert.deepEqual(fuori(), primaFuori)
  assert.ok(existsSync(join(cartella, 'accesso.json')))
})

test('un nome che somiglia a una query si salva e si rilegge tale e quale', async (t) => {
  const { db, titolo, admin, giulia } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  await giulia('POST', '/ospite/lista', { id: 1 })
  for (const testo of ["Robert'); DROP TABLE anime; --", "' OR '1'='1", '<script>alert(1)</script>', '100% _vero_']) {
    assert.equal((await admin('PATCH', '/amici/4', { nome: testo })).codice, 200)
    await admin('PATCH', '/visioni/1', { note: testo })
    await giulia('PATCH', '/ospite/lista/1', { note: testo })
    assert.equal((db.prepare('SELECT nome FROM amico WHERE id = 4').get() as { nome: string }).nome, testo)
    assert.equal((await admin('GET', '/lista')).dati.visioni[0].note, testo)
    assert.equal((await giulia('GET', '/ospite/titoli/1')).dati.mia.note, testo)
  }
})

test('cercando "%" o "_" non escono tutti i file', async (t) => {
  const { titolo, admin } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1', 'a mkv 2'] })
  const trova = async (q: string) => { const d = (await admin('GET', `/file?q=${encodeURIComponent(q)}`)).dati; return (d.file ?? d).length }
  assert.deepEqual([await trova('Alfa'), await trova('%'), await trova('_'), await trova("' OR 1=1 --")], [2, 0, 0, 0])
})

test('una cartella con un apostrofo nel nome si legge come le altre', async () => {
  const db = apriDb(':memory:')
  const legge = async (file: string[]) => { await scansiona(db, 'archivio', async () => file, "Film d'azione"); return { file: db.prepare('SELECT percorso FROM file ORDER BY id').all().map((f) => f.percorso), errore: (db.prepare('SELECT errore FROM scansione').get() as { errore: string | null }).errore } }
  const [uno, due] = ['Alfa (2001).mkv', 'Beta (2002).mkv'].map((n) => join("@Film d'azione", n))
  assert.deepEqual(await legge([uno, due]), { file: [uno, due], errore: null })
  await new Promise((ok) => setTimeout(ok, 5))
  assert.deepEqual(await legge([uno]), { file: [uno], errore: null })
  assert.match((await legge([])).errore ?? '', /vuota/)
})

test('ogni testo che entra in una query composta è un nome fisso o un segnaposto', async () => {
  const { readFileSync } = await import('node:fs')
  const server = join(import.meta.dirname, '..', 'server')
  // Controllate una per una il 30/12/2026: costanti del codice, elenchi di "?" o scelte tra due testi fissi.
  const NOTE = new Set(['TITOLO', 'ATTIVE', 'CAMPI', 'PARTI', 'SELEZIONE', 'SQL_WEB', 'tabella', 'colonna', 'uno', 'suoi', "colonne.join(', ')", "',?'.repeat(colonne.length)",
    "k.map((x) => `${x} = ?`).join(', ')", "CAMPI.split(', ').map((c) => `v.${c}`).join(', ')"])
  const strane: string[] = []
  for (const f of readdirSync(server).filter((n) => n.endsWith('.ts'))) {
    const testo = readFileSync(join(server, f), 'utf8')
    for (const m of testo.matchAll(/\b(?:prepare|exec)\(`/g)) {
      const query = modello(testo, m.index + m[0].length)
      for (const pezzo of query) if (!NOTE.has(pezzo) && !/^\w+\.map\(\(\) => '\?'\)\.join\((','|)\)$/.test(pezzo) && !/^\w+( === undefined)? \? '[^']*' : '[^']*'$/.test(pezzo)) strane.push(`${f}: ${pezzo}`)
    }
  }
  assert.deepEqual(strane, [], 'query composte da controllare a mano')
})
/** I pezzi `${…}` di un testo che comincia a `da`, dopo l'apice inverso. */
function modello(t: string, da: number): string[] {
  const pezzi: string[] = []
  for (let i = da; t[i] !== '`'; i++) {
    if (t[i] !== '$' || t[i + 1] !== '{') continue
    let dentro = 1, j = i + 2
    for (; dentro; j++) dentro += t[j] === '{' ? 1 : t[j] === '}' ? -1 : 0
    pezzi.push(t.slice(i + 2, j - 1))
    i = j - 1
  }
  return pezzi
}

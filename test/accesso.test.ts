import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriDb, convertiPercorsi } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { apriAccesso } from '../server/accesso.ts'

test('accesso: senza password non si legge nulla, con la password sì', async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const accesso = apriAccesso(join(cartella, 'accesso.json'))
  const crea = () => creaApp(apriDb(':memory:'), { dist: join(import.meta.dirname, '..', 'web'), hostAmmessi: ['nas'], radici: { locale: '', archivio: '' }, accesso })
  let app = crea()
  const chiama = async (method: 'GET' | 'POST' | 'PUT' | 'HEAD', url: string, o: { corpo?: object; cookie?: string; ip?: string; origine?: string } = {}) => {
    const r = await app.inject({ method, url, payload: o.corpo, remoteAddress: o.ip, headers: { host: 'nas', cookie: o.cookie ?? '', ...(o.origine && { origin: o.origine }) } })
    return { codice: r.statusCode, corpo: r.body, cookie: String(r.headers['set-cookie'] ?? '') }
  }
  for (const u of ['/api/lista', '/%61pi/lista', '/api/impostazioni', '/api/lista?x=/api/accesso', '/api/anime/1']) assert.equal((await chiama('GET', u)).codice, 401, u)
  assert.equal((await chiama('HEAD', '/api/lista')).codice, 401)
  for (const u of ['//api/lista', '/API/lista', '/api/accesso/../lista']) assert.notEqual((await chiama('GET', u)).codice, 200, u)
  assert.equal((await chiama('POST', '/api/aggiorna')).codice, 401)

  const password = 'una frase lunga di prova'
  assert.equal((await chiama('POST', '/api/accesso', { corpo: { password, codice: 'no' }, ip: '1.1.1.1' })).codice, 403)
  assert.equal((await chiama('POST', '/api/accesso', { corpo: { password: 'corta', codice: accesso.codice }, ip: '1.1.1.1' })).codice, 400)
  const primo = await chiama('POST', '/api/accesso', { corpo: { password, codice: accesso.codice }, ip: '1.1.1.1' })
  assert.match(primo.cookie, /^alm=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/)
  const cookie = primo.cookie.split(';')[0]
  assert.equal((await chiama('GET', '/api/lista', { cookie })).codice, 200)
  assert.equal((await chiama('GET', '/api/lista', { cookie, origine: 'http://altro.example' })).codice, 403)
  // Nel file non c'è nulla di riutilizzabile.
  const salvato = readFileSync(accesso.percorso, 'utf8')
  assert.ok(!salvato.includes(password) && !salvato.includes(cookie.slice(4)))
  // Dopo la creazione il codice non serve più a niente.
  assert.equal((await chiama('POST', '/api/accesso', { corpo: { password: 'un\'altra password', codice: accesso.codice }, ip: '2.2.2.2' })).codice, 403)

  // Un riavvio non fa uscire; dopo cinque errori si aspetta, anche con la password giusta.
  app = crea()
  assert.equal((await chiama('GET', '/api/lista', { cookie })).codice, 200)
  const prove = await Promise.all(Array.from({ length: 8 }, () => chiama('POST', '/api/accesso', { corpo: { password: 'sbagliata' }, ip: '3.3.3.3' })))
  assert.deepEqual(prove.map((p) => p.codice).sort(), [403, 403, 403, 403, 403, 429, 429, 429])
  assert.equal((await chiama('POST', '/api/accesso', { corpo: { password }, ip: '3.3.3.3' })).codice, 429)
  const due = (await chiama('POST', '/api/accesso', { corpo: { password }, ip: '4.4.4.4' })).cookie.split(';')[0]

  const nuova = await chiama('PUT', '/api/accesso/password', { corpo: { attuale: password, nuova: 'nuova frase lunga' }, cookie })
  assert.equal(nuova.codice, 200)
  assert.equal((await chiama('GET', '/api/lista', { cookie: due })).codice, 401, 'gli altri dispositivi escono')
  const tre = nuova.cookie.split(';')[0]
  assert.equal((await chiama('GET', '/api/lista', { cookie: tre })).codice, 200)
  await chiama('POST', '/api/accesso/esci', { cookie: tre })
  assert.equal((await chiama('GET', '/api/lista', { cookie: tre })).codice, 401)
})

test('passaggio sul NAS: i percorsi di Windows si convertono e gli id restano', () => {
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO file (id, luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, visto_il) VALUES (7, 'archivio', 'A-D\\Alpha\\Alpha - 01.mp4', 'g', 'Alpha', 'Alpha', 1, 0, 1, 0)").run()
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, aggiornato_il) VALUES (1, 1, 'Alpha', 0)").run()
  db.prepare("INSERT INTO file_singolo VALUES ('archivio', 'A-D\\Alpha\\Alpha - 01.mp4', 1, 1)").run()
  convertiPercorsi(db, '/')
  convertiPercorsi(db, '/')
  assert.deepEqual({ ...db.prepare('SELECT f.id, f.percorso, c.anime_id AS anime, c.singolo FROM file f JOIN collegamento c ON c.file_id = f.id').get() },
    { id: 7, percorso: 'A-D/Alpha/Alpha - 01.mp4', anime: 1, singolo: 1 })
})

test('da fuori casa: solo in HTTPS, e il proxy si crede solo se è quello dichiarato', async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const accesso = apriAccesso(join(cartella, 'accesso.json'))
  const app = creaApp(apriDb(':memory:'), { dist: join(import.meta.dirname, '..', 'web'), hostAmmessi: ['nas'], hostHttps: 'casa.example', proxy: '10.0.0.2', radici: { locale: '', archivio: '' }, accesso })
  const chiama = (da: string, cliente: string, password: string) => app.inject({
    method: 'POST', url: '/api/accesso', remoteAddress: da, payload: { password, codice: accesso.codice },
    headers: { host: 'casa.example:4777', origin: 'https://casa.example:4777', 'x-forwarded-proto': 'https', 'x-forwarded-for': cliente },
  })
  assert.equal((await app.inject({ url: '/', headers: { host: 'casa.example:4777' } })).statusCode, 403)
  assert.equal((await chiama('10.0.0.9', '1.1.1.1', 'una frase lunga')).statusCode, 403, 'proxy non dichiarato')
  const ok = await chiama('10.0.0.2', '1.1.1.1', 'una frase lunga')
  assert.equal(ok.statusCode, 200)
  assert.match(String(ok.headers['set-cookie']), /; Secure$/)
  // Il blocco dei tentativi riguarda chi sbaglia, non tutti quelli dietro il proxy.
  for (let i = 0; i < 5; i++) await chiama('10.0.0.2', '2.2.2.2', 'sbagliata')
  assert.equal((await chiama('10.0.0.2', '2.2.2.2', 'una frase lunga')).statusCode, 429)
  assert.equal((await chiama('10.0.0.2', '3.3.3.3', 'una frase lunga')).statusCode, 200)
})

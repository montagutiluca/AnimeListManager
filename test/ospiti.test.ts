import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { apriAccesso, proteggi } from '../server/accesso.ts'
import { creaApp } from '../server/app.ts'
import { apriDb } from '../server/db.ts'
import { discoDiretto } from '../server/disco.ts'
import { ErroreDati } from '../server/errori.ts'
import { creaVisione, eliminaVisione } from '../server/lista.ts'
import { creaPonte } from '../server/ponte.ts'
import { creaSincro } from '../server/sincro.ts'
import { ROTTA_SOTTOTITOLI, ROTTA_VIDEO, rotteVideo } from '../server/video.ts'

const PASSWORD = 'frase di prova lunga'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

/** Sessioni scritte direttamente nel file, per non passare ogni volta dall'invito. L'amico 1 ha la chiave "k1". */
function sessioni(percorso: string, chi: (number | undefined)[]) {
  const dati = JSON.parse(readFileSync(percorso, 'utf8'))
  const gettoni = chi.map((ospite) => {
    const g = randomBytes(32).toString('base64url')
    if (ospite === undefined) dati.sessioni.push({ impronta: sha(g), usata: Date.now() })
    else (dati.ospiti ??= { sessioni: [], persone: {} }).sessioni.push({ impronta: sha(g), usata: Date.now(), chi: `k${ospite}` })
    return `alm=${g}`
  })
  writeFileSync(percorso, JSON.stringify(dati))
  return gettoni
}

async function prepara(t: TestContext) {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-o-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const db = apriDb(':memory:')
  db.exec("INSERT INTO amico (id, nome) VALUES (1, 'Giulia'), (2, 'Marco'); INSERT INTO ospite_chiave VALUES (1, 'k1'), (2, 'k2'); INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1, 1, 'Alfa', 2, 0)")
  const percorso = join(cartella, 'accesso.json')
  const crea = () => {
    const accesso = apriAccesso(percorso)
    return { accesso, app: creaApp(db, {
      dist: join(cartella, 'niente'), hostAmmessi: ['nas'], radici: { locale: '', archivio: '' }, accesso, ospiti: true, cerca: async () => [],
      ponte: creaPonte(join(cartella, 'aiutante.json')), sincro: creaSincro(db, { percorso: join(cartella, 'anilist.json'), aggiungi: async () => new Map() }),
    }) }
  }
  const primo = crea()
  const r = await primo.app.inject({ method: 'POST', url: '/api/accesso', headers: { host: 'nas' }, payload: { password: PASSWORD, codice: primo.accesso.codice } })
  const admin = String(r.headers['set-cookie']).split(';')[0]
  const [giulia, marco, altro] = sessioni(percorso, [1, 2, undefined])
  const { app } = crea()
  const chiama = (method: Metodo, url: string, cookie: string, corpo?: object) => app.inject({ method, url, headers: { host: 'nas', cookie }, payload: corpo })
  return { cartella, percorso, db, app, chiama, admin, giulia, marco, altro }
}

/** Tutte le rotte, lette dal server: una aggiunta in futuro finisce qui da sola. */
function rotte(albero: string): { metodo: Metodo; url: string }[] {
  const tratti: string[] = []
  return albero.split('\n').flatMap((riga) => {
    const m = /^((?:│   |    )*)[├└]── (.*?)(?: \(([A-Z, ]+)\))?$/.exec(riga)
    if (!m) return []
    const livello = m[1].length / 4
    tratti.length = livello
    tratti[livello] = m[2]
    return (m[3]?.split(', ') ?? []).map((metodo) => ({ metodo: metodo as Metodo, url: tratti.join('') }))
  })
}

test('un ospite riceve un rifiuto da ogni rotta dell\'amministratore', async (t) => {
  const { app, chiama, giulia } = await prepara(t)
  await app.ready()
  const tutte = rotte(app.printRoutes({ commonPrefix: false }))
  for (const r of tutte) assert.ok(app.hasRoute({ method: r.metodo, url: r.url }), `letta male: ${r.metodo} ${r.url}`)
  for (const attesa of ['/api/lista', '/api/anilist/avvia', '/api/aiutante/codice', '/api/anime/:id/rinomina', '/api/file/:id/collegamento']) assert.ok(tutte.some((r) => r.url === attesa), attesa)
  assert.ok(tutte.length > 80, `solo ${tutte.length} rotte`)
  const aperte = new Set(['GET /api/accesso', 'HEAD /api/accesso', 'POST /api/accesso', 'POST /api/accesso/esci', 'GET /api/ospite/io', 'HEAD /api/ospite/io', 'PUT /api/ospite/password',
    'GET /api/ospite/catalogo', 'HEAD /api/ospite/catalogo', 'GET /api/ospite/titoli/:id', 'HEAD /api/ospite/titoli/:id',
    'GET /api/ospite/lista', 'HEAD /api/ospite/lista', 'POST /api/ospite/lista', 'PATCH /api/ospite/lista/:id', 'DELETE /api/ospite/lista/:id', 'PUT /api/ospite/lista/:id/posizione',
    'GET /api/ospite/insieme', 'HEAD /api/ospite/insieme', 'POST /api/ospite/lista/:id/non-visto', 'POST /api/ospite/lista/:id/speciale',
    'POST /api/ospite/titoli/:id/apri', 'POST /api/ospite/titoli/:id/video', 'PUT /api/ospite/titoli/:id/preferenze', 'POST /api/ospite/video/chiuso',
    // Per chi non è ancora entrato: valgono un invito o una password.
    'POST /api/accesso/ospite', 'POST /api/accesso/invito', 'POST /api/accesso/invito/usa',
    // Senza password anche prima: l'aiutante e i video hanno un gettone proprio.
    'POST /api/aiutante/collega', 'GET /api/aiutante/comandi', 'HEAD /api/aiutante/comandi', 'POST /api/aiutante/risposta', 'POST /api/aiutante/posizione', 'PUT /api/aiutante/elenco',
    `GET ${ROTTA_VIDEO}`, `HEAD ${ROTTA_VIDEO}`, `GET ${ROTTA_SOTTOTITOLI}`, `HEAD ${ROTTA_SOTTOTITOLI}`])
  const passate: string[] = []
  // Una rotta aperta partirebbe davvero: ci si ferma alla prima, senza aspettare che finisca.
  for (const { metodo, url } of tutte) {
    if (passate.length) break
    if (aperte.delete(`${metodo} ${url}`)) continue
    const codice = await Promise.race([chiama(metodo, url.replace(/:\w+/g, '1'), giulia, ['GET', 'HEAD'].includes(metodo) ? undefined : {}).then((r) => r.statusCode), new Promise((ok) => setTimeout(ok, 1000, 'nessuna risposta').unref())])
    if (codice !== 403) passate.push(`${metodo} ${url} → ${codice}`)
  }
  assert.deepEqual(passate, [])
  assert.deepEqual([...aperte], [], 'eccezioni che non esistono più')
})

test('le rotte libere dell\'aiutante non si aprono con la sessione di un ospite', async (t) => {
  const { chiama, giulia } = await prepara(t)
  assert.equal((await chiama('GET', '/api/aiutante/comandi', giulia)).statusCode, 401)
  assert.equal((await chiama('PUT', '/api/aiutante/elenco', giulia, { file: [] })).statusCode, 401)
})

test('l\'accesso dice il ruolo di chi è entrato', async (t) => {
  const { chiama, admin, giulia } = await prepara(t)
  const ruolo = async (cookie: string) => (({ dentro, ruolo }) => [dentro, ruolo])((await chiama('GET', '/api/accesso', cookie)).json())
  assert.deepEqual([await ruolo(admin), await ruolo(giulia), await ruolo('')], [[true, 'admin'], [true, 'ospite'], [false, null]])
})

test('una sessione salvata prima dei ruoli resta dell\'amministratore', async (t) => {
  const { chiama, percorso, admin } = await prepara(t)
  assert.ok(!('ospite' in JSON.parse(readFileSync(percorso, 'utf8')).sessioni[0]))
  assert.equal((await chiama('GET', '/api/lista', admin)).statusCode, 200)
})

test('l\'identità dell\'ospite viene dalla sessione e sparisce con l\'amico', async (t) => {
  const { chiama, db, admin, giulia, marco } = await prepara(t)
  assert.deepEqual((await chiama('GET', '/api/ospite/io?id=2', giulia)).json(), { nome: 'Giulia' })
  assert.deepEqual((await chiama('GET', '/api/ospite/io', marco)).json(), { nome: 'Marco' })
  assert.equal((await chiama('GET', '/api/ospite/io', '')).statusCode, 401)
  assert.equal((await chiama('GET', '/api/ospite/io', admin)).statusCode, 403)
  db.exec('DELETE FROM amico WHERE id = 1')
  assert.equal((await chiama('GET', '/api/ospite/io', giulia)).statusCode, 401)
})

test('sul PC, senza password, si è sempre l\'amministratore', async (t) => {
  const app = creaApp(apriDb(':memory:'), { dist: 'niente', hostAmmessi: ['nas'], radici: { locale: '', archivio: '' }, cerca: async () => [] })
  t.after(() => app.close())
  const leggi = (url: string) => app.inject({ url, headers: { host: 'nas' } })
  assert.equal((await leggi('/api/accesso')).json().ruolo, 'admin')
  assert.equal((await leggi('/api/ospite/io')).statusCode, 403)
})

test('cambiare la password dell\'amministratore non fa uscire gli ospiti', async (t) => {
  const { chiama, admin, giulia, altro } = await prepara(t)
  assert.equal((await chiama('GET', '/api/lista', altro)).statusCode, 200)
  assert.equal((await chiama('PUT', '/api/accesso/password', admin, { attuale: PASSWORD, nuova: 'un\'altra frase lunga' })).statusCode, 200)
  assert.equal((await chiama('GET', '/api/ospite/io', giulia)).statusCode, 200)
  assert.equal((await chiama('GET', '/api/lista', admin)).statusCode, 401)
  assert.equal((await chiama('GET', '/api/lista', altro)).statusCode, 401)
})

test('la versione 1.0 non può scambiare un ospite per l\'amministratore', async (t) => {
  // La 1.0 non conosce i ruoli: chiunque stia in "sessioni" per lei è l'amministratore.
  const { chiama, percorso, admin, giulia, marco } = await prepara(t)
  await chiama('POST', '/api/accesso/esci', marco)
  await chiama('PUT', '/api/accesso/password', admin, { attuale: PASSWORD, nuova: 'un\'altra frase lunga' })
  const salvato = JSON.parse(readFileSync(percorso, 'utf8'))
  assert.equal(salvato.sessioni.length, 1)
  assert.ok(!salvato.sessioni.some((s: { impronta: string }) => s.impronta === sha(giulia.slice(4))))
  assert.deepEqual(salvato.ospiti.sessioni.map((s: { chi: string }) => s.chi), ['k1'])
})

test('un ospite esce solo da sé', async (t) => {
  const { chiama, admin, giulia, marco } = await prepara(t)
  assert.equal((await chiama('POST', '/api/accesso/esci', giulia)).statusCode, 200)
  assert.deepEqual([(await chiama('GET', '/api/ospite/io', giulia)).statusCode, (await chiama('GET', '/api/ospite/io', marco)).statusCode, (await chiama('GET', '/api/lista', admin)).statusCode], [401, 200, 200])
})

test('il video chiesto da un ospite si apre solo con la sua sessione', async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-ov-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  writeFileSync(join(cartella, 'Alfa - 01.mp4'), '0123456789')
  const percorso = join(cartella, 'accesso.json')
  writeFileSync(percorso, JSON.stringify({ sale: '', impronta: '', sessioni: [] }))
  const [admin, giulia, marco] = sessioni(percorso, [undefined, 1, 2])
  const db = apriDb(':memory:')
  db.exec("INSERT INTO amico (id, nome) VALUES (1, 'Giulia'), (2, 'Marco'); INSERT INTO ospite_chiave VALUES (1, 'k1'), (2, 'k2'); INSERT INTO file (id, luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, visto_il) VALUES (1, 'archivio', 'Alfa - 01.mp4', 'g', 'Alfa', '', 1, 0, 1, 0)")
  const app = Fastify()
  app.setErrorHandler((e: Error, _r, rep) => rep.code(e instanceof ErroreDati ? e.codice : 500).send({ errore: e.message }))
  proteggi(app, apriAccesso(percorso), new Set([ROTTA_VIDEO]), db, true)
  const video = rotteVideo(app, db, discoDiretto({ locale: '', archivio: cartella }))
  const apri = async (url: string, cookie: string, method: Metodo = 'GET') => (await app.inject({ method, url, headers: { cookie } })).statusCode
  const { url } = await video.collega(1, 1)
  assert.deepEqual([await apri(url, giulia), await apri(url, giulia, 'HEAD')], [200, 200])
  assert.deepEqual([await apri(url, ''), await apri(url, marco), await apri(url, admin), await apri(url, marco, 'HEAD')], [404, 404, 404, 404])
  // Uscito l'ospite, anche un collegamento ancora valido smette di funzionare.
  await app.inject({ method: 'POST', url: '/api/accesso/esci', headers: { cookie: giulia } })
  assert.equal(await apri(url, giulia), 404)
  // Quello dell'amministratore deve aprirsi in VLC, che non ha sessione.
  assert.equal(await apri((await video.collega(1, null)).url, ''), 200)
})

test('un database della versione 1 riceve le tabelle degli ospiti senza perdere nulla', (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-od-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const file = join(cartella, 'anime.db')
  const NUOVE = ['ospite_chiave', 'ospite_ripresa', 'ospite_visto', 'ospite_visione', 'catalogo_nascosto']
  const uno = apriDb(file)
  uno.exec("INSERT INTO anime (id, anilist_id, titolo, aggiornato_il) VALUES (1, 1, 'Alfa', 0)")
  const id = creaVisione(uno, 1, { stato: 'in_corso' })
  for (const n of NUOVE) uno.exec(`DROP TABLE ${n}`)
  uno.close()
  const due = apriDb(file)
  assert.deepEqual(NUOVE.map((n) => (due.prepare(`SELECT count(*) AS n FROM ${n}`).get() as { n: number }).n), [0, 0, 0, 0, 0])
  assert.equal((due.prepare('SELECT stato FROM visione WHERE id = ?').get(id) as { stato: string }).stato, 'in_corso')
  due.close()
})

const conOspite = () => {
  const db = apriDb(':memory:')
  db.exec("INSERT INTO amico (id, nome) VALUES (1, 'Giulia'); INSERT INTO anime (id, anilist_id, titolo, aggiornato_il) VALUES (1, 1, 'Alfa', 0)")
  const visione = creaVisione(db, 1, { stato: 'in_corso' })
  db.prepare("INSERT INTO ospite_visione (id, amico_id, anime_id, visione_id, stato, episodio, voto, note, creata_il) VALUES (5, 1, 1, ?, 'in_corso', 3, 9, 'bello', 0)").run(visione)
  db.exec('INSERT INTO ospite_ripresa (ospite_visione_id, episodio, secondi, durata, il) VALUES (5, 4, 60, 1400, 0); INSERT INTO ospite_visto (ospite_visione_id, da, a, il, origine) VALUES (5, 1, 3, 0, \'insieme\')')
  return { db, visione }
}

test('togliere un titolo dalla propria lista non cancella voto e note dell\'ospite', () => {
  const { db, visione } = conOspite()
  eliminaVisione(db, visione)
  assert.deepEqual({ ...db.prepare('SELECT anime_id, visione_id, episodio, voto, note FROM ospite_visione').get() }, { anime_id: 1, visione_id: null, episodio: 3, voto: 9, note: 'bello' })
})

test('un titolo che nessun ospite segue si cancella come prima', () => {
  const db = apriDb(':memory:')
  db.exec("INSERT INTO anime (id, anilist_id, titolo, aggiornato_il) VALUES (1, 1, 'Alfa', 0)")
  eliminaVisione(db, creaVisione(db, 1, { stato: 'in_corso' }))
  assert.equal((db.prepare('SELECT count(*) AS n FROM anime').get() as { n: number }).n, 0)
})

test('eliminare un amico elimina anche i suoi dati da ospite', () => {
  const { db } = conOspite()
  db.exec('DELETE FROM amico WHERE id = 1')
  assert.deepEqual(['ospite_visione', 'ospite_ripresa', 'ospite_visto'].map((n) => (db.prepare(`SELECT count(*) AS n FROM ${n}`).get() as { n: number }).n), [0, 0, 0])
})

test('ogni ospite ha una sola voce per titolo', () => {
  const { db } = conOspite()
  assert.throws(() => db.exec("INSERT INTO ospite_visione (amico_id, anime_id, stato, creata_il) VALUES (1, 1, 'da_guardare', 0)"), /UNIQUE/)
})

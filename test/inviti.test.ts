import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { apriAccesso, proteggi } from '../server/accesso.ts'
import { creaApp } from '../server/app.ts'
import { apriDb } from '../server/db.ts'
import { discoDiretto } from '../server/disco.ts'
import { ROTTA_VIDEO, rotteVideo } from '../server/video.ts'

const ADMIN = 'frase di prova lunga'
const SUA = 'la frase di Giulia'
type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'

async function prepara(t: TestContext, ospiti = true) {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-i-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const db = apriDb(':memory:')
  db.exec("INSERT INTO amico (id, nome) VALUES (1, 'Giulia'), (2, 'Marco')")
  const percorso = join(cartella, 'accesso.json')
  const accesso = apriAccesso(percorso)
  const crea = () => creaApp(db, { dist: join(cartella, 'niente'), hostAmmessi: ['nas'], radici: { locale: '', archivio: '' }, accesso, ospiti, cerca: async () => [] })
  let app = crea(), ip = 0
  /** Ogni chiamata arriva da un indirizzo diverso, salvo quando si prova proprio il limite. */
  const chiama = async (method: Metodo, url: string, o: { corpo?: object; cookie?: string; ip?: string } = {}) => {
    const r = await app.inject({ method, url, payload: o.corpo, remoteAddress: o.ip ?? `10.1.${ip >> 8}.${ip++ & 255}`, headers: { host: 'nas', cookie: o.cookie ?? '' } })
    return { codice: r.statusCode, dati: r.json(), cookie: String(r.headers['set-cookie'] ?? '').split(';')[0] }
  }
  const admin = (await chiama('POST', '/api/accesso', { corpo: { password: ADMIN, codice: accesso.codice } })).cookie
  const invita = async (id: number) => (await chiama('POST', `/api/ospiti/${id}/invito`, { cookie: admin })).dati.gettone as string
  const usa = (gettone: string, password: string) => chiama('POST', '/api/accesso/invito/usa', { corpo: { gettone, password } })
  const entra = (nome: string, password: string, ip?: string) => chiama('POST', '/api/accesso/ospite', { corpo: { nome, password }, ip })
  const stato = async (id: number) => (await chiama('GET', '/api/ospiti', { cookie: admin })).dati.persone.find((p: { id: number }) => p.id === id)
  const dentro = async (cookie: string) => (await chiama('GET', '/api/ospite/io', { cookie })).codice === 200
  const blocca = (id: number, bloccato: boolean) => chiama('PUT', `/api/ospiti/${id}/blocco`, { cookie: admin, corpo: { bloccato } })
  return { db, percorso, chiama, admin, invita, usa, entra, stato, dentro, blocca, riavvia: () => { app = crea() } }
}

test('un amico entra con l\'invito, viene bloccato e rientra con uno nuovo', async (t) => {
  const { invita, usa, entra, stato, dentro, blocca } = await prepara(t)
  assert.equal((await stato(1)).stato, 'no')
  const primo = await invita(1)
  assert.equal((await stato(1)).stato, 'invito')
  const r = await usa(primo, SUA)
  assert.equal(r.codice, 200)
  assert.equal(await dentro(r.cookie), true)
  assert.equal((await stato(1)).stato, 'attivo')
  assert.equal((await blocca(1, true)).codice, 200)
  assert.deepEqual([await dentro(r.cookie), (await entra('Giulia', SUA)).codice, (await stato(1)).stato], [false, 403, 'bloccato'])
  const secondo = await usa(await invita(1), 'una frase del tutto nuova')
  assert.deepEqual([await dentro(secondo.cookie), (await stato(1)).stato], [true, 'attivo'])
})

test('l\'invito dice per chi è e vale una volta sola, anche se usato due volte insieme', async (t) => {
  const { chiama, invita, usa } = await prepara(t)
  const g = await invita(1)
  assert.deepEqual((await chiama('POST', '/api/accesso/invito', { corpo: { gettone: g } })).dati, { nome: 'Giulia' })
  const prove = await Promise.all([usa(g, SUA), usa(g, 'la frase di un altro')])
  assert.deepEqual(prove.map((p) => p.codice).sort(), [200, 410])
  assert.equal((await usa(g, SUA)).codice, 410)
  assert.equal((await chiama('POST', '/api/accesso/invito', { corpo: { gettone: g } })).codice, 410)
})

test('un invito nuovo annulla il precedente', async (t) => {
  const { invita, usa } = await prepara(t)
  const vecchio = await invita(1)
  await invita(1)
  assert.equal((await usa(vecchio, SUA)).codice, 410)
})

test('l\'invito scade dopo 7 giorni', async (t) => {
  const { percorso, invita, usa, stato, riavvia } = await prepara(t)
  const g = await invita(1)
  const { invitoFino } = await stato(1)
  assert.ok(Math.abs(invitoFino - Date.now() - 7 * 86_400_000) < 60_000)
  const dati = JSON.parse(readFileSync(percorso, 'utf8'))
  for (const p of Object.values(dati.ospiti.persone) as { invito: { fino: number } }[]) p.invito.fino = Date.now() - 1
  writeFileSync(percorso, JSON.stringify(dati))
  riavvia()
  assert.equal((await usa(g, SUA)).codice, 410)
  assert.equal((await stato(1)).stato, 'scaduto')
})

test('bloccare annulla anche un invito non ancora usato', async (t) => {
  const { invita, usa, blocca } = await prepara(t)
  const g = await invita(1)
  await blocca(1, true)
  assert.equal((await usa(g, SUA)).codice, 410)
})

test('sbloccare riapre l\'accesso con la password di prima', async (t) => {
  const { invita, usa, entra, blocca } = await prepara(t)
  await usa(await invita(1), SUA)
  await blocca(1, true)
  await blocca(1, false)
  assert.equal((await entra('Giulia', SUA)).codice, 200)
})

test('la password dimenticata: l\'invito la sostituisce solo quando viene usato', async (t) => {
  const { invita, usa, entra, dentro } = await prepara(t)
  const { cookie } = await usa(await invita(1), SUA)
  const g = await invita(1)
  assert.equal((await entra('Giulia', SUA)).codice, 200)
  await usa(g, 'una frase del tutto nuova')
  assert.deepEqual([(await entra('Giulia', SUA)).codice, (await entra('Giulia', 'una frase del tutto nuova')).codice, await dentro(cookie)], [403, 200, false])
})

test('nome inesistente, password sbagliata, bloccato e senza accesso danno la stessa risposta', async (t) => {
  const { invita, usa, entra, blocca } = await prepara(t)
  await usa(await invita(1), SUA)
  const risposte = [await entra('Giulia', 'sbagliata del tutto'), await entra('Nessuno', SUA), await entra('Marco', SUA)]
  await blocca(1, true)
  risposte.push(await entra('Giulia', SUA))
  for (const r of risposte) assert.deepEqual([r.codice, r.dati], [403, { errore: 'Nome o password non corretti' }])
})

test('il nome non distingue maiuscole, accenti composti e spazi attorno', async (t) => {
  const { db, invita, usa, entra } = await prepara(t)
  db.prepare('UPDATE amico SET nome = ? WHERE id = 1').run('Niccolò')
  await usa(await invita(1), SUA)
  assert.equal((await entra('  NICCOLO\u0300 ', SUA)).codice, 200)
})

test('la password dell\'invito ha almeno 10 caratteri', async (t) => {
  const { invita, usa } = await prepara(t)
  const g = await invita(1)
  assert.equal((await usa(g, 'corta')).codice, 400)
  assert.equal((await usa(g, SUA)).codice, 200, 'l\'invito resta valido')
})

test('nel file non restano password, inviti o gettoni leggibili', async (t) => {
  const { percorso, invita, usa } = await prepara(t)
  const g = await invita(1), altro = await invita(2)
  const { cookie } = await usa(g, SUA)
  const salvato = readFileSync(percorso, 'utf8')
  for (const segreto of [g, altro, SUA, cookie.slice(4)]) assert.ok(!salvato.includes(segreto))
})

test('un nuovo amico non eredita l\'accesso di uno eliminato, nemmeno con lo stesso numero', async (t) => {
  const { db, percorso, chiama, admin, invita, usa, entra, stato, dentro } = await prepara(t)
  const { cookie } = await usa(await invita(2), SUA)
  await chiama('DELETE', '/api/amici/2', { cookie: admin })
  const { dati } = await chiama('POST', '/api/amici', { cookie: admin, corpo: { nome: 'Marco' } })
  assert.equal(dati.id, 2, 'il numero viene davvero riusato')
  assert.deepEqual([(await stato(2)).stato, await dentro(cookie), (await entra('Marco', SUA)).codice], ['no', false, 403])
  assert.equal((db.prepare('SELECT count(*) AS n FROM ospite_chiave').get() as { n: number }).n, 0)
  assert.deepEqual(JSON.parse(readFileSync(percorso, 'utf8')).ospiti, { sessioni: [], persone: {} })
})

test('un ospite non può usare il proprio ingresso per azzerare i tentativi sulla password dell\'amministratore', async (t) => {
  const { chiama, invita, usa, entra } = await prepara(t)
  await usa(await invita(1), SUA)
  const codici: number[] = []
  for (let i = 0; i < 8; i++) {
    codici.push((await chiama('POST', '/api/accesso', { corpo: { password: `prova numero ${i}` }, ip: '9.9.9.9' })).codice)
    await entra('Giulia', SUA, '9.9.9.9')
  }
  assert.deepEqual(codici, [403, 403, 403, 403, 403, 429, 429, 429])
})

test('i tentativi degli ospiti hanno un limite per indirizzo, che non chiude fuori l\'amministratore', async (t) => {
  const { chiama, invita, usa, entra } = await prepara(t)
  await usa(await invita(1), SUA)
  const codici: number[] = []
  for (let i = 0; i < 6; i++) codici.push((await entra(`Nome ${i}`, SUA, '9.9.9.9')).codice)
  assert.deepEqual(codici, [403, 403, 403, 403, 403, 429])
  assert.equal((await chiama('POST', '/api/accesso', { corpo: { password: ADMIN }, ip: '9.9.9.9' })).codice, 200)
})

test('chi insiste su un solo nome da molti indirizzi viene rallentato', async (t) => {
  const { invita, usa, entra } = await prepara(t)
  await usa(await invita(1), SUA)
  for (let i = 0; i < 10; i++) assert.equal((await entra('Giulia', `sbagliata ${i}`)).codice, 403)
  assert.equal((await entra('Giulia', 'sbagliata ancora')).codice, 429)
  // Vale anche per i nomi che non esistono: altrimenti si capirebbe quali ci sono.
  for (let i = 0; i < 10; i++) await entra('Nessuno', `sbagliata ${i}`)
  assert.equal((await entra('Nessuno', 'sbagliata ancora')).codice, 429)
})

test('cambiare password fa uscire gli altri dispositivi dell\'ospite, non gli altri ospiti', async (t) => {
  const { chiama, invita, usa, entra, dentro } = await prepara(t)
  const uno = (await usa(await invita(1), SUA)).cookie, due = (await entra('Giulia', SUA)).cookie, marco = (await usa(await invita(2), 'la frase di Marco')).cookie
  assert.equal((await chiama('PUT', '/api/ospite/password', { cookie: uno, corpo: { attuale: 'non è questa', nuova: 'una frase nuova' } })).codice, 403)
  const r = await chiama('PUT', '/api/ospite/password', { cookie: uno, corpo: { attuale: SUA, nuova: 'una frase nuova' } })
  assert.equal(r.codice, 200)
  assert.deepEqual([await dentro(r.cookie), await dentro(uno), await dentro(due), await dentro(marco)], [true, false, false, true])
  assert.equal((await entra('Giulia', 'una frase nuova')).codice, 200)
})

test('a ospiti spenti l\'app resta quella di prima', async (t) => {
  const { chiama, admin } = await prepara(t, false)
  assert.equal((await chiama('GET', '/api/accesso')).dati.ospiti, false)
  assert.deepEqual((await chiama('GET', '/api/ospiti', { cookie: admin })).dati, { attivi: false, persone: [] })
  assert.equal((await chiama('POST', '/api/ospiti/1/invito', { cookie: admin })).codice, 409)
  for (const [url, corpo] of [['/api/accesso/ospite', { nome: 'Giulia', password: SUA }], ['/api/accesso/invito', { gettone: 'a'.repeat(43) }], ['/api/accesso/invito/usa', { gettone: 'a'.repeat(43), password: SUA }]] as const) assert.equal((await chiama('POST', url, { corpo })).codice, 404, url)
})

test('spegnere gli ospiti chiude fuori anche chi era già entrato', async (t) => {
  const acceso = await prepara(t)
  const { cookie } = await acceso.usa(await acceso.invita(1), SUA)
  const app = creaApp(acceso.db, { dist: 'niente', hostAmmessi: ['nas'], radici: { locale: '', archivio: '' }, accesso: { percorso: acceso.percorso, codice: '' }, ospiti: false, cerca: async () => [] })
  assert.equal((await app.inject({ url: '/api/ospite/io', headers: { host: 'nas', cookie } })).statusCode, 401)
})

test('bloccare un ospite interrompe il video che sta guardando', async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-iv-'))
  writeFileSync(join(cartella, 'Alfa - 01.mp4'), Buffer.alloc(60 * 1024 * 1024))
  const db = apriDb(':memory:')
  db.exec("INSERT INTO amico (id, nome) VALUES (1, 'Giulia'); INSERT INTO file (id, luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, visto_il) VALUES (1, 'archivio', 'Alfa - 01.mp4', 'g', 'Alfa', '', 1, 0, 1, 0)")
  const accesso = apriAccesso(join(cartella, 'accesso.json'))
  const app = Fastify()
  proteggi(app, accesso, new Set([ROTTA_VIDEO]), db, true)
  const video = rotteVideo(app, db, discoDiretto({ locale: '', archivio: cartella }))
  await app.listen({ port: 0, host: '127.0.0.1' })
  t.after(async () => { await app.close(); rmSync(cartella, { recursive: true }) })
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0]
  const admin = cookie(await app.inject({ method: 'POST', url: '/api/accesso', payload: { password: ADMIN, codice: accesso.codice } }))
  const { gettone } = (await app.inject({ method: 'POST', url: '/api/ospiti/1/invito', headers: { cookie: admin } })).json()
  const giulia = cookie(await app.inject({ method: 'POST', url: '/api/accesso/invito/usa', payload: { gettone, password: SUA } }))
  const guarda = async (url: string, c: string) => {
    let byte = 0
    const esito = Promise.withResolvers<string>(), partito = Promise.withResolvers<void>()
    get({ port: (app.server.address() as AddressInfo).port, path: url, headers: { cookie: c } }, (r) => {
      // Si legge un pezzo e ci si ferma, come fa un lettore che ha riempito la memoria.
      r.once('data', (d) => { byte += d.length; r.pause(); partito.resolve(); setTimeout(() => r.on('data', (x) => { byte += x.length }).resume(), 400) })
      r.on('end', () => esito.resolve(byte === 60 * 1024 * 1024 ? 'intero' : 'troncato')).on('error', () => esito.resolve('interrotto'))
    }).on('error', () => esito.resolve('rifiutato'))
    await partito.promise
    return esito.promise
  }
  const suo = guarda((await video.collega(1, 1)).url, giulia), mio = guarda((await video.collega(1, null)).url, admin)
  await new Promise((ok) => setTimeout(ok, 150))
  await app.inject({ method: 'PUT', url: '/api/ospiti/1/blocco', headers: { cookie: admin }, payload: { bloccato: true } })
  assert.deepEqual([await suo, await mio], ['interrotto', 'intero'])
})

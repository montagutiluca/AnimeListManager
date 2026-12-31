import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, truncateSync, writeFileSync } from 'node:fs'
import { request, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { creaPosti } from '../server/posti.ts'
import { casa } from './aiuti-ospiti.ts'

function prepara(t: TestContext) {
  const c = casa(t)
  c.titolo(1, 'Alfa', { episodi: 4, file: ['a mkv 1', 'a mkv 2-3', 'a mkv 4', 'l mkv 5'] })
  c.titolo(2, 'Beta', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['a mp4 1'] })
  c.titolo(3, 'Gamma', { file: ['a avi 1', 'l mkv 2'] })
  type Chi = typeof c.giulia
  const apri = (chi: Chi, id = 1, episodio = 1) => chi('POST', `/ospite/titoli/${id}/apri`, { episodio })
  const a = async (chi: Chi, secondi: number, episodio = 1, id = 1) => (await chi('POST', `/ospite/titoli/${id}/video`, { episodio, secondi, durata: 1000 })).dati
  const mia = async (chi: Chi, id = 1) => (await chi('GET', `/ospite/titoli/${id}`)).dati.mia
  const video = async (chi: Chi, url: string) => (await chi('GET', url.replace('/api', ''))).codice
  return { ...c, apri, a, mia, video }
}

test('un ospite apre un episodio del catalogo e lo guarda', async (t) => {
  const { giulia, apri, video } = prepara(t)
  const r = await apri(giulia)
  assert.equal(r.codice, 200)
  const { url, ...resto } = r.dati
  assert.deepEqual(resto, { episodio: 1, fino: 1, inizio: 0, conta: true })
  assert.match(url, /^\/api\/video\/[\w-]{32}\/video\.mkv$/)
  assert.equal(await video(giulia, url), 200)
  assert.doesNotMatch(r.testo, /riservato|Alfa/)
})

test('non si apre ciò che è fuori dal catalogo, assente dal NAS o illeggibile per il browser', async (t) => {
  const { giulia, admin, apri } = prepara(t)
  assert.deepEqual([(await apri(giulia, 999)).codice, (await apri(giulia, 1, 5)).codice, (await apri(giulia, 3, 2)).codice, (await apri(giulia, 3, 1)).codice], [404, 404, 404, 409])
  await giulia('POST', '/ospite/lista', { id: 1 })
  await admin('PUT', '/anime/1/visibile', { visibile: false })
  assert.equal((await apri(giulia)).codice, 404)
})

test('un episodio iniziato su un dispositivo riprende su un altro', async (t) => {
  const { giulia, marco, apri, a, mia } = prepara(t)
  await apri(giulia)
  assert.deepEqual(await a(giulia, 400), { visto: false })
  const m = await mia(giulia)
  assert.deepEqual([m.stato, m.episodio, m.ripresa], ['in_corso', 0, { secondi: 400, durata: 1000 }])
  assert.equal((await apri(giulia)).dati.inizio, 395)
  assert.equal((await apri(marco)).dati.inizio, 0)
  assert.equal(await mia(marco), null)
})

test('pochi secondi non bastano per mettere un titolo in lista', async (t) => {
  const { giulia, a, mia } = prepara(t)
  await a(giulia, 5)
  assert.equal(await mia(giulia), null)
})

test('alla fine l\'episodio risulta visto e si passa al prossimo', async (t) => {
  const { giulia, a, mia } = prepara(t)
  await a(giulia, 300)
  assert.deepEqual(await a(giulia, 900), { visto: true })
  let m = await mia(giulia)
  assert.deepEqual([m.stato, m.episodio, m.ripresa, m.prossimo], ['in_corso', 1, null, { episodio: 2, fino: 3, web: true, avviso: null }])
  // Un file con due episodi li fa vedere tutti e due.
  await a(giulia, 950, 2)
  assert.equal((await mia(giulia)).episodio, 3)
  await a(giulia, 950, 4)
  m = await mia(giulia)
  assert.deepEqual([m.stato, m.episodio], ['completato', 4])
})

test('un film visto risulta completato', async (t) => {
  const { giulia, a, mia } = prepara(t)
  await a(giulia, 950, 1, 2)
  assert.equal((await mia(giulia, 2)).stato, 'completato')
})

test('riguardare un episodio o saltarne uno non cambia l\'avanzamento', async (t) => {
  const { giulia, apri, a, mia } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { episodio: 1 })
  assert.deepEqual([(await apri(giulia, 1, 1)).dati.conta, (await apri(giulia, 1, 2)).dati.conta, (await apri(giulia, 1, 4)).dati.conta], [false, true, false])
  await a(giulia, 950, 1); await a(giulia, 950, 4); await a(giulia, 500, 4)
  const m = await mia(giulia)
  assert.deepEqual([m.episodio, m.ripresa], [1, null])
})

test('chi ricomincia un titolo in pausa o tolto dalla lista lo ritrova in corso', async (t) => {
  const { giulia, a, mia } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { stato: 'in_pausa' })
  await a(giulia, 50)
  assert.equal((await mia(giulia)).stato, 'in_corso')
  await giulia('DELETE', '/ospite/lista/1')
  await a(giulia, 60)
  assert.equal((await mia(giulia)).stato, 'in_corso')
})

test('la visione di un ospite non tocca quella dell\'amministratore', async (t) => {
  const { giulia, a, db } = prepara(t)
  const prima = JSON.stringify(db.prepare('SELECT * FROM visione').all())
  await a(giulia, 300); await a(giulia, 950)
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM visione').all()), prima)
  assert.equal((db.prepare('SELECT (SELECT count(*) FROM ripresa) + (SELECT count(*) FROM visto) AS n').get() as { n: number }).n, 0)
})

test('un ospite guarda un video per volta: vale l\'ultimo aperto', async (t) => {
  const { giulia, apri, video } = prepara(t)
  const pc = (await apri(giulia)).dati.url, telefono = (await apri(giulia)).dati.url
  assert.deepEqual([await video(giulia, telefono), await video(giulia, pc), await video(giulia, telefono)], [200, 409, 200])
})

test('oltre il massimo di video insieme si aspetta che un posto si liberi', async (t) => {
  const { giulia, marco, sara, paolo, admin, apri, video } = prepara(t)
  const url = (await apri(giulia)).dati.url
  await apri(marco); await apri(sara)
  const r = await apri(paolo)
  assert.equal(r.codice, 409)
  assert.match(r.dati.errore, /3 video/)
  assert.equal((await apri(giulia, 2)).codice, 200, 'chi ha già un posto lo tiene')
  // Chiudere un collegamento vecchio non libera il posto di quello nuovo.
  await giulia('POST', '/ospite/video/chiuso', { url })
  assert.equal((await apri(paolo)).codice, 409)
  await marco('POST', '/ospite/video/chiuso', { url: (await apri(marco)).dati.url })
  const suo = await apri(paolo)
  assert.equal(await video(paolo, suo.dati.url), 200)
  await admin('PUT', '/visibilita', { video: 4 })
  assert.equal((await apri(marco)).codice, 200)
})

test('un ospite non chiude il video di un altro', async (t) => {
  const { giulia, marco, sara, paolo, apri } = prepara(t)
  const { url } = (await apri(giulia)).dati
  await apri(marco); await apri(sara)
  await paolo('POST', '/ospite/video/chiuso', { url })
  assert.equal((await apri(paolo)).codice, 409)
})

test('un posto fermo da due minuti si libera, e chi torna lo riprende se c\'è spazio', () => {
  let ora = 0
  const p = creaPosti(() => 1, () => ora)
  assert.equal(p.prendi(1, 'a'), true)
  assert.equal(p.prendi(2, 'b'), false)
  ora = 90_000
  assert.equal(p.prendi(1, 'a'), true)
  ora = 200_000
  assert.equal(p.prendi(2, 'b'), false)
  ora = 211_000
  assert.equal(p.prendi(2, 'b'), true)
  assert.equal(p.prendi(1, 'a'), false)
  p.lascia(2, 'altro')
  assert.equal(p.prendi(1, 'a'), false)
  p.lascia(2, 'b')
  assert.equal(p.prendi(1, 'a'), true)
})

test('aprire su un altro dispositivo interrompe subito il video in corso', async (t) => {
  const { giulia, app, cartella, apri } = prepara(t)
  truncateSync(join(cartella, 'Alfa riservato 1.mkv'), 64 * 1024 * 1024)
  const { url } = (await apri(giulia)).dati
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as AddressInfo
  const richiesta = request({ port, host: '127.0.0.1', path: url, headers: { host: 'nas', cookie: giulia.cookie } })
  richiesta.on('error', () => {})
  richiesta.end()
  const [risposta] = await once(richiesta, 'response') as [IncomingMessage]
  risposta.on('error', () => {})
  assert.equal(risposta.statusCode, 200)
  await once(risposta, 'readable')
  const chiuso = new Promise((ok) => risposta.once('close', ok))
  await apri(giulia)
  risposta.resume()
  await Promise.race([chiuso, new Promise((_, no) => setTimeout(no, 3000, new Error('il video è ancora aperto')).unref())])
  assert.equal(risposta.complete, false)
})

test('speciali: al loro posto nella scheda, si aprono solo da chi può', async (t) => {
  const { giulia, admin, db, titolo, cartella } = prepara(t)
  titolo(20, 'Rotta', { tipo: 'telefilm', episodi: 5, file: ['a mp4 1', 'a mp4 2', 'a mp4 3', 'a mp4 4', 'a mp4 5'] })
  db.exec('INSERT INTO stagione_video (anime_id, numero, episodi) VALUES (20, 1, 2), (20, 2, 3)')
  // stagione, episodio dopo cui si guarda (già contato dall'inizio della serie), nome
  const aggiungi = (anime: number, stagione: number, dopo: number, nome: string, luogo = 'archivio') => {
    const percorso = `riservato/${nome}`
    mkdirSync(join(cartella, 'riservato'), { recursive: true })
    writeFileSync(join(cartella, percorso), '0123456789')
    const { id } = db.prepare("INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, fino, visto_il, riepilogo) VALUES (?,?,'s','x','',?,0,?,?,0,1) RETURNING id").get(luogo, percorso, stagione, dopo, dopo) as { id: number }
    db.prepare('INSERT INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,?)').run(luogo, percorso, anime, dopo)
    return id
  }
  const ponte = aggiungi(20, 2, 3, 'Rotta - 2x02 (S2) - Il ponte [SUB ITA].mp4')
  const faro = aggiungi(20, 2, 3, 'Rotta - 2x02 (S1) - Il faro.mp4')
  const prologo = aggiungi(20, 1, 0, 'Rotta - 1x00 - Prologo.mp4')
  const vecchio = aggiungi(20, 2, 4, 'Rotta - 2x03 (S1) - Nastro.avi')
  const fuori = aggiungi(20, 0, 1, '00x001 - Dietro le quinte.mp4')
  const delPc = aggiungi(20, 2, 4, 'Rotta - 2x03 (S2) - Solo in casa.mp4', 'locale')
  const riassunto = aggiungi(1, 1, 1, 'Alfa segreto - 1x01R - Il riassunto.mp4')

  const s = (await giulia('GET', '/ospite/titoli/20'))
  assert.deepEqual(s.dati.speciali, [
    { id: prologo, dopo: 0, stagione: 1, titolo: 'Prologo', web: true, avviso: null },
    { id: faro, dopo: 3, stagione: 2, titolo: 'Il faro', web: true, avviso: null },
    { id: ponte, dopo: 3, stagione: 2, titolo: 'Il ponte', web: true, avviso: null },
    { id: vecchio, dopo: 4, stagione: 2, titolo: 'Nastro', web: false, avviso: null },
    { id: fuori, dopo: 1, stagione: 0, titolo: 'Dietro le quinte', web: true, avviso: null },
  ])
  assert.equal(/riservato|\.mp4|SUB ITA/.test(s.testo), false, 'il nome del file non esce')
  assert.equal(s.dati.presenti.length, 5)
  assert.deepEqual((await admin('GET', '/come-ospite/titoli/20')).dati.speciali, s.dati.speciali)
  assert.deepEqual((await giulia('GET', '/ospite/titoli/1')).dati.speciali, [{ id: riassunto, dopo: 1, stagione: null, titolo: 'Il riassunto', web: true, avviso: null }])

  const speciale = (titolo: number, id: number) => giulia('POST', `/ospite/titoli/${titolo}/apri`, { speciale: id })
  const r = await speciale(20, faro)
  assert.deepEqual([r.codice, r.dati.episodio, r.dati.inizio, r.dati.conta], [200, 3.5, 0, true])
  assert.equal(/riservato|faro/i.test(r.testo), false)
  const normale = (db.prepare("SELECT file_id AS id FROM collegamento WHERE anime_id = 20 LIMIT 1").get() as { id: number }).id
  // Di un altro titolo, un episodio normale, un file del PC, uno inesistente: nessuno passa da qui.
  assert.deepEqual([(await speciale(1, faro)).codice, (await speciale(20, normale)).codice, (await speciale(20, delPc)).codice, (await speciale(20, 99999)).codice, (await speciale(20, vecchio)).codice], [404, 404, 404, 404, 409])
  assert.equal((await giulia('POST', '/ospite/titoli/20/apri', {})).codice, 400)
  assert.equal((await giulia('POST', '/ospite/titoli/20/apri', { episodio: 1, speciale: faro })).codice, 400)
  // Aprirlo, da solo, non aggiunge il titolo alla lista e non segna nulla.
  assert.equal((db.prepare('SELECT count(*) AS n FROM ospite_visione WHERE anime_id = 20').get() as { n: number }).n, 0)
  db.exec('INSERT INTO catalogo_nascosto VALUES (20)')
  assert.equal((await speciale(20, faro)).codice, 404)
})

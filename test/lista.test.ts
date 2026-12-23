import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { episodiUsciti, importa, leggiLista, leggiXml } from '../server/lista.ts'
import { confronta } from '../server/confronto.ts'
import { testoSemplice, type CercaPerId, type Media } from '../server/anilist.ts'

const media = (n: number, extra: Partial<Media> = {}): Media => ({
  id: n + 1000, idMal: n, title: { romaji: `Romaji ${n}`, english: null }, format: 'TV', status: 'FINISHED', episodes: 12,
  seasonYear: 2020, season: null, coverImage: null, description: null, genres: ['Action'], nextAiringEpisode: null,
  relations: null, ...extra,
})

// Il 99 non esiste su AniList; il 3 è in corso, senza un totale di episodi.
const cerca: CercaPerId = async (campo, ids) =>
  ids.map((i) => (campo === 'idMal_in' ? i : i - 1000)).filter((n) => n !== 99)
    .map((n) => media(n, n === 3 ? { episodes: null, status: 'RELEASING' } : {}))

const voce = (n: number, titolo: string, stato: string, ep: number, altro = '') =>
  `<anime><series_animedb_id>${n}</series_animedb_id><series_title><![CDATA[${titolo}]]></series_title>` +
  `<my_watched_episodes>${ep}</my_watched_episodes><my_score>0</my_score><my_status>${stato}</my_status>${altro}</anime>`
const xml = (...v: string[]) => `<?xml version="1.0"?><myanimelist>${v.join('')}</myanimelist>`

async function prepara() {
  const db = apriDb(':memory:')
  await importa(db, xml(
    voce(1, 'A & B (ITA)', 'Watching', 10),
    voce(2, '86', 'Completed', 12, '<my_times_watched>2</my_times_watched>'),
    voce(3, 'Infinita', 'Plan to Watch', 0),
  ), cerca)
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici: { locale: '', archivio: '' }, cerca })
  const chiama = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { host: 'localhost' } })
  const di = (mal: number) => leggiLista(db).filter((v) => v.anime.malId === mal)
  return { db, app, chiama, di }
}

test('importazione: dati, lingua e rewatch precedenti', async () => {
  const { di } = await prepara()
  const [a] = di(1)
  assert.deepEqual([a.anime.titolo, a.anime.originale], ['Romaji 1', 'A & B'])
  assert.deepEqual([a.lingua, a.episodio, a.voto], ['ita', 10, null])
  assert.equal(di(2)[0].rewatch_precedenti, 2)
  assert.equal(di(2)[0].anime.originale, '86')
})

test('reimportare non sovrascrive i progressi e segnala i non trovati', async () => {
  const { db, chiama, di } = await prepara()
  await chiama('POST', `/api/visioni/${di(1)[0].id}/avanza`, { delta: 1 })
  const nuovo = xml(voce(1, 'A', 'Watching', 2), voce(5, 'Nuova', 'Dropped', 1), voce(99, 'Ignota', 'Dropped', 1))
  assert.deepEqual(await importa(db, nuovo, cerca), { totali: 3, aggiunte: 1, giaPresenti: 1, nonTrovate: ['Ignota'] })
  assert.equal(di(1)[0].episodio, 11)
})

test('file non validi vengono rifiutati', () => {
  assert.throws(() => leggiXml('<a><b></a>'), /XML valido/)
  assert.throws(() => leggiXml('<a/>'), /MyAnimeList/)
  assert.throws(() => leggiXml(xml(voce(1, 'X', 'Boh', 1))), /Stato sconosciuto/)
})

test('avanzamento: inizio, completamento e ritorno indietro', async () => {
  const { chiama, di } = await prepara()
  const id = di(1)[0].id
  await chiama('POST', `/api/visioni/${id}/avanza`, { delta: 1 })
  await chiama('POST', `/api/visioni/${id}/avanza`, { delta: 1 })
  assert.deepEqual([di(1)[0].stato, di(1)[0].episodio], ['completato', 12])
  assert.ok(di(1)[0].finita_il)
  await chiama('POST', `/api/visioni/${id}/avanza`, { delta: 1 })
  assert.equal(di(1)[0].episodio, 12)
  await chiama('POST', `/api/visioni/${id}/avanza`, { delta: -1 })
  assert.deepEqual([di(1)[0].stato, di(1)[0].finita_il], ['in_corso', null])
  await chiama('POST', `/api/visioni/${di(3)[0].id}/avanza`, { delta: 1 })
  assert.equal(di(3)[0].stato, 'in_corso')
  assert.ok(di(3)[0].iniziata_il)
})

test('il rewatch ha un avanzamento separato', async () => {
  const { chiama, di } = await prepara()
  const { id } = (await chiama('POST', `/api/anime/${di(2)[0].anime_id}/visioni`, { rewatch: true })).json()
  await chiama('POST', `/api/visioni/${id}/avanza`, { delta: 1 })
  assert.deepEqual(di(2).map((v) => [v.stato, v.episodio, v.rewatch]), [['completato', 12, 0], ['in_corso', 1, 1]])
  await chiama('DELETE', `/api/visioni/${id}`)
  assert.equal(di(2).length, 1)
})

test('amici: assegnazione, duplicati, eliminazione', async () => {
  const { chiama, di } = await prepara()
  const amico = (await chiama('POST', '/api/amici', { nome: ' Marco ' })).json()
  assert.equal(amico.nome, 'Marco')
  assert.equal((await chiama('POST', '/api/amici', { nome: 'marco' })).statusCode, 409)
  await chiama('PATCH', `/api/visioni/${di(1)[0].id}`, { amici: [amico.id] })
  assert.deepEqual(di(1)[0].amici, [amico.id])
  await chiama('DELETE', `/api/amici/${amico.id}`)
  assert.deepEqual(di(1)[0].amici, [])
})

test('voto e note: si possono impostare e togliere', async () => {
  const { chiama, di } = await prepara()
  const url = `/api/visioni/${di(1)[0].id}`
  await chiama('PATCH', url, { voto: 8, note: 'Bello' })
  assert.deepEqual([di(1)[0].voto, di(1)[0].note], [8, 'Bello'])
  assert.equal((await chiama('PATCH', url, { voto: null, lingua: null })).statusCode, 200)
  assert.deepEqual([di(1)[0].voto, di(1)[0].lingua, di(1)[0].note], [null, null, 'Bello'])
})

test('valori non validi e richieste da altri siti sono rifiutati', async () => {
  const { app, chiama, di } = await prepara()
  const url = `/api/visioni/${di(1)[0].id}`
  assert.equal((await chiama('PATCH', url, { episodio: 13 })).statusCode, 400)
  assert.equal((await chiama('PATCH', url, { voto: 11 })).statusCode, 400)
  assert.equal((await chiama('PATCH', url, { stato: 'boh' })).statusCode, 400)
  assert.equal((await chiama('PATCH', '/api/visioni/9999', { voto: 5 })).statusCode, 404)
  assert.equal((await app.inject({ url: '/api/lista', headers: { host: 'localhost', origin: 'https://altro.example' } })).statusCode, 403)
  assert.equal((await app.inject({ url: '/api/lista', headers: { host: 'altro.example' } })).statusCode, 403)
})

test('aggiungere due volte lo stesso anime viene rifiutato', async () => {
  const { chiama } = await prepara()
  assert.equal((await chiama('POST', '/api/anime', { anilistId: 1007, stato: 'da_guardare' })).statusCode, 200)
  assert.equal((await chiama('POST', '/api/anime', { anilistId: 1007, stato: 'da_guardare' })).statusCode, 409)
})

test('episodi usciti e pulizia della sinossi', () => {
  const base = { episodi: 24, stato_uscita: 'RELEASING', prossimo_ep: 5, prossimo_il: 1000 }
  assert.equal(episodiUsciti(base, 500), 4)
  assert.equal(episodiUsciti(base, 1500), 5)
  assert.equal(episodiUsciti({ ...base, stato_uscita: 'FINISHED' }), 24)
  assert.equal(testoSemplice('Uno<br><br>\n<i>Due</i> &amp; tre'), 'Uno\nDue & tre')
})

test('confronto: trova le differenze senza modificare nulla', async () => {
  const { db, di } = await prepara()
  const prima = JSON.stringify(leggiLista(db))
  const r = confronta(db, xml(
    voce(1, 'A & B (ITA)', 'Watching', 11), // avanti su AnimeWorld
    voce(2, '86', 'Watching', 3), // indietro: non va consigliato
    voce(7, 'Nuova', 'Plan to Watch', 0),
  ))
  assert.equal(JSON.stringify(leggiLista(db)), prima)
  assert.deepEqual(r.diversi.map((d) => [d.malId, d.campi]), [
    [1, [{ campo: 'avanzamento', consigliato: true }]],
    [2, [{ campo: 'avanzamento', consigliato: false }]],
  ])
  assert.deepEqual(r.soloAnimeworld.map((v) => v.malId), [7])
  assert.deepEqual(r.soloApp.map((v) => v.id), [di(3)[0].id])
  assert.equal(r.uguali, 0)
})

test('confronto: un voto messo solo nell\'app non viene consigliato per la cancellazione', async () => {
  const { db, chiama, di } = await prepara()
  await chiama('PATCH', `/api/visioni/${di(1)[0].id}`, { voto: 8 })
  const r = confronta(db, xml(voce(1, 'A & B', 'Watching', 10)))
  assert.deepEqual(r.diversi[0].campi, [{ campo: 'voto', consigliato: false }])
})

test('confronto: applica solo i campi scelti e lascia stare il rewatch', async () => {
  const { chiama, di } = await prepara()
  await chiama('PATCH', `/api/visioni/${di(1)[0].id}`, { voto: 8 })
  await chiama('POST', `/api/anime/${di(2)[0].anime_id}/visioni`, { rewatch: true })
  const file = xml(voce(1, 'A & B', 'Completed', 12), voce(2, '86', 'Dropped', 4), voce(7, 'Nuova', 'Watching', 2), voce(8, 'Altra', 'Watching', 2))
  const r = await chiama('POST', '/api/applica', {
    xml: file, nuovi: [7], campi: [{ malId: 1, campo: 'avanzamento' }, { malId: 2, campo: 'avanzamento' }],
  })
  assert.deepEqual(r.json(), { aggiornati: 2, aggiunti: 1, nonTrovati: [] })
  assert.deepEqual([di(1)[0].stato, di(1)[0].episodio, di(1)[0].voto], ['completato', 12, 8])
  assert.deepEqual(di(2).map((v) => [v.stato, v.episodio, v.rewatch]), [['droppato', 4, 0], ['in_corso', 0, 1]])
  assert.equal(di(7)[0].episodio, 2)
  assert.equal(di(8).length, 0)
})

test('annulla: un avanzamento torna esattamente com\'era', async () => {
  const { chiama, di } = await prepara()
  const prima = di(3)[0]
  await chiama('POST', `/api/visioni/${prima.id}/avanza`, { delta: 1 })
  const { stato, episodio, iniziata_il, finita_il, vista_il } = prima
  await chiama('PUT', `/api/visioni/${prima.id}/posizione`, { stato, episodio, iniziata_il, finita_il, vista_il })
  assert.deepEqual(di(3)[0], prima)
})

test('confronto: a parità di episodi, completato su AnimeWorld viene consigliato', async () => {
  const { db, chiama, di } = await prepara()
  await chiama('PATCH', `/api/visioni/${di(1)[0].id}`, { episodio: 12, stato: 'in_corso' })
  assert.deepEqual(confronta(db, xml(voce(1, 'A & B', 'Completed', 12))).diversi[0].campi, [{ campo: 'avanzamento', consigliato: true }])
})

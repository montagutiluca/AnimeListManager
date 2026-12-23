import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { salvaMedia, type CercaPerId, type Media } from '../server/anilist.ts'
import { creaVisione, leggiLista } from '../server/lista.ts'
import { aggiornaSerie } from '../server/serie.ts'
import { creaTesti, scegliEpisodi, type Chiedi, type EpisodioTmdb, type Regola } from '../server/tmdb.ts'

const g = (d: string) => { const [year, month, day] = d.split('-').map(Number); return { year, month, day } }
const media = (id: number, english: string, extra: Partial<Media> = {}, legami: [string, number][] = []): Media => ({
  id, idMal: id, title: { romaji: `Romaji ${id}`, english }, format: 'TV', status: 'FINISHED', episodes: 12, seasonYear: 2020 + id, season: null,
  coverImage: null, description: 'English text', genres: [], nextAiringEpisode: null,
  relations: { edges: legami.map(([relationType, n]) => ({ relationType, node: { id: n, type: 'ANIME', format: 'TV', seasonYear: null, title: { romaji: 'x' } } })) },
  ...extra,
})
/** Episodi settimanali a partire da una data. */
const settimane = (da: string, n: number): EpisodioTmdb[] => Array.from({ length: n }, (_, i) =>
  ({ name: `Titolo ${da} ${i + 1}`, overview: `Trama ${i + 1}`, air_date: new Date(Date.parse(da) + i * 7 * 86_400_000).toISOString().slice(0, 10) }))
const regola = (r: Partial<Regola>): Regola => ({ stagione: 1, primo: null, episodi: 12, inizio: null, fine: null, haSeguito: false, ...r })
const scegli = async (stagioni: Record<number, EpisodioTmdb[]>, r: Partial<Regola>) => {
  const s = await scegliEpisodi(Object.keys(stagioni).map(Number), async (n) => stagioni[n], regola(r))
  return s.length ? `${s[0].stagione}x${s[0].indice + 1}-${s.at(-1)!.stagione}x${s.at(-1)!.indice + 1} (${s.length})` : 'nessuno'
}

test('episodi: seconda stagione dentro la prima di TMDB', async () => {
  const unica = { 1: [...settimane('2023-10-22', 24), ...settimane('2025-01-10', 24)] }
  assert.equal(await scegli(unica, { episodi: 24, inizio: '2023-10-22' }), '1x1-1x24 (24)')
  assert.equal(await scegli(unica, { episodi: 24, inizio: '2025-01-10' }), '1x25-1x48 (24)')
  assert.equal(await scegli(unica, { episodi: 24, inizio: '2025-01-10', primo: 3 }), '1x3-1x26 (24)')
})

test('episodi: stagione non ancora su TMDB e anteprime', async () => {
  const uno = { 1: settimane('2024-01-01', 12) }
  assert.equal(await scegli(uno, { inizio: '2025-01-01' }), 'nessuno')
  assert.equal(await scegli(uno, { inizio: '2024-01-15', episodi: 13 }), '1x1-1x12 (12)')
})

test('episodi: serie lunga divisa in più stagioni, ma non il seguito', async () => {
  const lunga = { 0: settimane('1999-01-01', 5), 1: settimane('1999-10-20', 61), 2: settimane('2001-01-01', 16) }
  assert.equal(await scegli(lunga, { stagione: null, episodi: null, inizio: '1999-10-20' }), '1x1-2x16 (77)')
  assert.equal(await scegli(lunga, { episodi: 77, inizio: '1999-10-20', fine: '2001-05-01' }), '1x1-2x16 (77)')
  assert.equal(await scegli({ 1: settimane('2020-01-01', 12), 2: settimane('2021-01-01', 12) }, { episodi: 13, inizio: '2020-01-01', fine: '2020-04-01' }), '1x1-1x12 (12)')
})

test('episodi: stagioni rinumerate, prologo tra gli speciali, episodi raggruppati', async () => {
  const due = { 1: settimane('2015-10-03', 12), 2: settimane('2016-04-02', 12) }
  assert.equal(await scegli(due, { inizio: '2016-04-02' }), '2x1-2x12 (12)')
  assert.equal(await scegli(due, { stagione: 8, inizio: '2016-04-02' }), '2x1-2x12 (12)')
  assert.equal(await scegli(due, { stagione: 8, inizio: '2016-04-02', manuale: true }), 'nessuno')
  const prologo = { 0: settimane('2016-07-03', 1), 1: settimane('2016-07-10', 12) }
  assert.equal(await scegli(prologo, { episodi: 13, inizio: '2016-07-03', fine: '2016-09-25' }), '0x1-1x12 (13)')
  assert.equal(await scegli({ 1: settimane('2016-07-11', 24) }, { episodi: 120, inizio: '2016-07-04', fine: '2016-12-26' }), 'nessuno')
})

async function prepara() {
  const schede = [
    media(1, 'Alpha', { startDate: g('2023-10-22') }, [['SEQUEL', 2]]),
    media(2, 'Alpha Season 2', { startDate: g('2025-01-10') }, [['PREQUEL', 1], ['SEQUEL', 3]]),
    media(3, 'Alpha Season 3', { status: 'NOT_YET_RELEASED', seasonYear: 2026 }, [['PREQUEL', 2]]),
  ]
  const cerca: CercaPerId = async (_c, ids) => schede.filter((m) => ids.includes(m.id))
  const db = apriDb(':memory:')
  const id = salvaMedia(db, schede[0])
  const v = creaVisione(db, id, { stato: 'in_corso' })
  const chiesti: string[] = []
  const tmdb = (): Chiedi => async (p, lingua) => {
    chiesti.push(`${p} ${lingua}`)
    if (p === '/tv/50') return { name: 'La storia di Alfa', overview: 'Sinossi italiana', seasons: [{ season_number: 1 }] }
    if (p !== '/tv/50/season/1') return p === '/configuration' ? {} : null
    const eps = settimane('2023-10-22', 24)
    if (lingua === 'it-IT') eps[1] = { ...eps[1], name: 'Episodio 2', overview: '' }
    else eps[1] = { ...eps[1], name: 'Second', overview: 'English plot' }
    return { overview: '', episodes: eps }
  }
  const testi = creaTesti(db, { cerca, chiedi: tmdb, mappa: async () => new Map([1, 2].map((n) => [n, { tipo: 'tv' as const, id: 50, stagione: 1 }])) })
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici: { locale: '', archivio: '' }, cerca, testi })
  const chiama = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, corpo: r.json(), testo: r.body }
  }
  return { db, id, v, cerca, testi, chiama, chiesti }
}
const CHIAVE = 'a'.repeat(32)

test('testi: italiano, ripiego sull\'inglese e correzioni a mano', async () => {
  const { db, id, testi, chiama, chiesti } = await prepara()
  await testi.aggiorna()
  assert.equal(chiesti.length, 0, 'senza chiave non parte nulla')
  let s = (await chiama('GET', `/anime/${id}`)).corpo
  assert.deepEqual([s.sinossi, s.sinossiInglese, s.chiaveTmdb], ['English text', true, false])

  assert.equal((await chiama('PUT', '/impostazioni/tmdb', { chiave: 'corta' })).codice, 400)
  assert.equal((await chiama('PUT', '/impostazioni/tmdb', { chiave: CHIAVE })).codice, 200)
  await testi.aggiorna()
  const imp = await chiama('GET', '/impostazioni')
  assert.equal(imp.testo.includes(CHIAVE), false, 'la chiave non torna mai al browser')
  assert.deepEqual([imp.corpo.tmdb.presente, imp.corpo.conSinossi, imp.corpo.conEpisodi], [true, 1, 1])

  s = (await chiama('GET', `/anime/${id}`)).corpo
  assert.deepEqual([s.sinossi, s.sinossiInglese, s.episodi.length], ['Sinossi italiana', false, 12])
  assert.deepEqual(s.episodi[1], { numero: 2, titolo: 'Second', trama: 'English plot', inglese: 1, data: '2023-10-29' })
  assert.equal(leggiLista(db)[0].anime.titolo, 'La storia di Alfa')

  await chiama('PUT', `/anime/${id}/sinossi`, { testo: 'Mia' })
  assert.equal((await chiama('GET', `/anime/${id}`)).corpo.sinossi, 'Mia')
  await chiama('PUT', `/anime/${id}/sinossi`, { testo: ' ' })

  const link = 'https://www.themoviedb.org/tv/50-alfa/season/1?language=it'
  assert.equal((await chiama('PUT', `/anime/${id}/tmdb`, { url: link, primo: 13 })).corpo.episodi, 12)
  s = (await chiama('GET', `/anime/${id}`)).corpo
  assert.equal(s.episodi[0].titolo, 'Titolo 2023-10-22 13')
  assert.deepEqual(s.tmdb, { url: 'https://www.themoviedb.org/tv/50/season/1', primo: 13, manuale: true })
  assert.equal((await chiama('PUT', `/anime/${id}/tmdb`, { url: 'https://esempio.com/tv/50', primo: null })).codice, 400)
  await chiama('PUT', `/anime/${id}/tmdb`, { url: '', primo: null })
  s = (await chiama('GET', `/anime/${id}`)).corpo
  assert.deepEqual([s.sinossi, s.episodi[0].titolo, s.tmdb.manuale], ['Sinossi italiana', 'Titolo 2023-10-22 1', false])
})

test('stagioni: la terza si scopre dalla seconda; aggiungi e ignora', async () => {
  const { db, id, v, cerca, chiama } = await prepara()
  await aggiornaSerie(db, cerca)
  const serie = async () => (await chiama('GET', `/anime/${id}`)).corpo.serie.map((x: { anilistId: number; animeId: number | null }) => [x.anilistId, x.animeId !== null])
  assert.deepEqual(await serie(), [[1, true], [2, false], [3, false]])
  const mancanti = async () => (await chiama('GET', '/mancanti')).corpo
  assert.deepEqual((await mancanti())[0].mancanti.map((m: { anilistId: number }) => m.anilistId), [2, 3])
  await chiama('PUT', '/mancanti/3', { ignorato: true })
  assert.deepEqual((await mancanti())[0].mancanti.map((m: { ignorato: boolean }) => m.ignorato), [false, true])

  await chiama('POST', '/anime', { anilistId: 2, stato: 'da_guardare' })
  assert.deepEqual(await serie(), [[1, true], [2, true], [3, false]])
  db.prepare("UPDATE visione SET stato = 'droppato' WHERE id = ?").run(v)
  assert.deepEqual(await mancanti(), [])
})

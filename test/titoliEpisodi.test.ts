import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { salvaMedia, type Media } from '../server/anilist.ts'
import { leggiTitoli } from '../server/titoliEpisodi.ts'

const riga = (ep: string, t: string) => `${ep}\t${t}\t23'\t 21   5   1\t`
const n = (da: number, a: number, s = '') => Array.from({ length: a - da + 1 }, (_, i) => riga(`${s}Ep.\u00a0${String(da + i).padStart(2, '0')}`, `Titolo ${da + i}a`))

test('titoli incollati: tabella copiata, a celle su righe diverse, elenco semplice', () => {
  const uno = { stagione: 1, numero: 1, titolo: "L'Ordine" }
  assert.deepEqual(leggiTitoli(['Menu', 'Episodio\tTitolo\tDurata', riga('Ep. 0SP2', 'Speciale'), riga('Ep.\u00a001', "L'Ordine"), riga('S3 Ep.\u00a057', 'Altro'), "Ep. 58\t\t24'", riga('Ep. 59', 'Episodio 59'), 'Privacy'].join('\r\n')),
    [uno, { stagione: 3, numero: 57, titolo: 'Altro' }])
  assert.deepEqual(leggiTitoli("Ep. 01\n\t\nL'Ordine\n\t23'\nEp. 02\n\t\nDue\n"), [uno, { stagione: 1, numero: 2, titolo: 'Due' }])
  assert.deepEqual(leggiTitoli("1. L'Ordine\nEpisodio 2: Due\n03 - Tre\n21 5 1"), [uno, { stagione: 1, numero: 2, titolo: 'Due' }, { stagione: 1, numero: 3, titolo: 'Tre' }])
  assert.deepEqual(leggiTitoli('testo qualunque'), [])
})

test('titoli incollati: scarto della seconda stagione e ritorno a TMDB', async () => {
  const media = (id: number, romaji: string, anno: number, tipo: string, altro: number): Media => ({
    id, idMal: id, title: { romaji, english: null }, format: 'TV', status: 'FINISHED', episodes: 12, seasonYear: anno, season: null, coverImage: null,
    description: null, genres: [], nextAiringEpisode: null, startDate: { year: anno, month: 1, day: 1 },
    relations: { edges: [{ relationType: tipo, node: { id: altro, type: 'ANIME', format: 'TV', seasonYear: null, title: { romaji: 'x' } } }] },
  })
  const db = apriDb(':memory:')
  const uno = salvaMedia(db, media(1, 'Alpha', 2020, 'SEQUEL', 2))
  const due = salvaMedia(db, media(2, 'Alpha 2', 2021, 'PREQUEL', 1))
  db.prepare("INSERT INTO episodio (anime_id, numero, titolo, titolo_en) VALUES (?, 1, 'English', 1)").run(due)
  const app = creaApp(db, { dist: 'x', hostAmmessi: ['localhost'], radici: { locale: '', archivio: '' } })
  const chiama = async (method: 'GET' | 'PUT', url: string, payload?: object) =>
    (await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })).json()
  const incolla = (id: number, righe: string[], primo: number | null = null) => chiama('PUT', `/anime/${id}/titoli-episodi`, { testo: righe.join('\n'), primo })
  const titoli = async (id: number) => { const e = (await chiama('GET', `/anime/${id}`)).episodi; return [e.length, e[0].titolo] }
  await incolla(uno, n(1, 24))
  assert.deepEqual(await titoli(uno), [12, 'Titolo 1a'])
  assert.equal((await incolla(due, n(1, 24))).titoli, 12)
  assert.deepEqual(await titoli(due), [12, 'Titolo 13a'])
  await incolla(due, n(1, 24), 5)
  assert.deepEqual(await titoli(due), [12, 'Titolo 5a'])
  assert.equal((await incolla(due, [...n(1, 12), ...n(1, 12, 'S2 ')])).titoli, 12, 'numerazione che riparte')
  assert.match((await incolla(due, n(1, 12))).errore, /stagione precedente/)
  assert.match((await incolla(due, ['niente'])).errore, /Non trovo/)
  assert.match((await chiama('GET', `/anime/${due}`)).incollati.cerca, /name=Alpha$/)
  await incolla(due, [])
  assert.deepEqual(await titoli(due), [1, 'English'])
})

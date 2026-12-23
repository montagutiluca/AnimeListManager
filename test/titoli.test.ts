import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apriDb } from '../server/db.ts'
import { leggiLista, creaVisione } from '../server/lista.ts'
import { salvaMedia, type CercaPerId, type Media } from '../server/anilist.ts'
import { cercaTitoli, impostaTitolo, scegliItaliano, sembraItaliano, type CercaPagine, type Pagina, type Voce } from '../server/titoli.ts'

const voce = (v: Partial<Voce>): Voce =>
  ({ id: 1, inglese: null, romaji: null, formato: 'TV', anno: 2020, derivata: false, sinonimi: [], ...v })
const pagine = (...p: [string, string, string, string?][]) =>
  new Map(p.map(([cercato, italiano, descrizione, titolo]): [string, Pagina] => [cercato, { titolo: titolo ?? cercato, italiano, descrizione }]))
const MANGA = 'Japanese manga series'

test('titolo italiano da Wikipedia, con il numero della stagione', () => {
  const p = pagine(['The Apothecary Diaries', 'Il monologo della speziale', MANGA])
  assert.equal(scegliItaliano(voce({ inglese: 'The Apothecary Diaries' }), p), 'Il monologo della speziale')
  assert.equal(scegliItaliano(voce({ inglese: 'The Apothecary Diaries Season 2', derivata: true }), p), 'Il monologo della speziale 2')
  assert.equal(scegliItaliano(voce({ inglese: 'The Apothecary Diaries Season 2 Part 2', derivata: true }), p), 'Il monologo della speziale 2, parte 2')
})

test('se il titolo italiano è solo il romaji, resta quello inglese', () => {
  const p = pagine(['Beyond the Boundary', 'Kyōkai no kanata', MANGA])
  assert.equal(scegliItaliano(voce({ inglese: 'Beyond the Boundary', romaji: 'Kyoukai no Kanata' }), p), null)
})

test('pagine sbagliate o troppo generiche vengono scartate', () => {
  assert.equal(scegliItaliano(voce({ inglese: 'Gate' }), pagine(['Gate', 'Cancello', 'Movable barrier'])), null)
  assert.equal(scegliItaliano(voce({ inglese: 'The Water Magician' }), pagine(['The Water Magician', 'Taki no shiraito', '1933 Japanese film'])), null)
  assert.equal(scegliItaliano(voce({ inglese: 'X Aragoto', derivata: true }), pagine(['X Aragoto', 'Il dio', MANGA, 'X'])), null)
})

test('sinonimi di AniList: solo quelli in italiano', () => {
  for (const t of ["A te, l'immortale", 'Un giorno sarò l\'eminenza grigia', 'Vita da Slime']) {
    assert.equal(sembraItaliano(t), true, t)
  }
  for (const t of ['Los diarios de la boticaria', 'Les Carnets de l\'Apothicaire', 'Mengembara dan Memasak di Dunia Lain', 'La Magia de Zero', 'Il 日本']) {
    assert.equal(sembraItaliano(t), false, t)
  }
  assert.equal(scegliItaliano(voce({ sinonimi: ['Yona, princesse de l\'aube', 'A te, l\'immortale'] }), new Map()), 'A te, l\'immortale')
})

test('ricerca, titolo corretto a mano e ritorno a quello automatico', async () => {
  const db = apriDb(':memory:')
  const m: Media = {
    id: 7, idMal: 7, title: { romaji: 'Romaji', english: 'English' }, format: 'TV', status: 'FINISHED', episodes: 12, seasonYear: 2020,
    season: null, coverImage: null, description: null, genres: [], nextAiringEpisode: null, relations: null,
  }
  const id = salvaMedia(db, m)
  creaVisione(db, id, { stato: 'in_corso' })
  const cerca: CercaPerId = async () => [m]
  const wiki: CercaPagine = async () => pagine(['English', 'Il titolo', MANGA])
  const titolo = () => leggiLista(db)[0].anime.titolo
  assert.equal(titolo(), 'English')
  await cercaTitoli(db, cerca, wiki)
  assert.equal(titolo(), 'Il titolo')
  impostaTitolo(db, id, ' Mio ')
  await cercaTitoli(db, cerca, wiki)
  assert.equal(titolo(), 'Mio')
  impostaTitolo(db, id, '')
  assert.equal(titolo(), 'Il titolo')
})

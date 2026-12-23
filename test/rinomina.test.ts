import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { salvaMedia } from '../server/anilist.ts'
import { creaVisione } from '../server/lista.ts'
import { pezziNome } from '../server/nomi.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-r-'))
after(() => rmSync(base, { recursive: true, force: true }))
let n = 0

async function prepara(titolo: string, file: string[], episodi: (string | null)[], collega: string[]) {
  const radici = { locale: join(base, `l${++n}`), archivio: join(base, `a${n}`) }
  mkdirSync(radici.archivio, { recursive: true })
  mkdirSync(radici.locale, { recursive: true })
  for (const f of file) { mkdirSync(dirname(join(radici.locale, f)), { recursive: true }); writeFileSync(join(radici.locale, f), `contenuto di ${f}`) }
  const db = apriDb(':memory:')
  const id = salvaMedia(db, {
    id: 1, idMal: 1, title: { romaji: titolo, english: null }, format: 'TV', status: 'FINISHED', episodes: 12, seasonYear: 2020, season: null,
    coverImage: null, description: null, genres: [], nextAiringEpisode: null, relations: null,
  })
  creaVisione(db, id, { stato: 'in_corso' })
  episodi.forEach((t, i) => db.prepare('INSERT INTO episodio (anime_id, numero, titolo, titolo_en) VALUES (?,?,?,?)').run(id, i + 1, t, t?.startsWith('EN') ? 1 : 0))
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici, cerca: async () => [], avvia: () => {} })
  const chiama = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    (await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })).json()
  const { gruppi } = await chiama('POST', '/archivio/scansiona')
  await chiama('PUT', '/archivio/abbinamenti', { scelte: gruppi.filter((g: { nome: string }) => collega.includes(g.nome)).map((g: { id: string }) => ({ gruppo: g.id, animeId: id })) })
  const elenco = (c = '') => readdirSync(join(radici.locale, c)).sort()
  const righe = async (q = '') => (await chiama('GET', `/anime/${id}/rinomina${q}`)).righe
  return { db, id, radici, chiama, elenco, righe }
}

test('rinomina: scomposizione dei nomi reali', () => {
  const p = (f: string) => { const x = pezziNome(f)!; return [x.serie, x.stagione, x.cifre, x.titolo, x.etichette.join('+'), x.doppio] }
  assert.deepEqual(p('LasTame2_Ep_03_SUB_ITA.mp4'), ['LasTame2', null, '03', '', 'SUB ITA', false])
  assert.deepEqual(p('One Piece ep 679 FULL HD (Sub Ita).mp4'), ['One Piece', null, '679', '', 'SUB ITA+FHD', false])
  assert.deepEqual(p('Jujutsu Kaisen - 1x01 - Ryomen Sukuna.mp4'), ['Jujutsu Kaisen', 1, '01', 'Ryomen Sukuna', '', false])
  assert.deepEqual(p('Naruto Shippuden - 293 [Filler] -  Il clone della Volpe.mp4'), ['Naruto Shippuden', null, '293', 'Il clone della Volpe', 'Filler', false])
  assert.equal(pezziNome('Serie - 09.5 - Titolo.mp4')!.intermedio, true)
  assert.equal(pezziNome('One Piece Ep. 547 SD (Sub Ita).avi')!.titolo, '')
  assert.equal(pezziNome('Serie - 013-014 - Titolo.mp4')!.doppio, true)
})

test('rinomina: anteprima, sottotitoli, collegamento mantenuto e annullamento', async () => {
  const prima = ['LasTame2_Ep_01_SUB_ITA.mp4', 'LasTame2_Ep_01_SUB_ITA.it.srt', 'LasTame2_Ep_02_SUB_ITA.mp4', 'LasTame2_Ep_03_SUB_ITA.mp4']
  const t = await prepara('The Last Tamer 2', prima, ['Chi sei: "io"?', 'EN title', null], ['LasTame'])
  const righe = await t.righe()
  assert.deepEqual(righe.map((r: { nuovo: string; nota: string; accompagna: number; blocco: string }) => [r.nuovo, r.nota, r.accompagna, r.blocco]), [
    ["The Last Tamer 2 - 01 - Chi sei - 'io' [SUB ITA]", null, 1, null],
    ['The Last Tamer 2 - 02 - EN title [SUB ITA]', 'inglese', 0, null],
    ['The Last Tamer 2 - 03 [SUB ITA]', 'senza', 0, null],
  ])
  assert.deepEqual(t.elenco(), [...prima].sort(), "l'anteprima non tocca i file")
  const r = await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id: righe[0].id, nome: righe[0].nuovo }] })
  assert.deepEqual([r.fatti, r.errori], [1, []])
  assert.ok(t.elenco().includes("The Last Tamer 2 - 01 - Chi sei - 'io' [SUB ITA].mp4"))
  assert.ok(t.elenco().includes("The Last Tamer 2 - 01 - Chi sei - 'io' [SUB ITA].it.srt"))
  const file = async () => (await t.chiama('GET', `/anime/${t.id}`)).file.map((f: { id: number; episodio: number }) => [f.id, f.episodio])
  const atteso = righe.map((x: { id: number }, i: number) => [x.id, i + 1])
  assert.deepEqual(await file(), atteso)
  await t.chiama('POST', '/archivio/scansiona')
  assert.deepEqual(await file(), atteso, 'il collegamento resta dopo una nuova scansione')
  assert.deepEqual(await t.chiama('POST', `/rinomina/${r.lotto}/annulla`), { fatti: 1, errori: [] })
  assert.deepEqual(t.elenco(), [...prima].sort())
  assert.equal(readFileSync(join(t.radici.locale, prima[0]), 'utf8'), `contenuto di ${prima[0]}`)
  assert.deepEqual(await file(), atteso)
  assert.ok((await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)).errore)
})

test('rinomina: mai sopra un file, mai fuori cartella, mai perdendo il numero', async () => {
  const c = 'A-D\\Alpha'
  const t = await prepara('Alpha', ['Alpha - 01 - Uno.mp4', 'Alpha - 02.mp4', 'Alpha - 02 - Due.srt', 'Alpha - 03.mp4', 'Alpha - 03.srt', 'Alpha - 03 - Tre.srt', 'Beta - 01.mp4'].map((f) => join(c, f)), ['Altro', 'Due', 'Tre'], ['Alpha'])
  const prima = t.elenco(c)
  const righe = await t.righe()
  assert.equal(righe[0].nota, 'titolo')
  assert.equal(righe[1].blocco, null)
  assert.match(righe[2].blocco, /Esiste già/)
  const id = righe[1].id
  for (const nome of ['..\\fuori - 02', 'Alpha - 01 - Uno', 'Alpha', 'Alpha - 05', 'Beta - 02', 'a:b - 02', ' Alpha - 02', 'CON']) {
    const r = await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id, nome }] })
    assert.deepEqual([r.fatti, r.errori?.length, r.lotto], [0, 1, null], nome)
  }
  const r = await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id: righe[2].id, nome: righe[2].nuovo }, { id: 9999, nome: 'Alpha - 09' }] })
  assert.equal(r.errori.length, 2)
  assert.deepEqual(t.elenco(c), prima)
  // Solo maiuscole diverse: è lo stesso file, si può fare.
  assert.equal((await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id, nome: 'ALPHA - 02' }] })).fatti, 1)
  assert.ok(t.elenco(c).includes('ALPHA - 02.mp4'))
})

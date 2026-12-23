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

test('rinomina: un file collegato da solo prende il numero del suo episodio', async () => {
  const prima = ['S/S - 1x01 - Uno.mp4', 'S/S - 1x02 - Riepilogo.mp4', 'S/S - 1x03 - Due.mp4', 'S/S - 1x03 - Due.srt', 'S/S Level 10003 - Tre - parte a.mp4', 'S/S Movie.mp4']
  const t = await prepara('Serie', prima, ['EN uno', 'EN due', 'EN tre', null, null], [])
  const id = (nome: string) => (t.db.prepare('SELECT id FROM file WHERE percorso LIKE ?').get(`%${nome}`) as { id: number }).id
  const legami: [string, number][] = [['1x01 - Uno.mp4', 1], ['1x03 - Due.mp4', 2], ['parte a.mp4', 3], ['Movie.mp4', 4]]
  const ids = legami.map(([f]) => id(f))
  for (const [i, [, episodio]] of legami.entries()) await t.chiama('PUT', `/file/${ids[i]}/anime`, { animeId: t.id, episodio })
  const a = await t.chiama('GET', `/anime/${t.id}/rinomina`)
  assert.equal(a.aPosto, 1)
  const riga = (i: number) => a.righe.find((r: { id: number }) => r.id === ids[i])
  assert.deepEqual([riga(1).nuovo, riga(1).nota, riga(1).blocco, riga(1).accompagna], ['S - 1x02 - Due', 'numero', null, 1])
  assert.deepEqual([riga(2).nuovo, riga(2).nota, riga(2).blocco], ['Serie - 03 - Tre - parte a', 'numero', null])
  assert.match(riga(3).blocco, /film o uno speciale/)

  const invia = (i: number, nome: string) => t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id: ids[i], nome }] })
  assert.match((await invia(1, 'S - 1x04 - Due')).errori[0].motivo, /numero dell'episodio/, 'solo il numero del collegamento')
  const r = await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [1, 2].map((i) => ({ id: ids[i], nome: riga(i).nuovo })) })
  assert.deepEqual([r.fatti, r.errori], [2, []])
  const collegati = async () => (await t.chiama('GET', `/anime/${t.id}`)).file.map((f: { id: number; episodio: number }) => [f.id, f.episodio])
  const attesi = ids.map((x, i) => [x, i + 1])
  assert.deepEqual(await collegati(), attesi)
  await t.chiama('POST', '/archivio/scansiona')
  assert.deepEqual(await collegati(), attesi, 'il collegamento resta dopo una nuova scansione')
  assert.ok(t.elenco('S').includes('S - 1x02 - Due.srt'))
  assert.equal((await t.chiama('GET', `/anime/${t.id}/rinomina`)).aPosto, 3)
  await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)
  assert.deepEqual(t.elenco('S').map((f) => `S/${f}`), [...prima].sort())
  assert.deepEqual(await collegati(), attesi)
})

test('riepiloghi: "R" accanto al numero, visibili ma fuori dal conto degli episodi', async () => {
  const prima = ['Alfa/Alfa - 1x01 - Uno.mp4', 'Alfa/Alfa - 1x02 - Riassunto.mp4', 'Alfa/Alfa - 1x03 - Due.mp4', 'Beta/Beta - 00R - Prologo.mp4', 'Beta/Beta - 01 - Via.mp4']
  const t = await prepara('Alfa', prima, ['Uno', 'Due'], ['Alfa'])
  const id = (nome: string) => (t.db.prepare('SELECT id FROM file WHERE percorso LIKE ?').get(`%${nome}`) as { id: number }).id
  const riassunto = id('Riassunto.mp4')
  const scheda = async () => { const s = await t.chiama('GET', `/anime/${t.id}`); return [s.file.map((f: { episodio: number }) => f.episodio), s.riepiloghi.map((f: { id: number; episodio: number }) => [f.id, f.episodio])] }
  assert.deepEqual(await scheda(), [[1, 2, 3], []])
  const r = await t.chiama('POST', `/anime/${t.id}/rinomina`, { file: [{ id: riassunto, nome: 'Alfa - 1x01R - Riassunto' }] })
  assert.deepEqual([r.fatti, r.errori], [1, []])
  assert.deepEqual(await scheda(), [[1, 3], [[riassunto, 1]]])
  const { gruppi } = await t.chiama('POST', '/archivio/scansiona')
  assert.deepEqual(await scheda(), [[1, 3], [[riassunto, 1]]], 'vale anche dopo una nuova scansione')
  assert.equal(gruppi.find((g: { nome: string }) => g.nome === 'Alfa').file, 3)
  assert.equal(gruppi.find((g: { nome: string }) => g.nome === 'Beta').episodi, '1')
  const cerca = await t.chiama('GET', '/file?q=riassunto')
  assert.equal(cerca.file[0].collegato.animeId, t.id)
  assert.ok(!(await t.righe()).some((x: { id: number }) => x.id === riassunto), 'non si propone di rinominarlo')
  await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)
  assert.deepEqual(await scheda(), [[1, 2, 3], []])
})

test('rinomina: un file con più episodi tiene tutti i numeri e il suo titolo', async () => {
  const t = await prepara('Alfa Beta', ['Alfa/Alfa_Ep_01.mp4', 'Alfa/Alfa - 02-03 - Due & Tre.mp4'], ['Uno', 'Due', 'Tre'], ['Alfa'])
  assert.deepEqual((await t.righe('?serie=Alfa%20Beta')).map((r: { nuovo: string; blocco: string }) => [r.nuovo, r.blocco]), [['Alfa Beta - 01 - Uno', null], ['Alfa Beta - 02-03 - Due & Tre', null]])
})

import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { casa } from './aiuti-ospiti.ts'

function prepara(t: TestContext) {
  const c = casa(t)
  c.titolo(1, 'Alfa', { file: ['a mkv 1', 'a avi 2', 'l mkv 3'] })
  c.titolo(2, 'Beta', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['a avi 1'] })
  c.titolo(3, 'Gamma', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['l mkv 1'] })
  c.titolo(4, 'Delta', { tipo: 'amatoriale', formato: 'MOVIE', episodi: 1, file: ['a mkv 1'] })
  c.titolo(5, 'Epsilon', { tipo: 'telefilm', episodi: 4, file: ['a mp4 1-2', 'a mp4 3'] })
  c.titolo(6, 'Zeta', { file: ['a mkv 1'], visione: false })
  c.titolo(7, 'Eta', { tipo: 'telefilm', file: ['a iso 1'] })
  c.titolo(8, 'Senza file')
  c.db.exec('INSERT INTO visione_amico SELECT id, 2 FROM visione WHERE anime_id = 1')
  const nomi = async () => ((await c.giulia('GET', '/ospite/catalogo')).dati.titoli as { titolo: string }[]).map((x) => x.titolo)
  return { ...c, nomi }
}

test('nel catalogo ci sono solo i titoli confermati che hanno file sul NAS, dagli ultimi arrivati', async (t) => {
  const { nomi } = prepara(t)
  assert.deepEqual(await nomi(), ['Eta', 'Epsilon', 'Beta', 'Alfa'])
})

test('un titolo del catalogo porta solo i campi previsti', async (t) => {
  const { giulia } = prepara(t)
  const { titoli } = (await giulia('GET', '/ospite/catalogo')).dati
  assert.deepEqual(titoli.find((x: { id: number }) => x.id === 1), {
    id: 1, tipo: 'anime', titolo: 'Alfa', romaji: null, inglese: null, formato: 'TV', anno: 2020, episodi: 3, copertina: null, generi: ['Azione'], stagioni: null, lingue: [], web: true,
  })
})

test('si sa quali titoli il browser non apre', async (t) => {
  const { giulia } = prepara(t)
  const { titoli } = (await giulia('GET', '/ospite/catalogo')).dati
  assert.deepEqual(titoli.map((x: { titolo: string; web: boolean }) => [x.titolo, x.web]), [['Eta', false], ['Epsilon', true], ['Beta', false], ['Alfa', true]])
})

test('la scheda elenca gli episodi sul NAS, senza quelli del PC', async (t) => {
  const { giulia, db } = prepara(t)
  db.exec("INSERT INTO titolo_episodio VALUES (1, 1, 'Il primo'); INSERT INTO tmdb (anime_id, sinossi) VALUES (1, 'Una trama')")
  const r = (await giulia('GET', '/ospite/titoli/1')).dati
  assert.deepEqual(r.presenti, [{ numero: 1, fino: 1, web: true, avviso: null, titolo: 'Il primo' }, { numero: 2, fino: 2, web: false, avviso: null, titolo: null }])
  assert.deepEqual([r.sinossi, r.sinossiInglese, r.disponibile, r.mia], ['Una trama', false, true, null])
  assert.deepEqual((await giulia('GET', '/ospite/titoli/5')).dati.presenti.map((e: { numero: number; fino: number }) => [e.numero, e.fino]), [[1, 2], [2, 2], [3, 3]])
})

test('con più file dello stesso episodio vale quello che il browser apre', async (t) => {
  const { giulia, titolo } = prepara(t)
  titolo(9, 'Iota', { file: ['a avi 1', 'a mkv 1-2'] })
  assert.deepEqual((await giulia('GET', '/ospite/titoli/9')).dati.presenti, [{ numero: 1, fino: 2, web: true, avviso: null, titolo: null }, { numero: 2, fino: 2, web: true, avviso: null, titolo: null }])
})

test('un titolo fuori dal catalogo risponde come se non esistesse', async (t) => {
  const { giulia } = prepara(t)
  const manca = await giulia('GET', '/ospite/titoli/999')
  assert.equal(manca.codice, 404)
  for (const id of [3, 4, 6, 8]) assert.deepEqual(await giulia('GET', `/ospite/titoli/${id}`), manca, String(id))
})

test('all\'ospite non arrivano file, voti, note o nomi di altri', async (t) => {
  const { giulia } = prepara(t)
  for (const url of ['/ospite/catalogo', '/ospite/titoli/1', '/ospite/titoli/5']) {
    const { codice, testo } = await giulia('GET', url)
    assert.equal(codice, 200, url)
    assert.doesNotMatch(testo, /riservato|segreta|voto|"note"|Marco|percorso|archivio|anilist/i, url)
  }
})

test('l\'amministratore nasconde e rimostra un titolo', async (t) => {
  const { admin, giulia, nomi } = prepara(t)
  assert.equal((await admin('PUT', '/anime/1/visibile', { visibile: false })).codice, 200)
  assert.ok(!(await nomi()).includes('Alfa'))
  assert.equal((await giulia('GET', '/ospite/titoli/1')).codice, 404)
  await admin('PUT', '/anime/1/visibile', { visibile: true })
  assert.ok((await nomi()).includes('Alfa'))
  assert.equal((await admin('PUT', '/anime/999/visibile', { visibile: false })).codice, 404)
})

test('l\'amministratore spegne un tipo intero', async (t) => {
  const { admin, nomi } = prepara(t)
  assert.deepEqual((await admin('GET', '/visibilita')).dati, { spenti: [], video: 3, nascosti: 0, visibili: 4 })
  await admin('PUT', '/anime/2/visibile', { visibile: false })
  const r = await admin('PUT', '/visibilita', { spenti: ['telefilm'] })
  assert.deepEqual(r.dati, { spenti: ['telefilm'], video: 3, nascosti: 1, visibili: 1 })
  assert.deepEqual(await nomi(), ['Alfa'])
})

test('i video personali restano esclusi e non hanno un interruttore', async (t) => {
  const { admin, nomi } = prepara(t)
  assert.equal((await admin('PUT', '/visibilita', { spenti: ['amatoriale'] })).codice, 400)
  await admin('PUT', '/anime/4/visibile', { visibile: true })
  await admin('PUT', '/visibilita', { spenti: [] })
  assert.ok(!(await nomi()).includes('Delta'))
})

test('la scheda dell\'amministratore dice se gli ospiti vedono il titolo, e perché no', async (t) => {
  const { admin } = prepara(t)
  await admin('PUT', '/anime/2/visibile', { visibile: false })
  await admin('PUT', '/visibilita', { spenti: ['telefilm'] })
  const di = async (id: number) => (await admin('GET', `/anime/${id}`)).dati.ospiti
  assert.deepEqual([await di(1), await di(2), await di(3), await di(4), await di(5)], [
    { visibile: true, motivo: null }, { visibile: false, motivo: null }, { visibile: true, motivo: 'nas' }, { visibile: true, motivo: 'amatoriale' }, { visibile: true, motivo: 'tipo' },
  ])
})

test('a ospiti spenti la scheda dell\'amministratore non ne parla', async (t) => {
  const c = casa(t, false)
  c.titolo(1, 'Alfa', { file: ['a mkv 1'] })
  assert.equal((await c.admin('GET', '/anime/1')).dati.ospiti, null)
})

test('l\'amministratore vede il catalogo come un ospite', async (t) => {
  const { admin, giulia } = prepara(t)
  for (const url of ['catalogo', 'titoli/1']) {
    const suo = await giulia('GET', `/ospite/${url}`)
    assert.deepEqual((await admin('GET', `/come-ospite/${url}`)).dati, suo.dati)
    assert.equal((await giulia('GET', `/come-ospite/${url}`)).codice, 403)
  }
  assert.equal((await admin('GET', '/come-ospite/titoli/4')).codice, 404)
})

test('una scheda rimasta solo a un ospite si può rimettere nella propria lista', async (t) => {
  const { creaAltri } = await import('../server/altri.ts')
  const { db } = prepara(t)
  db.exec("INSERT INTO tmdb (anime_id, tipo, tmdb_id) VALUES (2, 'movie', 77)")
  const altri = creaAltri(db, { cerca: async () => [] })
  const nuovo = { tipo: 'film', tmdb: { tipo: 'movie', id: 77 }, stato: 'da_guardare' } as const
  await assert.rejects(altri.crea(nuovo), /già tra gli altri video/)
  db.exec('DELETE FROM visione WHERE anime_id = 2')
  assert.equal((await altri.crea(nuovo)).animeId, 2)
})

test('per l\'episodio successivo: il file migliore sul NAS e quanti episodi sono usciti', async (t) => {
  const { db, titolo, admin, giulia } = casa(t)
  titolo(1, 'Alfa', { episodi: 12, file: ['a mkv 1', 'a avi 2', 'l mkv 3'] })
  db.exec("UPDATE anime SET stato_uscita = 'RELEASING', prossimo_ep = 5, prossimo_il = 32503680000000 WHERE id = 1")
  const a = (await admin('GET', '/anime/1')).dati
  assert.deepEqual(a.sulNas.map((f: { numero: number; fino: number; web: boolean }) => [f.numero, f.fino, f.web]), [[1, 1, true], [2, 2, false]])
  assert.ok(a.sulNas.every((f: { file: number }) => a.file.some((x: { id: number }) => x.id === f.file)))
  const g = (await giulia('GET', '/ospite/titoli/1')).dati
  assert.equal(g.usciti, 4)
  // Agli ospiti nessun numero di file.
  assert.equal('file' in g.presenti[0], false)
  // Il sito può arrivare prima del calendario di AniList.
  db.exec("INSERT INTO serie_sito (sito, serie, nome, dub, anilist_id) VALUES ('animeworld', 's', 'Alfa', 0, 1); INSERT INTO uscita (sito, serie, episodio, uscito_il, pagina) VALUES ('animeworld', 's', 5, 1, '/x')")
  assert.equal((await giulia('GET', '/ospite/titoli/1')).dati.usciti, 5)
})

test('lista: del prossimo episodio si sa se il browser lo apre, e quale file conviene', async (t) => {
  const c = casa(t)
  c.titolo(1, 'Avi e mp4', { file: ['a avi 2', 'a mp4 2'] })
  c.titolo(2, 'Solo avi', { file: ['l mp4 2', 'a avi 2'] })
  c.titolo(3, 'Solo PC', { file: ['l mp4 2'] })
  const { dati } = await c.admin('GET', '/lista')
  const p = (id: number) => dati.visioni.find((v: { anime_id: number }) => v.anime_id === id).prossimo
  const nome = (id: number) => (c.db.prepare('SELECT percorso FROM file WHERE id = ?').get(id) as { percorso: string }).percorso
  assert.match(nome(p(1).nas), /mp4$/)
  assert.equal(p(1).web, true)
  assert.match(nome(p(2).nas), /avi$/)
  assert.equal(p(2).web, false)
  assert.deepEqual([p(3).nas, p(3).luogo], [null, 'locale'])
})

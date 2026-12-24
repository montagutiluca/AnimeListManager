import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { creaAltri } from '../server/altri.ts'
import { applica } from '../server/confronto.ts'
import { leggiLista } from '../server/lista.ts'
import { casa } from './aiuti-ospiti.ts'

/** Alfa ha 12 episodi, i primi 5 sul NAS; l'amministratore è al 7 e lo guarda con Giulia. */
function prepara(t: TestContext, ospiti = true) {
  const c = casa(t, ospiti)
  c.titolo(1, 'Alfa', { episodi: 12, file: ['a mkv 1', 'a mkv 2', 'a mkv 8', 'a mkv 9', 'a mkv 10'] })
  c.titolo(2, 'Beta', { episodi: 12 })
  const visione = (id: number) => (c.db.prepare('SELECT id FROM visione WHERE anime_id = ? AND rewatch = 0').get(id) as { id: number }).id
  const con = (amici: number[], id = 1) => c.admin('PATCH', `/visioni/${visione(id)}`, { amici })
  const a = (episodio: number, id = 1) => c.admin('PATCH', `/visioni/${visione(id)}`, { episodio })
  c.db.exec('UPDATE visione SET episodio = 7')
  type Chi = typeof c.giulia
  const insieme = async (chi: Chi) => (await chi('GET', '/ospite/insieme')).dati.titoli as any[]
  const mia = async (chi: Chi, id = 1) => { const m = (await insieme(chi)).find((x) => x.id === id)?.mia; return m && [m.stato, m.episodio] }
  const segnato = async (chi: Chi, id = 1) => (await insieme(chi)).find((x) => x.id === id)?.insieme.segnato
  /** Come fa il pulsante Annulla: rimette la posizione che c'era prima. */
  const posizione = () => { const { stato, episodio, iniziata_il, finita_il, vista_il } = leggiLista(c.db).find((v) => v.id === visione(1))!; return { stato, episodio, iniziata_il, finita_il, vista_il } }
  const annulla = (p: object) => c.admin('PUT', `/visioni/${visione(1)}/posizione`, p)
  return { ...c, visione, con, a, insieme, mia, segnato, posizione, annulla }
}

test('un titolo compare in Insieme solo a chi è scelto in "Con chi lo guardi"', async (t) => {
  const { con, giulia, marco, insieme } = prepara(t)
  assert.deepEqual(await insieme(giulia), [])
  await con([1])
  const [x] = await insieme(giulia)
  assert.equal(x.titolo, 'Alfa')
  assert.deepEqual(x.insieme, { stato: 'in_corso', episodio: 7, rewatch: false, segnato: null })
  assert.deepEqual([x.mia.stato, x.mia.episodio, x.inLista], ['in_corso', 7, true])
  assert.deepEqual(await insieme(marco), [])
})

test('l\'ospite non riceve voti, note e altri amici dell\'amministratore', async (t) => {
  const { con, giulia } = prepara(t)
  await con([1, 2])
  for (const url of ['/ospite/insieme', '/ospite/lista', '/ospite/titoli/1']) {
    const { codice, testo } = await giulia('GET', url)
    assert.equal(codice, 200)
    assert.doesNotMatch(testo, /segreta|"voto":7|Marco|riservato/, url)
  }
})

test('quando l\'amministratore va avanti, chi era indietro lo segue', async (t) => {
  const { con, a, giulia, marco, mia, segnato } = prepara(t)
  await con([1, 2])
  assert.deepEqual(await mia(giulia), ['in_corso', 7])
  await a(8)
  assert.deepEqual([await mia(giulia), await mia(marco)], [['in_corso', 8], ['in_corso', 8]])
  assert.deepEqual(await segnato(giulia), { da: 8, a: 8 })
})

test('vale anche per +1, per il lettore e per chi non è ancora entrato', async (t) => {
  const { con, admin, visione, giulia, mia, segnato } = prepara(t)
  await con([1])
  await admin('POST', `/visioni/${visione(1)}/avanza`, { delta: 1 })
  await admin('POST', `/visioni/${visione(1)}/video`, { episodio: 9, secondi: 95, durata: 100 })
  assert.deepEqual(await mia(giulia), ['in_corso', 9])
  assert.deepEqual(await segnato(giulia), { da: 8, a: 9 }, 'due episodi della stessa serata stanno in un avviso solo')
})

test('chi è più avanti non torna indietro', async (t) => {
  const { con, a, giulia, mia } = prepara(t)
  await con([1])
  await mia(giulia)
  await giulia('PATCH', '/ospite/lista/1', { episodio: 10 })
  await a(8)
  assert.deepEqual(await mia(giulia), ['in_corso', 10])
  await a(3)
  assert.deepEqual(await mia(giulia), ['in_corso', 10])
})

test('se l\'amministratore torna indietro senza Annulla l\'ospite resta dov\'è', async (t) => {
  const { con, a, giulia, mia } = prepara(t)
  await con([1])
  await a(8)
  await a(6)
  assert.deepEqual(await mia(giulia), ['in_corso', 8])
})

test('Annulla toglie solo ciò che era avanzato da solo', async (t) => {
  const { con, a, giulia, marco, mia, segnato, posizione, annulla } = prepara(t)
  await con([1, 2])
  await mia(giulia); await mia(marco)
  await marco('PATCH', '/ospite/lista/1', { episodio: 10 })
  await a(8)
  const p = posizione()
  await a(9)
  await annulla(p)
  assert.deepEqual(await mia(giulia), ['in_corso', 8], 'l\'episodio 8 resta: si annulla solo il 9')
  assert.deepEqual(await segnato(giulia), { da: 8, a: 8 })
  assert.deepEqual(await mia(marco), ['in_corso', 10])
})

test('Annulla non tocca un ospite che intanto ha fatto qualcosa', async (t) => {
  const { con, a, giulia, marco, mia, posizione, annulla } = prepara(t)
  await con([1, 2])
  const p = posizione()
  await a(8)
  await giulia('PATCH', '/ospite/lista/1', { stato: 'in_pausa' })
  await marco('POST', '/ospite/titoli/1/video', { episodio: 9, secondi: 30, durata: 100 })
  await annulla(p)
  assert.deepEqual([await mia(giulia), await mia(marco)], [['in_pausa', 8], ['in_corso', 8]])
})

test('Annulla funziona anche sulla serie finita', async (t) => {
  const { con, admin, visione, giulia, mia, posizione, annulla } = prepara(t)
  await con([1])
  const p = posizione()
  await admin('PATCH', `/visioni/${visione(1)}`, { stato: 'completato' })
  assert.deepEqual(await mia(giulia), ['completato', 12])
  await annulla(p)
  assert.deepEqual(await mia(giulia), ['in_corso', 7])
})

test('più titoli segnati visti insieme, e poi annullati', async (t) => {
  const { con, admin, visione, giulia, mia } = prepara(t)
  await con([1]); await con([1], 2)
  const { dati } = await admin('PATCH', '/visioni', { visioni: [visione(1), visione(2)], stato: 'completato' })
  assert.deepEqual([await mia(giulia), await mia(giulia, 2)], [['completato', 12], ['completato', 12]])
  await admin('PUT', '/visioni/posizioni', { visioni: dati.prima })
  assert.deepEqual([await mia(giulia), await mia(giulia, 2)], [['in_corso', 7], ['in_corso', 7]])
})

test('l\'ospite che va avanti non cambia l\'amministratore, che però lo vede', async (t) => {
  const { con, admin, giulia, db } = prepara(t)
  await con([1])
  await giulia('GET', '/ospite/insieme')
  await giulia('PATCH', '/ospite/lista/1', { episodio: 10, voto: 9, note: 'pensiero privato' })
  assert.equal(leggiLista(db).find((v) => v.anime_id === 1)!.episodio, 7)
  const r = await admin('GET', '/anime/1')
  assert.deepEqual(r.dati.insieme, [{ amico: 1, nome: 'Giulia', stato: 'in_corso', episodio: 10, voto: 9 }])
  assert.doesNotMatch(r.testo, /pensiero privato/)
})

test('l\'amministratore non vede i titoli che un ospite guarda da solo', async (t) => {
  const { admin, giulia } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  assert.deepEqual((await admin('GET', '/anime/1')).dati.insieme, [])
})

test('la serie finita si completa anche per l\'ospite, senza voto', async (t) => {
  const { con, a, giulia, insieme } = prepara(t)
  await con([1])
  await a(12)
  const [x] = await insieme(giulia)
  assert.deepEqual([x.mia.stato, x.mia.episodio, x.mia.voto], ['completato', 12, null])
  assert.ok(x.mia.finita_il)
})

test('pausa e abbandono si vedono, ma lo stato dell\'ospite non cambia', async (t) => {
  const { con, admin, visione, giulia, insieme } = prepara(t)
  await con([1])
  for (const stato of ['in_pausa', 'droppato']) {
    await admin('PATCH', `/visioni/${visione(1)}`, { stato })
    const [x] = await insieme(giulia)
    assert.deepEqual([x.insieme.stato, x.mia.stato], [stato, 'in_corso'])
  }
})

test('tolto da "Con chi lo guardi" esce da Insieme e resta nella lista', async (t) => {
  const { con, a, giulia, insieme } = prepara(t)
  await con([1])
  await insieme(giulia)
  await giulia('PATCH', '/ospite/lista/1', { voto: 6, note: 'mia' })
  await con([])
  assert.deepEqual(await insieme(giulia), [])
  await a(9)
  const [x] = (await giulia('GET', '/ospite/lista')).dati.titoli
  assert.deepEqual([x.mia.episodio, x.mia.voto, x.mia.note], [7, 6, 'mia'])
})

test('un titolo mai iniziato, tolto da Insieme, non resta nella lista', async (t) => {
  const { db, con, giulia, insieme } = prepara(t)
  db.exec("UPDATE visione SET episodio = 0, stato = 'da_guardare'")
  await con([1])
  assert.equal((await insieme(giulia)).length, 1)
  await con([])
  assert.deepEqual((await giulia('GET', '/ospite/lista')).dati.titoli, [])
})

test('ma se l\'ospite l\'aveva scelto per conto suo, resta', async (t) => {
  const { db, con, giulia } = prepara(t)
  db.exec("UPDATE visione SET episodio = 0, stato = 'da_guardare'")
  await giulia('POST', '/ospite/lista', { id: 1 })
  await con([1]); await con([])
  assert.equal((await giulia('GET', '/ospite/lista')).dati.titoli.length, 1)
})

test('scegliendo un amico che era più indietro, si allinea', async (t) => {
  const { con, giulia, mia, segnato } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { episodio: 2 })
  await con([1])
  assert.deepEqual(await mia(giulia), ['in_corso', 7])
  assert.deepEqual(await segnato(giulia), { da: 3, a: 7 })
})

test('un titolo visto altrove compare in Insieme senza potersi guardare', async (t) => {
  const { con, giulia, insieme } = prepara(t)
  await con([1], 2)
  const [x] = await insieme(giulia)
  assert.deepEqual([x.titolo, x.disponibile, x.mia.prossimo], ['Beta', false, null])
  assert.equal((await giulia('GET', '/ospite/catalogo')).dati.titoli.length, 1)
  const s = await giulia('GET', '/ospite/titoli/2')
  assert.deepEqual([s.codice, s.dati.insieme.episodio, s.dati.presenti], [200, 7, []])
  assert.equal((await giulia('POST', '/ospite/titoli/2/apri', { episodio: 1 })).codice, 404)
})

test('un titolo nascosto, di un tipo spento o amatoriale non arriva nemmeno da Insieme', async (t) => {
  const { con, a, admin, titolo, giulia, insieme } = prepara(t)
  titolo(3, 'Gamma', { tipo: 'telefilm' })
  titolo(4, 'Delta', { tipo: 'amatoriale' })
  await admin('PUT', '/anime/1/visibile', { visibile: false })
  await admin('PUT', '/visibilita', { spenti: ['telefilm'] })
  for (const id of [1, 3, 4]) { await con([1], id); await a(2, id); await a(3, id) }
  assert.deepEqual(await insieme(giulia), [])
  assert.deepEqual((await giulia('GET', '/ospite/lista')).dati.titoli, [])
  for (const id of [1, 3, 4]) assert.equal((await giulia('GET', `/ospite/titoli/${id}`)).codice, 404)
  await admin('PUT', '/anime/1/visibile', { visibile: true })
  assert.deepEqual((await insieme(giulia)).map((x) => x.titolo), ['Alfa'])
})

test('"Non l\'ho visto" riporta dov\'era, date comprese', async (t) => {
  const { con, a, giulia, insieme, segnato, mia } = prepara(t)
  await con([1])
  const prima = (await insieme(giulia))[0].mia
  await a(8); await a(9)
  assert.equal((await giulia('POST', '/ospite/lista/1/non-visto')).codice, 200)
  assert.deepEqual((await insieme(giulia))[0].mia, prima)
  assert.equal(await segnato(giulia), null)
  assert.equal((await giulia('POST', '/ospite/lista/1/non-visto')).codice, 409)
  await a(10)
  assert.deepEqual(await mia(giulia), ['in_corso', 10])
})

test('cambiare voto o note dell\'amministratore non rimette avanti chi ha detto "Non l\'ho visto"', async (t) => {
  const { con, a, admin, visione, giulia, mia } = prepara(t)
  await con([1])
  await a(8)
  await giulia('POST', '/ospite/lista/1/non-visto')
  await admin('PATCH', `/visioni/${visione(1)}`, { voto: 5, note: 'x', amici: [1, 2] })
  assert.deepEqual(await mia(giulia), ['in_corso', 7])
})

test('l\'ordine segue le visioni insieme: "Non l\'ho visto" non sposta i titoli', async (t) => {
  const { db, con, a, giulia, insieme } = prepara(t)
  await con([1]); await con([1], 2)
  await a(8, 2); await a(8, 1)
  db.exec('UPDATE visione SET vista_il = anime_id')
  const ordine = async () => (await insieme(giulia)).map((x) => x.titolo)
  assert.deepEqual(await ordine(), ['Beta', 'Alfa'])
  await giulia('POST', '/ospite/lista/2/non-visto')
  assert.deepEqual(await ordine(), ['Beta', 'Alfa'])
})

test('l\'avviso sparisce quando l\'ospite va avanti da solo', async (t) => {
  const { con, a, giulia, segnato } = prepara(t)
  await con([1])
  await a(8)
  await giulia('PATCH', '/ospite/lista/1', { episodio: 9 })
  assert.equal(await segnato(giulia), null)
})

test('un rewatch insieme si vede, ma non fa avanzare', async (t) => {
  const { db, admin, giulia, insieme } = prepara(t)
  db.exec("UPDATE visione SET stato = 'completato', episodio = 12 WHERE anime_id = 1")
  const { id } = (await admin('POST', '/anime/1/visioni', { rewatch: true, amici: [1] })).dati
  const [x] = await insieme(giulia)
  assert.deepEqual([x.insieme.rewatch, x.insieme.episodio, x.mia.stato, x.mia.episodio], [true, 0, 'da_guardare', 0])
  await admin('POST', `/visioni/${id}/avanza`, { delta: 1 })
  assert.deepEqual([(await insieme(giulia))[0].insieme.episodio, (await insieme(giulia))[0].mia.episodio], [1, 0])
})

test('tolto dalla propria lista, resta in Insieme e continua a seguire', async (t) => {
  const { con, a, giulia, insieme } = prepara(t)
  await con([1])
  await insieme(giulia)
  await giulia('DELETE', '/ospite/lista/1')
  await a(8)
  const [x] = await insieme(giulia)
  assert.deepEqual([x.inLista, x.mia.episodio], [false, 8])
  assert.deepEqual((await giulia('GET', '/ospite/lista')).dati.titoli, [])
  await giulia('POST', '/ospite/lista', { id: 1 })
  assert.equal((await giulia('GET', '/ospite/lista')).dati.titoli[0].mia.episodio, 8)
})

test('il confronto con AnimeWorld avanza anche gli amici', async (t) => {
  const { db, con, giulia, mia } = prepara(t)
  db.exec('UPDATE anime SET mal_id = 100 WHERE id = 1')
  await con([1])
  await mia(giulia)
  const xml = '<myanimelist><anime><series_animedb_id>100</series_animedb_id><series_title>Alfa</series_title><my_watched_episodes>9</my_watched_episodes><my_score>0</my_score><my_status>Watching</my_status><my_comments></my_comments><my_times_watched>0</my_times_watched></anime></myanimelist>'
  await applica(db, xml, { campi: [{ malId: 100, campo: 'avanzamento' as never }], nuovi: [] }, async () => [])
  assert.deepEqual(await mia(giulia), ['in_corso', 9])
})

test('un amico senza accesso non lascia tracce: l\'app resta quella di prima', async (t) => {
  const { db, con, a, admin, visione } = prepara(t)
  db.exec("INSERT INTO amico (id, nome) VALUES (9, 'Solo un nome')")
  await con([9])
  await a(8)
  assert.equal((db.prepare('SELECT count(*) AS n FROM ospite_visione').get() as { n: number }).n, 0)
  assert.deepEqual((await admin('GET', '/anime/1')).dati.insieme, [])
  await admin('DELETE', `/visioni/${visione(1)}`)
  assert.equal(db.prepare('SELECT 1 FROM anime WHERE id = 1').get(), undefined)
})

test('a ospiti spenti la scheda non parla di amici', async (t) => {
  const { con, admin } = prepara(t, false)
  await con([1])
  assert.equal((await admin('GET', '/anime/1')).dati.insieme, null)
})

test('eliminando il titolo l\'ospite conserva il suo avanzamento', async (t) => {
  const { con, admin, visione, giulia, insieme } = prepara(t)
  await con([1])
  await insieme(giulia)
  await admin('DELETE', `/visioni/${visione(1)}`)
  assert.deepEqual(await insieme(giulia), [])
  assert.equal((await giulia('GET', '/ospite/lista')).dati.titoli[0].mia.episodio, 7)
})

test('se cambia la numerazione delle stagioni si spostano anche gli episodi degli ospiti', async (t) => {
  const { db, titolo, con, giulia, mia } = prepara(t)
  titolo(5, 'Epsilon', { tipo: 'telefilm', episodi: 20 })
  db.exec(`INSERT INTO stagione_video (anime_id, numero, episodi, scelti) VALUES (5,1,10,10),(5,2,10,10); UPDATE visione SET episodio = 12 WHERE anime_id = 5`)
  await con([1], 5)
  await mia(giulia, 5)
  await giulia('PATCH', '/ospite/lista/5', { episodio: 13 })
  db.exec('INSERT INTO ospite_ripresa SELECT id, 14, 60, 100, 1 FROM ospite_visione WHERE anime_id = 5')
  creaAltri(db).modifica(5, { stagioni: [{ numero: 1, episodi: 12 }, { numero: 2, episodi: 10 }] })
  assert.equal(leggiLista(db).find((v) => v.anime_id === 5)!.episodio, 14)
  assert.deepEqual(await mia(giulia, 5), ['in_corso', 15])
  assert.equal((db.prepare('SELECT episodio FROM ospite_ripresa').get() as { episodio: number }).episodio, 16)
})

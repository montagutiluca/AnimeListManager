import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { successivo } from '../web/dopo.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { casa } from './aiuti-ospiti.ts'

/** Due stagioni da due episodi; uno speciale dopo il 2, due dopo il 3, due senza un posto preciso. */
function prepara(t: TestContext) {
  const c = casa(t)
  const { db, admin, giulia } = c
  c.titolo(20, 'Rotta', { tipo: 'telefilm', episodi: 4, file: ['a mp4 1', 'a mp4 2', 'a mp4 3', 'a mp4 4'] })
  db.exec(`INSERT INTO stagione_video (anime_id, numero, episodi) VALUES (20, 1, 2), (20, 2, 2);
    UPDATE visione SET episodio = 1 WHERE anime_id = 20; INSERT INTO visione_amico SELECT id, 1 FROM visione WHERE anime_id = 20`)
  const aggiungi = (stagione: number, dopo: number, nome: string) => {
    const { id } = db.prepare("INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, fino, visto_il, riepilogo) VALUES ('archivio',?,'s','x','',?,0,?,?,0,1) RETURNING id").get(nome, stagione, dopo, dopo) as { id: number }
    db.prepare("INSERT INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES ('archivio',?,20,?)").run(nome, dopo)
    writeFileSync(join(c.cartella, nome), '0123456789')
    return id
  }
  const s = {
    ponte: aggiungi(2, 2, 'Rotta - 2x01 (S1) - Il ponte.mp4'), faro: aggiungi(2, 3, 'Rotta - 2x02 (S1) - Il faro.mp4'), molo: aggiungi(2, 3, 'Rotta - 2x02 (S2) - Il molo.mp4'),
    quinte: aggiungi(0, 1, '00x001 - Dietro le quinte.mp4'), errori: aggiungi(0, 2, '00x002 - Gli errori.mp4'),
  }
  const { id } = db.prepare('SELECT id FROM visione WHERE anime_id = 20').get() as { id: number }
  const mia = async () => (await admin('GET', '/lista')).dati.visioni.find((v: { id: number }) => v.id === id)
  const sua = async () => (await giulia('GET', '/ospite/titoli/20')).dati.mia
  const guarda = async (corpo: { episodio?: number; speciale?: number }, secondi = 950) => (await admin('POST', `/visioni/${id}/video`, { ...corpo, secondi, durata: 1000 })).dati
  const guardaOspite = async (corpo: { episodio?: number; speciale?: number }, secondi = 950) => (await giulia('POST', '/ospite/titoli/20/video', { ...corpo, secondi, durata: 1000 })).dati
  const avanza = async (delta: 1 | -1 = 1, altro = {}) => (await admin('POST', `/visioni/${id}/avanza`, { delta, ...altro })).dati
  return { ...c, s, id, mia, sua, guarda, guardaOspite, avanza }
}

test('uno speciale è il prossimo da vedere, si riprende da dove eri e poi si va avanti', async (t) => {
  const { s, mia, guarda } = prepara(t)
  await guarda({ episodio: 2 })
  let v = await mia()
  assert.deepEqual([v.episodio, v.prossimo.speciale, v.prossimo.nas, v.ripresa], [2, { id: s.ponte, chiave: 'ilponte', nome: 'Il ponte', dopo: 2 }, s.ponte, null])
  assert.deepEqual(await guarda({ speciale: s.ponte }, 400), { visto: false })
  v = await mia()
  assert.deepEqual([v.ripresa, v.prossimo.speciale.id], [{ secondi: 400, durata: 1000 }, s.ponte])
  assert.deepEqual(await guarda({ speciale: s.ponte }), { visto: true })
  v = await mia()
  assert.deepEqual([v.episodio, v.stato, v.prossimo.speciale, v.ripresa, v.speciali.ilponte.visto], [2, 'in_corso', undefined, null, true])
  assert.ok(v.vista_il > 0)
})

test('più speciali di fila, e si può saltarli guardando l\'episodio dopo', async (t) => {
  const { s, mia, guarda } = prepara(t)
  await guarda({ episodio: 2 }); await guarda({ episodio: 3 }, 300)
  // Il punto dell'episodio 3 resta, anche se prima viene uno speciale.
  assert.deepEqual((await mia()).saltato.ripresa, { secondi: 300, durata: 1000 })
  await guarda({ episodio: 3 })
  assert.equal((await mia()).prossimo.speciale.id, s.faro)
  await guarda({ speciale: s.faro })
  assert.equal((await mia()).prossimo.speciale.id, s.molo)
  await guarda({ episodio: 4 })
  const v = await mia()
  assert.deepEqual([v.episodio, v.speciali.ilmolo], [4, undefined])
})

test('gli speciali senza un posto si guardano di seguito, come ultima stagione', async (t) => {
  const { s, mia, guarda } = prepara(t)
  for (const episodio of [2, 3, 4]) await guarda({ episodio })
  let v = await mia()
  assert.deepEqual([v.episodio, v.stato, v.prossimo.speciale.id], [4, 'in_corso', s.quinte])
  await guarda({ speciale: s.quinte })
  v = await mia()
  assert.deepEqual([v.stato, v.prossimo.speciale.id], ['in_corso', s.errori])
  await guarda({ speciale: s.errori })
  v = await mia()
  assert.deepEqual([v.stato, v.prossimo], ['completato', null])
  assert.ok(v.finita_il)
})

test('un anime finisce con l\'ultimo episodio, come su AniList', async (t) => {
  const { db, admin, titolo } = prepara(t)
  titolo(30, 'Nuvola', { episodi: 2, file: ['a mp4 1', 'a mp4 2'] })
  db.exec(`INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, fino, visto_il, riepilogo) VALUES ('archivio','Nuvola - 02R - Il riassunto.mp4','s','x','',1,0,2,2,0,1);
    INSERT INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES ('archivio','Nuvola - 02R - Il riassunto.mp4',30,2)`)
  const { id } = db.prepare('SELECT id FROM visione WHERE anime_id = 30').get() as { id: number }
  await admin('POST', `/visioni/${id}/video`, { episodio: 2, secondi: 950, durata: 1000 })
  assert.equal((db.prepare('SELECT stato FROM visione WHERE id = ?').get(id) as { stato: string }).stato, 'completato')
})

test('a mano: +1 segna lo speciale, -1 lo toglie, e tornando indietro spariscono quelli più avanti', async (t) => {
  const { s, id, admin, mia, avanza } = prepara(t)
  await avanza()
  assert.deepEqual(await avanza(), { ok: true, stato: 'in_corso', speciale: s.ponte })
  assert.deepEqual([(await mia()).episodio, (await mia()).prossimo.speciale], [2, undefined])
  await avanza(-1)
  assert.deepEqual([(await mia()).episodio, (await mia()).prossimo.speciale.id], [2, s.ponte])
  // Dalle uscite nuove si segna proprio l'episodio.
  await avanza(1, { episodio: true })
  assert.equal((await mia()).episodio, 3)
  assert.equal((await admin('POST', `/visioni/${id}/speciale`, { speciale: s.faro, visto: true })).codice, 200)
  await admin('PATCH', `/visioni/${id}`, { episodio: 1 })
  assert.deepEqual((await mia()).speciali, {})
  assert.equal((await admin('POST', `/visioni/${id}/speciale`, { speciale: 99999, visto: true })).codice, 404)
})

test('annullare uno speciale segnato da solo lo rimette da vedere', async (t) => {
  const { s, id, admin, mia, guarda } = prepara(t)
  await guarda({ episodio: 2 })
  const prima = await mia()
  await guarda({ speciale: s.ponte })
  const { automatico } = (await admin('GET', '/lista')).dati
  assert.deepEqual([automatico.episodio, automatico.speciale], [2, { id: s.ponte, nome: 'Il ponte' }])
  await admin('POST', `/visioni/${id}/speciale`, { speciale: s.ponte, visto: false })
  await admin('PUT', `/visioni/${id}/posizione`, automatico.prima)
  const v = await mia()
  assert.deepEqual([v.vista_il, v.prossimo.speciale.id], [prima.vista_il, s.ponte])
})

test('uno speciale rinominato o spostato resta visto', async (t) => {
  const { s, db, mia, guarda } = prepara(t)
  await guarda({ speciale: s.ponte })
  db.exec("UPDATE file SET percorso = 'Rotta - 2x02 (S3) - Il ponte.mp4', episodio = 3, fino = 3 WHERE percorso LIKE '%Il ponte%'; UPDATE file_singolo SET percorso = 'Rotta - 2x02 (S3) - Il ponte.mp4', episodio = 3 WHERE percorso LIKE '%Il ponte%'")
  assert.equal((await mia()).speciali.ilponte.visto, true)
})

test('contano nelle statistiche come episodi', async (t) => {
  const { s, admin, guarda } = prepara(t)
  const leggi = async () => { const { periodi } = (await admin('GET', '/statistiche?altri=true')).dati; return periodi.map((p: { episodi: number }) => p.episodi) }
  await guarda({ episodio: 2 })
  const prima = await leggi()
  await guarda({ speciale: s.ponte })
  assert.deepEqual(await leggi(), prima.map((n: number) => n + 1))
})

test('ospite: punto di ripresa, visto e successivo valgono anche per gli speciali', async (t) => {
  const { s, db, giulia, marco, sua, guardaOspite } = prepara(t)
  db.exec('DELETE FROM visione_amico WHERE amico_id = 1')
  await guardaOspite({ episodio: 1 }); await guardaOspite({ episodio: 2 })
  assert.deepEqual((await sua()).prossimo, { episodio: 2.5, fino: 2.5, web: true, avviso: null, speciale: { id: s.ponte, nome: 'Il ponte' } })
  assert.deepEqual(await guardaOspite({ speciale: s.ponte }, 400), { visto: false })
  assert.deepEqual((await sua()).ripresa, { secondi: 400, durata: 1000 })
  const apri = async () => (await giulia('POST', '/ospite/titoli/20/apri', { speciale: s.ponte })).dati
  assert.deepEqual([(await apri()).inizio, (await apri()).conta], [395, true])
  assert.deepEqual(await guardaOspite({ speciale: s.ponte }), { visto: true })
  const m = await sua()
  assert.deepEqual([m.episodio, m.prossimo.episodio, m.speciali], [2, 3, [{ id: s.ponte, visto: true, secondi: 0, durata: 0 }]])
  assert.deepEqual([(await apri()).inizio, (await apri()).conta], [0, false])
  // Ognuno il suo.
  assert.equal((await marco('GET', '/ospite/titoli/20')).dati.mia, null)
  await giulia('POST', '/ospite/lista/20/speciale', { speciale: s.ponte, visto: false })
  assert.deepEqual((await sua()).prossimo.speciale.id, s.ponte)
  assert.equal((await giulia('POST', '/ospite/lista/20/speciale', { speciale: 99999, visto: true })).codice, 404)
  for (const x of [{ speciale: s.ponte }, { episodio: 3 }, { episodio: 4 }]) await guardaOspite(x)
  assert.deepEqual([(await sua()).stato, (await sua()).prossimo.speciale.id], ['in_corso', s.quinte])
  await guardaOspite({ speciale: s.quinte }); await guardaOspite({ speciale: s.errori })
  assert.equal((await sua()).stato, 'completato')
  assert.equal(/\.mp4/.test((await giulia('GET', '/ospite/titoli/20')).testo), false)
})

test('insieme: lo speciale visto con l\'amministratore è visto anche per l\'ospite, e si annulla con lui', async (t) => {
  const { s, id, admin, sua, guarda } = prepara(t)
  await guarda({ episodio: 2 })
  await guarda({ speciale: s.ponte })
  assert.deepEqual([(await sua()).episodio, (await sua()).speciali.map((x: { visto: boolean }) => x.visto)], [2, [true]])
  await admin('POST', `/visioni/${id}/speciale`, { speciale: s.ponte, visto: false })
  assert.deepEqual((await sua()).speciali, [])
})

test('il successivo nel lettore segue episodi e speciali', () => {
  const file = [1, 2, 3, 4].map((episodio) => ({ episodio, fino: episodio, web: true }))
  const x = (id: number, dopo: number, stagione: number | null, web = true) => ({ id, dopo, stagione, web, nome: `n${id}` })
  const serie = { episodi: 4, usciti: 4, speciali: [x(1, 0, 1), x(2, 2, 2), x(3, 2, 2, false), x(4, 2, 2), x(5, 1, 0), x(6, 2, 0)] }
  const vai = (episodio: number, speciale?: number) => { const r = successivo(file, { episodio, fino: episodio, speciale }, serie); return r.speciale ? `S${r.speciale.id}` : r.perche ?? r.episodio }
  assert.deepEqual([vai(0.5, 1), vai(1), vai(2), vai(2.5, 2), vai(2.5, 4), vai(4), vai(1.5, 5), vai(2.5, 6)], [1, 2, 'S2', 'S4', 3, 'S5', 'S6', 'ultimo'])
})

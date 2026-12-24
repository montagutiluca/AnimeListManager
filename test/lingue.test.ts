import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { casa } from './aiuti-ospiti.ts'
import { carica } from '../server/compatibilita.ts'
import { discoDiretto } from '../server/disco.ts'
import { creaElenco } from '../server/elenco.ts'
import { dalNome, daTracce } from '../server/lingue.ts'

function prepara(t: TestContext) {
  const c = casa(t)
  const disco = discoDiretto({ locale: c.cartella, archivio: c.cartella }, () => {})
  const elenco = (...righe: [string, string, string?, string?][]) => ['Motivo;Percorso;Dimensione (MB);Audio;Sottotitoli', ...righe.map(([nome, audio, sotto = '', motivo = '']) => `${motivo};${join(c.cartella, nome)};0,0;${audio.includes(',') ? `"${audio}"` : audio};${sotto}`)].join('\r\n')
  const visione = (anime: number) => (c.db.prepare('SELECT id FROM visione WHERE anime_id = ?').get(anime) as { id: number }).id
  const scegli = (anime: number, ...lingue: string[]) => c.admin('PATCH', `/visioni/${visione(anime)}`, { lingue })
  const inLista = async (anime: number) => (await c.admin('GET', '/lista')).dati.visioni.find((v: { anime_id: number }) => v.anime_id === anime)
  return { ...c, disco, elenco, scegli, inLista }
}

test('le tracce diventano le lingue della lista', () => {
  const casi: [string, string, string[]][] = [
    ['ita', '', ['ita']], ['ita,eng', '', ['ita', 'eng']], ['jpn', '', ['sub']], ['chi', 'ita', ['cin']], ['zho', '', ['cin']], ['kor', 'ita', ['altra']],
    ['ita,jpn', 'ita', ['sub', 'ita']],
    // Accanto all'italiano, senza sottotitoli non è una versione sottotitolata.
    ['ita,jpn', '', ['ita']],
    // "Inglese" da solo e senza sottotitoli lo scrivono i programmi quando non sanno la lingua.
    ['eng', '', []], ['eng', 'ita', ['eng']],
    ['und', '', []], ['any', '', []], ['', '', []], ['und,ita', '', ['ita']],
  ]
  for (const [audio, sotto, attese] of casi) assert.deepEqual(daTracce(audio, sotto), attese, `${audio} + ${sotto}`)
})

test('senza tracce si guarda il nome del file', () => {
  assert.deepEqual(['A - 01 [SUB ITA].mp4', 'A_Ep_01_SUB_ITA.mp4', 'A_Ep_01_ITA.mp4', 'A 01 (ITA).mkv', 'Vita da capitano 01.mkv', 'SubITA/A 01.mkv'].map(dalNome),
    ['sub', 'sub', 'ita', 'ita', null, null])
})

test('si scelgono più lingue, e quelle di prima restano valide', async (t) => {
  const { titolo, db, scegli, inLista, admin } = prepara(t)
  titolo(1, 'Alfa')
  assert.deepEqual((await inLista(1)).lingue, [])
  db.exec("UPDATE visione SET lingua = 'sub'")
  assert.deepEqual((await inLista(1)).lingue, ['sub'])
  assert.equal((await scegli(1, 'eng', 'sub', 'altra')).codice, 200)
  assert.deepEqual((await inLista(1)).lingue, ['sub', 'altra', 'eng'])
  assert.equal((await scegli(1, 'fra')).codice, 400)
  await admin('PATCH', `/visioni/${(await inLista(1)).id}`, { voto: 9 })
  assert.deepEqual((await inLista(1)).lingue, ['sub', 'altra', 'eng'], 'cambiando altro non si perdono')
  await scegli(1)
  assert.deepEqual((await inLista(1)).lingue, [])
})

test('la lista segnala le lingue che non corrispondono ai file', async (t) => {
  const { titolo, db, disco, elenco, scegli, inLista, admin } = prepara(t)
  titolo(1, 'Alfa', { file: ['a mkv 1', 'a mkv 2', 'a mkv 3'] })
  assert.equal((await inLista(1)).tracce, null, 'senza sapere nulla non si segnala nulla')
  await carica(db, disco, elenco(['Alfa riservato 1.mkv', 'ita,eng'], ['Alfa riservato 2.mkv', 'ita'], ['Alfa riservato 3.mkv', 'und']))
  assert.deepEqual((await inLista(1)).tracce, { inPiu: ['ita', 'eng'], mancano: [] })
  await scegli(1, 'ita', 'eng', 'sub')
  assert.deepEqual((await inLista(1)).tracce, { inPiu: [], mancano: ['sub', 'eng'] })
  await scegli(1, 'ita')
  assert.deepEqual((await inLista(1)).tracce, { inPiu: ['eng'], mancano: [] })
  assert.deepEqual((await admin('GET', '/anime/1')).dati.tracce, {
    totale: 3, noti: 2, lingue: [{ id: 'ita', episodi: '1-2', quanti: 2, senza: '', quantiSenza: 0 }, { id: 'eng', episodi: '1', quanti: 1, senza: '2', quantiSenza: 1 }],
  })
})

test('due versioni dello stesso episodio si sommano', async (t) => {
  const { titolo, db, disco, elenco, scegli, inLista } = prepara(t)
  titolo(1, 'Alfa', { file: ['a mkv 1', 'a mp4 1'] })
  await carica(db, disco, elenco(['Alfa riservato 1.mkv', 'ita'], ['Alfa riservato 1.mp4', 'jpn']))
  await scegli(1, 'ita', 'sub')
  assert.equal((await inLista(1)).tracce, null)
})

test('"SUB ITA" nel nome va bene per ogni lingua sottotitolata', async (t) => {
  const { titolo, scegli, inLista } = prepara(t)
  titolo(1, 'Alfa SUB ITA', { file: ['a mp4 1'] })
  assert.deepEqual((await inLista(1)).tracce, { inPiu: ['sub'], mancano: [] })
  for (const l of ['sub', 'cin', 'altra']) { await scegli(1, l); assert.equal((await inLista(1)).tracce, null, l) }
  await scegli(1, 'ita')
  assert.deepEqual((await inLista(1)).tracce, { inPiu: ['sub'], mancano: ['ita'] })
})

test('gli ospiti leggono le lingue indicate, non i file', async (t) => {
  const { titolo, giulia, scegli, db } = prepara(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  await scegli(1, 'ita')
  // Una seconda visione dello stesso titolo, in un'altra lingua.
  db.exec("INSERT INTO visione (anime_id, stato, rewatch, lingua, creata_il) VALUES (1, 'in_corso', 1, 'cin', 0)")
  const { titoli } = (await giulia('GET', '/ospite/catalogo')).dati
  assert.deepEqual(titoli[0].lingue, ['cin', 'ita'])
  const r = (await giulia('GET', '/ospite/titoli/1')).dati
  assert.deepEqual([r.lingue, r.tracce], [['cin', 'ita'], undefined])
})

test('l\'elenco di VideoOptimizer si legge da solo quando cambia', async (t) => {
  const { titolo, db, disco, elenco, cartella } = prepara(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  const file = join(cartella, 'videooptimizer.csv')
  let letture = 0
  const e = creaElenco(db, disco, file, async () => { letture++ })
  await e.controlla()
  assert.deepEqual([e.stato().letto_il, e.stato().errore, letture], [null, null, 0])
  writeFileSync(file, elenco(['Alfa riservato 1.mkv', 'ita', '', 'audio ac3']))
  utimesSync(file, 1_700_000_000, 1_700_000_000)
  await e.controlla()
  await e.controlla()
  assert.deepEqual([e.stato().muti, e.stato().letto_il, letture], [1, 1_700_000_000_000, 1], 'prima rilegge le cartelle, e una volta sola')
  writeFileSync(file, 'rovinato')
  await e.controlla()
  assert.match(e.stato().errore ?? '', /elenco/i)
  assert.equal(e.stato().muti, 1, 'resta quello di prima')
  writeFileSync(file, elenco(['Alfa riservato 1.mkv', 'ita']))
  await e.controlla()
  assert.deepEqual([e.stato().errore, e.stato().muti], [null, 0])
})

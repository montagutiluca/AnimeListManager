import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { casa } from './aiuti-ospiti.ts'
import { apriDb } from '../server/db.ts'
import { scansionaTutto } from '../server/archivio.ts'
import { carica, esitoDi, leggiCsv } from '../server/compatibilita.ts'
import { discoDiretto } from '../server/disco.ts'

const TESTATA = 'Browser;Motivo;Azione consigliata;Libreria;Percorso;Dimensione (MB)'
const riga = (motivo: string, percorso: string, mb = '0,0') => `audio o contenitore;"${motivo}";Azione;Film;${percorso.includes(';') ? `"${percorso}"` : percorso};${mb}`
const elenco = (...righe: string[]) => `\uFEFF${[TESTATA, ...righe].join('\r\n')}\r\n`

function prepara(t: TestContext) {
  const c = casa(t)
  c.titolo(1, 'Alfa', { file: ['a mkv 1', 'a mkv 2', 'a mkv 3'] })
  c.titolo(2, 'Beta', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['a mkv 1'] })
  c.titolo(3, 'Gamma', { file: ['a mkv 1'] })
  const nas = (nome: string) => join(c.cartella, nome)
  const disco = discoDiretto({ locale: c.cartella, archivio: c.cartella }, () => {})
  const invia = (...righe: string[]) => carica(c.db, disco, elenco(...righe))
  return { ...c, disco, nas, invia }
}

test('dal motivo si capisce che cosa succede nel browser', () => {
  assert.deepEqual(['audio ac3', 'audio dts', 'video MPEG-4 (DivX/Xvid)', 'video vp6f', 'video MPEG-4 (DivX/Xvid), contenitore .avi, audio ac3', 'contenitore .ts',
    'immagine di un disco', 'file illeggibile', 'video H.264 10 bit', 'audio vorbis', 'video H.264 10 bit, audio ac3'].map(esitoDi),
  ['muto', 'muto', 'chiuso', 'chiuso', 'chiuso', 'chiuso', 'chiuso', 'chiuso', 'forse', 'forse', 'muto'])
})

test('l\'elenco si legge anche con virgolette e punti e virgola nei nomi', () => {
  assert.deepEqual(leggiCsv(elenco(riga('audio ac3', 'X:\\A; B\\C.mkv', '217,7'))), [{ motivo: 'audio ac3', percorso: 'X:\\A; B\\C.mkv', byte: Math.round(217.7 * 2 ** 20), audio: '', sottotitoli: '', indicate: '' }])
  assert.deepEqual(leggiCsv(elenco()), [])
  assert.throws(() => leggiCsv('Titolo;Anno\r\nAlfa;2020'), /elenco/i)
})

test('dopo aver caricato l\'elenco la lista dice quali titoli sono muti o non si aprono', async (t) => {
  const { admin, invia, nas } = prepara(t)
  const r = await invia(riga('audio ac3', nas('Alfa riservato 1.mkv')), riga('audio ac3', nas('Alfa riservato 2.mkv').toUpperCase()), riga('video MPEG-4 (DivX/Xvid)', nas('Beta riservato 1.mkv')), riga('audio ac3', 'Q:\\Altro\\x.mkv'))
  assert.deepEqual([r.trovati, r.sistemati, r.altrove], [3, 0, 1])
  assert.deepEqual([r.chiusi, r.muti, r.forse], [1, 2, 0])
  assert.ok(r.letto_il! > 0)
  const { visioni } = (await admin('GET', '/lista')).dati
  assert.deepEqual(visioni.map((v: { anime_id: number; problemi: unknown }) => [v.anime_id, v.problemi]).sort(), [[1, { chiusi: 0, muti: 2, forse: 0 }], [2, { chiusi: 1, muti: 0, forse: 0 }], [3, null]])
})

test('la scheda elenca episodi, motivo e cartella', async (t) => {
  const { admin, invia, nas } = prepara(t)
  await invia(riga('audio ac3', nas('Alfa riservato 1.mkv')), riga('audio ac3', nas('Alfa riservato 2.mkv')), riga('video vp6f', nas('Alfa riservato 3.mkv')))
  assert.deepEqual((await admin('GET', '/anime/1')).dati.problemi, [
    { esito: 'chiuso', motivo: 'video vp6f', episodi: '3', quanti: 1, cartelle: ['.'] }, { esito: 'muto', motivo: 'audio ac3', episodi: '1-2', quanti: 2, cartelle: ['.'] }])
  assert.deepEqual((await admin('GET', '/anime/3')).dati.problemi, [])
})

test('senza elenco si riconoscono comunque i formati dal nome', async (t) => {
  const { admin, titolo } = prepara(t)
  titolo(4, 'Delta', { file: ['a avi 1', 'l avi 2'] })
  assert.deepEqual((await admin('GET', '/anime/4')).dati.problemi, [{ esito: 'chiuso', motivo: 'contenitore .avi', episodi: '1', quanti: 1, cartelle: ['.'] }])
})

test('con una versione buona dello stesso episodio non c\'è nulla da segnalare', async (t) => {
  const { admin, invia, nas, titolo } = prepara(t)
  titolo(5, 'Eta', { file: ['a mkv 1', 'a mp4 1'] })
  await invia(riga('audio ac3', nas('Eta riservato 1.mkv')))
  assert.deepEqual((await admin('GET', '/anime/5')).dati.problemi, [])
})

test('l\'ospite non apre ciò che il browser non legge, e sa prima se un video è muto', async (t) => {
  const { giulia, invia, nas } = prepara(t)
  await invia(riga('audio ac3', nas('Alfa riservato 1.mkv')), riga('video vp6f', nas('Alfa riservato 2.mkv')), riga('video vp6f', nas('Beta riservato 1.mkv')))
  const { testo, dati } = await giulia('GET', '/ospite/titoli/1')
  assert.deepEqual(dati.presenti.map((e: { numero: number; web: boolean; avviso: string | null }) => [e.numero, e.web, e.avviso]), [[1, true, 'muto'], [2, false, null], [3, true, null]])
  assert.doesNotMatch(testo, /vp6|ac3|riservato/)
  assert.equal((await giulia('POST', '/ospite/titoli/1/apri', { episodio: 2 })).codice, 409)
  assert.equal((await giulia('POST', '/ospite/titoli/1/apri', { episodio: 1 })).codice, 200)
  const { titoli } = (await giulia('GET', '/ospite/catalogo')).dati
  assert.equal(titoli.find((x: { id: number }) => x.id === 2).web, false)
  assert.ok((await giulia('GET', '/compatibilita')).codice >= 401)
})

test('all\'amministratore il lettore dice subito che serve VLC', async (t) => {
  const { admin, db, invia, nas } = prepara(t)
  await invia(riga('video vp6f', nas('Beta riservato 1.mkv')))
  const id = (nome: string) => (db.prepare('SELECT id FROM file WHERE nome = ?').get(nome) as { id: number }).id
  assert.equal((await admin('POST', `/file/${id('Beta')}/collegamento`)).dati.impossibile, true)
  assert.equal((await admin('POST', `/file/${id('Gamma')}/collegamento`)).dati.impossibile, undefined)
})

test('un file già convertito dopo l\'analisi non si segnala', async (t) => {
  const { invia, nas } = prepara(t)
  const r = await invia(riga('audio ac3', nas('Alfa riservato 1.mkv'), '350,2'), riga('audio ac3', nas('Alfa riservato 2.mkv')))
  assert.deepEqual([r.trovati, r.sistemati, r.muti], [1, 1, 1])
})

test('un elenco sbagliato non cancella quello di prima, uno vuoto sì', async (t) => {
  const { admin, db, disco, invia, nas } = prepara(t)
  await invia(riga('audio ac3', nas('Alfa riservato 1.mkv')))
  await assert.rejects(carica(db, disco, 'niente'), /elenco/i)
  await assert.rejects(invia(riga('audio ac3', 'Q:\\Altro\\x.mkv')), /cartelle/)
  assert.equal((await admin('GET', '/compatibilita')).dati.muti, 1)
  await invia()
  assert.equal((await admin('GET', '/compatibilita')).dati.muti, 0)
})

test('rileggendo le cartelle l\'avviso sparisce dai file convertiti, e solo da quelli', async (t) => {
  const { cartella } = casa(t)
  const cartoni = join(cartella, 'Cartoni', 'Serie'), film = join(cartella, 'Film'), pc = join(cartella, 'Video')
  for (const c of [cartoni, film, pc]) mkdirSync(c, { recursive: true })
  const db = apriDb(':memory:')
  const f = { uno: join(cartoni, 'Serie - 01.mkv'), due: join(cartoni, 'Serie - 02.mkv'), tre: join(cartoni, 'Serie - 03.mp4'), film: join(film, 'Beta (2010).avi'), pc: join(pc, 'Altra - 01.mp4') }
  for (const p of Object.values(f)) writeFileSync(p, '0123456789')
  const disco = discoDiretto({ locale: pc, archivio: join(cartella, 'Cartoni') }, () => {}, undefined, undefined, { Film: film })
  await scansionaTutto(db, disco)
  const r = await carica(db, disco, elenco(...Object.values(f).map((p) => riga('audio ac3', p))))
  assert.deepEqual([r.trovati, r.altrove], [5, 0])
  const restano = () => (db.prepare('SELECT f.percorso FROM problema_web p JOIN file f ON f.id = p.file_id ORDER BY f.percorso').all() as { percorso: string }[]).map((x) => x.percorso.split(/[\\/]/).at(-1))
  await scansionaTutto(db, disco)
  assert.equal(restano().length, 5)
  writeFileSync(f.uno, Buffer.alloc(300_000))
  for (const p of [f.tre, f.film, f.pc]) renameSync(p, p.replace(/\.\w+$/, '.mkv'))
  await scansionaTutto(db, disco)
  assert.deepEqual(restano(), ['Serie - 02.mkv'])
  rmSync(f.due)
  await scansionaTutto(db, disco)
  assert.deepEqual(restano(), [])
})

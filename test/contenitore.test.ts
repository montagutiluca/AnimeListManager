import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { apriContenitore, pulisci, rattoppa, type Battuta } from '../server/contenitore.ts'
import { creaSottotitoli } from '../server/sottotitoli.ts'
import { casa } from './aiuti-ospiti.ts'

// Tre secondi di immagini generate, due tracce audio (ita, jpn) e due di sottotitoli (ita, e "solo cartelli" senza lingua).
const MKV = join(import.meta.dirname, 'campioni', 'campione.mkv'), MP4 = join(import.meta.dirname, 'campioni', 'campione.mp4')

function cartella(t: TestContext) {
  const c = mkdtempSync(join(tmpdir(), 'alm-k-'))
  t.after(() => rmSync(c, { recursive: true, force: true }))
  return c
}
async function apri(p: string) {
  const fh = await open(p)
  try { return await apriContenitore(fh, (await fh.stat()).size, extname(p)) } finally { await fh.close() }
}
const leggi = async (p: string, i: number) => (await creaSottotitoli().chiedi(1, (await apri(p))!, p, i, 0))
const tondo = (b: Battuta[]) => b.map(([da, a, ...x]) => [Math.round(da * 10) / 10, Math.round(a * 10) / 10, ...x])
const ATTESE = [[0.2, 1, '<i>Prima</i> riga\nsu due', 0], [1.5, 2.5, 'In alto & fine', 1]]

test('MKV: tracce, lingue e sottotitoli', async () => {
  const c = (await apri(MKV))!
  assert.deepEqual(c.audio.map((a) => [a.indice, a.lingua, a.web]), [[0, 'ita', true], [1, 'jpn', false]])
  assert.deepEqual(c.sottotitoli.map((s) => [s.lingua, s.cartelli, s.testo]), [['ita', false, true], [c.sottotitoli[1].lingua, true, true]])
  assert.ok(c.indicizzato(0))
  assert.deepEqual(tondo((await leggi(MKV, 0)).battute), ATTESE)
  assert.deepEqual(tondo((await leggi(MKV, 1)).battute), [[2, 2.8, 'Cartello', 0]])
})

test('MKV senza indice: i sottotitoli si trovano scorrendo il file', async (t) => {
  const p = join(cartella(t), 'x.mkv'), b = readFileSync(MKV)
  for (let i = b.indexOf('1c53bb6b', 0, 'hex'); i >= 0; i = b.indexOf('1c53bb6b', i + 4, 'hex')) b[i + 3] = 0x6c
  writeFileSync(p, b)
  assert.equal((await apri(p))!.indicizzato(0), false)
  const r = await leggi(p, 0)
  assert.equal(r.completo, true)
  assert.deepEqual(tondo(r.battute), ATTESE)
})

test('MP4: tracce, lingue e sottotitoli', async () => {
  const c = (await apri(MP4))!
  assert.deepEqual(c.audio.map((a) => [a.lingua, a.web]), [['ita', true], ['jpn', true]])
  assert.deepEqual(c.sottotitoli.map((s) => [s.lingua, s.testo]), [['ita', true], ['und', true]])
  assert.deepEqual(tondo((await leggi(MP4, 0)).battute).map((x) => x.slice(0, 2)), [[0.2, 1], [1.5, 2.5]])
  assert.match((await leggi(MP4, 0)).battute[1][2], /In alto & fine/)
})

test('sottotitoli compressi e senza durata', async (t) => {
  // Un MKV minimo scritto a mano: ffmpeg non comprime i sottotitoli, molti programmi sì.
  const e = (id: string, ...d: (Buffer | number | string)[]): Buffer => {
    const dati = Buffer.concat(d.map((x) => (typeof x === 'number' ? Buffer.from([x]) : typeof x === 'string' ? Buffer.from(x) : x)))
    const n = Buffer.alloc(4); n.writeUInt32BE(dati.length + 0x10000000)
    return Buffer.concat([Buffer.from(id, 'hex'), n, dati])
  }
  const blocco = (ms: number, testo: string) => e('a3', 0x81, ms >> 8, ms & 255, 0, deflateSync(testo))
  const file = Buffer.concat([e('1a45dfa3', e('4282', 'matroska')), e('18538067',
    e('1654ae6b', e('ae', e('d7', 1), e('83', 0x11), e('86', 'S_TEXT/UTF8'), e('22b59c', 'ita'), e('6d80', e('6240', e('5034', e('4254', 0)))))),
    e('1f43b675', e('e7', 0), blocco(500, 'Uno'), blocco(1200, 'Due')))])
  const p = join(cartella(t), 'z.mkv')
  writeFileSync(p, file)
  assert.deepEqual((await leggi(p, 0)).battute, [[0.5, 1.2, 'Uno', 0], [1.2, 6.2, 'Due', 0]])
})

test('file rovinati o non previsti non fanno danni', async (t) => {
  const d = cartella(t)
  for (const [nome, dati] of [['a.mkv', 'xx'], ['b.mp4', '0123456789'], ['c.avi', 'RIFF'], ['d.mkv', readFileSync(MKV).subarray(0, 200)], ['e.mp4', readFileSync(MP4).subarray(0, 300)], ['f.mkv', '']] as const) {
    writeFileSync(join(d, nome), dati)
    assert.equal(await apri(join(d, nome)), null, nome)
  }
})

test('testo: restano solo le parole, il corsivo e la posizione in alto', () => {
  assert.deepEqual(pulisci('{\\an8\\fs20}Ciao\\N{\\i1}mondo{\\i0}'), { testo: 'Ciao\n<i>mondo</i>', alto: 1 })
  assert.deepEqual(pulisci('<font color="red">Uno</font> <b>due</b> 3 < 4'), { testo: 'Uno due 3 ‹ 4', alto: 0 })
  assert.equal(pulisci('{\\p1}m 0 0 l 10 10{\\p0}'), null)
  assert.equal(pulisci('<i></i> '), null)
})

test('le toppe cambiano solo i byte giusti, anche a cavallo di due pezzi', () => {
  const toppe = [{ da: 3, byte: Buffer.from('AB') }, { da: 8, byte: Buffer.from('C') }]
  const b = Buffer.from('0123456789')
  assert.equal(rattoppa(b, 0, toppe).toString(), '012AB567C9')
  assert.equal(b.toString(), '0123456789')
  assert.equal(rattoppa(b.subarray(0, 4), 0, toppe).toString() + rattoppa(b.subarray(4), 4, toppe).toString(), '012AB567C9')
})

test('nel lettore: tracce, audio scelto, sottotitoli e scelte ricordate, per ognuno le sue', async (t) => {
  const { db, cartella, titolo, admin, giulia, marco } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  copyFileSync(MKV, join(cartella, 'Alfa riservato 1.mkv'))
  db.exec("INSERT INTO lingua_indicata SELECT id, '1:eng' FROM file")
  const mio = (await admin('POST', '/file/1/collegamento?anime=1')).dati
  assert.equal(mio.preferenze, undefined)
  const suo = (await giulia('POST', '/ospite/titoli/1/apri', { episodio: 1 })).dati
  assert.deepEqual(suo.tracce.audio.map((a: { lingua: string }) => a.lingua), ['ita', 'jpn'])
  assert.ok(!JSON.stringify(suo).includes('titolo'))

  const via = (u: string) => u.replace('/api', '')
  const intero = await giulia('GET', via(suo.url)), altro = await giulia('GET', `${via(suo.url)}?audio=1`)
  assert.equal(altro.testo.length, intero.testo.length)
  assert.deepEqual([intero.testo.includes('A_AAC'), altro.testo.includes('A_AAC'), altro.testo.includes('A_AC3')], [true, false, true])
  assert.equal((await giulia('GET', `${via(suo.url)}?audio=9`)).testo, intero.testo)

  const sub = via(suo.url).replace(/video\.mkv$/, 'sottotitoli/0')
  const r = await giulia('GET', `${sub}?da=0`)
  assert.deepEqual([r.codice, r.dati.completo, r.dati.battute.length], [200, true, 2])
  assert.equal((await giulia('GET', sub.replace('/0', '/7'))).codice, 404)
  // Il collegamento di un ospite non vale per un altro.
  assert.equal((await marco('GET', sub)).codice, 404)

  const scelte = { audio: 'jpn', sottotitoli: { jpn: 'ita', ita: 'ita:cartelli' }, velocita: 1.5, volume: 0.15 }
  assert.equal((await giulia('PUT', '/ospite/titoli/1/preferenze', scelte)).codice, 200)
  await giulia('PUT', '/ospite/titoli/1/preferenze', { ...scelte, velocita: 2 })
  assert.deepEqual((await giulia('POST', '/ospite/titoli/1/apri', { episodio: 1 })).dati.preferenze, { ...scelte, velocita: 2 })
  assert.equal((await marco('POST', '/ospite/titoli/1/apri', { episodio: 1 })).dati.preferenze, undefined)
  await admin('PUT', '/anime/1/preferenze', { audio: 'ita' })
  assert.deepEqual((await admin('POST', '/file/1/collegamento?anime=1')).dati.preferenze, { audio: 'ita' })
  assert.deepEqual([(await giulia('PUT', '/ospite/titoli/1/preferenze', { velocita: 9 })).codice, (await giulia('PUT', '/ospite/titoli/1/preferenze', { volume: 0 })).codice, (await giulia('PUT', '/ospite/titoli/99/preferenze', {})).codice, (await admin('PUT', '/anime/99/preferenze', {})).codice], [400, 400, 404, 404])
})

test('la lingua indicata in VideoOptimizer completa quella che il file non dice', async (t) => {
  const { db, cartella, titolo, admin } = casa(t)
  titolo(1, 'Beta', { file: ['a mp4 1'] })
  copyFileSync(MP4, join(cartella, 'Beta riservato 1.mp4'))
  const lingue = async () => (await admin('POST', '/file/1/collegamento')).dati.tracce.sottotitoli.map((s: { lingua: string }) => s.lingua)
  assert.deepEqual(await lingue(), ['ita', 'und'])
  db.exec("INSERT INTO lingua_indicata SELECT id, '0:eng,1:fre' FROM file")
  assert.deepEqual(await lingue(), ['ita', 'fre'])
})

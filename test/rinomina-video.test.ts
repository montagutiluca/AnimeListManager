import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { creaAltri } from '../server/altri.ts'
import { creaApp } from '../server/app.ts'
import { apriDb } from '../server/db.ts'
import { discoDiretto, leggiScrivibili } from '../server/disco.ts'
import { cartellaStagione, titoloScritto } from '../server/nomiVideo.ts'

import { casa } from './aiuti-ospiti.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-rv-'))
after(() => rmSync(base, { recursive: true, force: true }))
let giro = 0

interface Riga { id: number; attuale: string; nuovo: string; blocco: string | null; nota: string | null; aPosto: boolean; tmdb: string | null; accompagna: number; cartella: string | null }
type Titoli = Record<number, string | null>

/** Serie o film finti, già collegati alla loro scheda. `titoli`: per numero di episodio dall'inizio della serie. */
async function prepara(file: string[], scheda: { titolo: string; serie: boolean; anno?: number; quanti?: number[]; titoli?: Titoli; inglesi?: number[] }, scrivi = ['Film', 'Telefilm']) {
  const radice = join(base, String(++giro))
  for (const l of ['pc', 'Cartoni', 'Film', 'Telefilm']) mkdirSync(join(radice, l), { recursive: true })
  for (const f of file) { mkdirSync(dirname(join(radice, f)), { recursive: true }); writeFileSync(join(radice, f), `contenuto di ${f}`) }
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO impostazione (chiave, valore) VALUES ('tmdb', 'prova')").run()
  const disco = discoDiretto({ locale: join(radice, 'pc'), archivio: join(radice, 'Cartoni') }, () => {}, undefined, undefined, { Film: join(radice, 'Film'), Telefilm: join(radice, 'Telefilm') }, scrivi)
  const altri = creaAltri(db, { chiedi: () => async () => null, mappa: async () => new Map(), cerca: async () => [] })
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], disco, altri, cerca: async () => [] })
  const chiama = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, corpo: r.json() }
  }
  const { opere } = (await chiama('POST', '/altri/scansiona')).corpo as { opere: { chiave: string }[] }
  await altri.conferma([{ chiave: opere[0].chiave, come: 'mano', titolo: scheda.titolo }])
  const id = (db.prepare("SELECT id FROM anime WHERE tipo <> 'anime'").get() as { id: number }).id
  db.prepare('UPDATE anime SET anno = ? WHERE id = ?').run(scheda.anno ?? null, id)
  scheda.quanti?.forEach((q, i) => db.prepare('INSERT INTO stagione_video (anime_id, numero, episodi, tmdb) VALUES (?,?,?,?) ON CONFLICT(anime_id, numero) DO UPDATE SET tmdb = excluded.tmdb').run(id, i + 1, q, q))
  await chiama('POST', '/altri/scansiona')
  for (const [n, t] of Object.entries(scheda.titoli ?? {})) db.prepare('INSERT OR REPLACE INTO episodio (anime_id, numero, titolo, titolo_en) VALUES (?,?,?,?)').run(id, Number(n), t, scheda.inglesi?.includes(Number(n)) ? 1 : 0)
  const anteprima = async (q = '') => (await chiama('GET', `/anime/${id}/rinomina-video${q}`)).corpo as { righe: Riga[]; cartelle: { da: string; a: string; file: number; blocco: string | null }[]; ultima: { lotto: number; file: number; cartelle: number } | null }
  const rinomina = async (righe: Riga[], dividi = false) => (await chiama('POST', `/anime/${id}/rinomina-video`, { dividi, file: righe.map((r) => ({ id: r.id, nome: r.nuovo })) })).corpo as { lotto: number; fatti: number; cartelle: number; errori: { nome: string; motivo: string }[] }
  const legami = () => db.prepare('SELECT c.file_id, c.anime_id, c.episodio, c.fino, c.riepilogo FROM collegamento_tutti c ORDER BY 1').all()
  const elenco = (c: string) => readdirSync(join(radice, c)).sort()
  return { db, disco, id, radice, chiama, anteprima, rinomina, legami, elenco }
}
const nuovi = (r: Riga[]) => r.filter((x) => !x.aPosto).map((x) => x.nuovo)

test('titolo dell\'episodio scritto nel nome del file', () => {
  const t = (f: string) => titoloScritto(`@Telefilm/A-D/Serie/Stagione 01/${f}`)
  assert.equal(t('Lucifer S5E1.mkv'), '')
  assert.equal(t('Lucifer - 1x02 - Stay good Devil.mp4'), 'Stay good Devil')
  assert.equal(t('Lost_1x03_Tabula_rasa.avi'), 'Tabula rasa')
  assert.equal(t('Show.S01E02.Il.pilota.1080p.WEB-DL.ITA.ENG.x264-GRP.mkv'), 'Il pilota')
  assert.equal(t('Fringe 1x01-02 Pilota [ITA].avi'), 'Pilota')
  assert.equal(t('03 - La fuga.avi'), 'La fuga')
  assert.equal(t('La .Spada.S02E17.iTALiAN.PDTV.XviD-SiD.avi'), '')
  assert.equal(t('Show 3x02 - La congettura Mux By Tizio Crew.mkv'), 'La congettura')
  assert.equal(t('Episodio 4.avi'), '')
})

test('cartelle di stagione: si riconoscono solo quelle con un nome semplice, mai quella della serie', () => {
  const c = (p: string) => cartellaStagione(`@Telefilm/${p}`)
  assert.equal(c('R-Z/Supernatural/Serie 04'), 4)
  assert.equal(c('R-Z/Supernatural/Stagione 4'), 4)
  assert.equal(c('R-Z/Supernatural/04'), 4)
  assert.equal(c('0-9/24'), null, 'la serie si chiama 24')
  assert.equal(c('A-D/Avatar/Libro 1 - Acqua'), null)
  assert.equal(c('A-D/Babylon 5'), null)
  assert.equal(c('R-Z/Star Trek/08 - Lower Decks'), null)
})

test('Lucifer: i file in ordine restano, agli altri si aggiunge il titolo; collegamenti uguali e si torna indietro', async () => {
  const file = ['Stagione 01/Lucifer - 1x01 - Lucifer  Morningstar.mp4', 'Stagione 01/Lucifer - 1x02 - Stay good Devil.mp4', 'Stagione 02/Lucifer S2E1.mkv', 'Stagione 02/Lucifer S2E1.it.srt', 'Stagione 02/Lucifer S2E2.mkv', 'Stagione 02/Lucifer S2E10.mkv']
  const t = await prepara(file.map((f) => `Telefilm/I-M/Lucifer/${f}`), { titolo: 'Lucifer', serie: true, quanti: [2, 10], titoli: { 1: 'Il pilota', 2: 'Rimani buono diavolo', 3: 'Davvero triste: "Goliath"?', 4: 'Really sad', 12: null }, inglesi: [4] })
  const s2 = 'Telefilm/I-M/Lucifer/Stagione 02', prima = t.elenco(s2), legami = t.legami()
  const { righe, cartelle } = await t.anteprima()
  assert.deepEqual(righe.map((r) => [r.nuovo, r.aPosto, r.nota, r.accompagna, r.blocco]), [
    ['Lucifer - 1x01 - Lucifer  Morningstar', true, null, 0, null],
    ['Lucifer - 1x02 - Stay good Devil', true, null, 0, null],
    ["Lucifer - 2x01 - Davvero triste - 'Goliath'", false, null, 1, null],
    ['Lucifer - 2x02 - Really sad', false, 'inglese', 0, null],
    ['Lucifer - 2x10', false, 'senza', 0, null],
  ])
  assert.equal(righe[1].tmdb, 'Lucifer - 1x02 - Rimani buono diavolo', 'il titolo di TMDB si può scegliere')
  assert.deepEqual(cartelle, [])
  assert.deepEqual(t.elenco(s2), prima, "l'anteprima non tocca i file")

  const r = await t.rinomina(righe.filter((x) => !x.aPosto))
  assert.deepEqual([r.fatti, r.errori], [3, []])
  assert.deepEqual(t.elenco(s2), ["Lucifer - 2x01 - Davvero triste - 'Goliath'.it.srt", "Lucifer - 2x01 - Davvero triste - 'Goliath'.mkv", 'Lucifer - 2x02 - Really sad.mkv', 'Lucifer - 2x10.mkv'])
  assert.deepEqual(t.legami(), legami)
  await t.chiama('POST', '/altri/scansiona')
  assert.deepEqual(t.legami(), legami, 'anche dopo una nuova lettura')
  assert.equal((await t.anteprima()).ultima!.file, 3)

  await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)
  assert.deepEqual(t.elenco(s2), prima)
  assert.deepEqual(t.legami(), legami)
  assert.equal(readFileSync(join(t.radice, s2, 'Lucifer S2E10.mkv'), 'utf8'), `contenuto di ${s2}/Lucifer S2E10.mkv`)
  assert.equal((await t.anteprima()).ultima, null)
})

test('Star Trek: Lower Decks: divisione in stagioni a scelta, con i due punti tolti dal nome', async () => {
  const c = 'Telefilm/R-Z/Star Trek/08 - Lower Decks'
  const t = await prepara([1, 2].flatMap((s) => [1, 2].map((e) => `${c}/Star Trek Lower Decks S${s}E${e}.mkv`)), { titolo: 'Star Trek: Lower Decks', serie: true, quanti: [2, 2], titoli: { 1: 'Secondo contatto' } })
  const prima = t.elenco(c), legami = t.legami()
  assert.deepEqual((await t.anteprima()).righe.map((r) => [r.nuovo, r.cartella]).slice(0, 2), [['Star Trek - Lower Decks - 1x01 - Secondo contatto', null], ['Star Trek - Lower Decks - 1x02', null]])
  const { righe } = await t.anteprima('?dividi=true')
  assert.deepEqual(righe.map((r) => r.cartella), ['Stagione 01', 'Stagione 01', 'Stagione 02', 'Stagione 02'])
  const r = await t.rinomina(righe, true)
  assert.deepEqual([r.fatti, r.errori], [4, []])
  assert.deepEqual([t.elenco(c), t.elenco(`${c}/Stagione 02`)], [['Stagione 01', 'Stagione 02'], ['Star Trek - Lower Decks - 2x01.mkv', 'Star Trek - Lower Decks - 2x02.mkv']])
  await t.chiama('POST', '/altri/scansiona')
  assert.deepEqual(t.legami(), legami)
  assert.ok((await t.anteprima('?dividi=true')).righe.every((x) => x.aPosto), 'la seconda volta non c\'è più niente da fare')
  await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)
  assert.deepEqual(t.elenco(c), prima, 'le cartelle create spariscono')
})

test('con la divisione «Serie 04» diventa «Stagione 04», con tutto ciò che contiene', async () => {
  const c = 'Telefilm/R-Z/Supernatural'
  const t = await prepara([`${c}/Serie 04/Supernatural - 04x21 - Uno.mp4`, `${c}/Serie 04/Supernatural - 4x22 - Lucifero risorge.mp4`, `${c}/Serie 04/copertina.jpg`, `${c}/Serie 5/Supernatural - 5x01 - Due.mp4`, `${c}/Stagione 05/appunti.txt`], { titolo: 'Supernatural', serie: true })
  const legami = t.legami()
  assert.deepEqual((await t.anteprima()).cartelle, [], 'senza divisione le cartelle non si toccano')
  const p = await t.anteprima('?dividi=true')
  assert.deepEqual(p.cartelle.map((x) => [x.da, x.a, x.file, Boolean(x.blocco)]), [['Serie 04', 'Stagione 04', 2, false], ['Serie 5', 'Stagione 05', 1, true]])
  assert.deepEqual(nuovi(p.righe), ['Supernatural - 4x21 - Uno'])
  // Anche solo le cartelle, senza scegliere nessun file.
  const r = await t.rinomina(p.righe.filter((x) => !x.aPosto), true)
  assert.deepEqual([r.fatti, r.cartelle], [1, 1])
  assert.deepEqual([t.elenco(c), t.elenco(`${c}/Stagione 04`)], [['Serie 5', 'Stagione 04', 'Stagione 05'], ['Supernatural - 4x21 - Uno.mp4', 'Supernatural - 4x22 - Lucifero risorge.mp4', 'copertina.jpg']])
  assert.deepEqual(t.legami(), legami)
  await t.chiama('POST', `/rinomina/${r.lotto}/annulla`)
  assert.deepEqual([t.elenco(c), t.elenco(`${c}/Serie 04`)], [['Serie 04', 'Serie 5', 'Stagione 05'], ['Supernatural - 04x21 - Uno.mp4', 'Supernatural - 4x22 - Lucifero risorge.mp4', 'copertina.jpg']])
  assert.deepEqual(t.legami(), legami)
  const solo = await t.rinomina([], true)
  assert.deepEqual([solo.fatti, solo.cartelle], [0, 1])
  assert.equal((await t.anteprima()).ultima!.cartelle, 1)
})

test('film: titolo e anno; se il titolo è diverso lo si segnala, e le due versioni non si sovrascrivono', async () => {
  const t = await prepara(['Film/Azione/hook 720p.mkv', 'Film/Azione/hook 720p.srt'], { titolo: 'Hook', serie: false, anno: 1991 })
  const legami = t.legami()
  const [r] = (await t.anteprima()).righe
  assert.deepEqual([r.nuovo, r.nota, r.accompagna], ['Hook (1991)', null, 1])
  assert.equal((await t.rinomina([r])).fatti, 1)
  assert.deepEqual(t.elenco('Film/Azione'), ['Hook (1991).mkv', 'Hook (1991).srt'])
  await t.chiama('POST', '/altri/scansiona')
  assert.deepEqual(t.legami(), legami)

  // Il numero d'ordine di una saga non si toglie senza chiedere.
  for (const [file, titolo, nota] of [['Kung Fu Panda - 01', 'Kung Fu Panda', 'numero'], ['Big Hero 6', 'Big Hero 6', null], ['300', '300', null]] as const) {
    const x = await prepara([`Film/Azione/${file}.mkv`], { titolo, serie: false, anno: 2008 })
    assert.equal((await x.anteprima()).righe[0].nota, nota, file)
  }
  const d = await prepara(['Film/Azione/Capitan Uncino.mkv'], { titolo: 'Hook', serie: false, anno: 1991 })
  assert.equal((await d.anteprima()).righe[0].nota, 'titolo')
  const v = await prepara(['Film/Azione/Hook 720p.mkv', 'Film/Azione/Hook 1080p.mkv'], { titolo: 'Hook', serie: false, anno: 1991 })
  const righe = (await v.anteprima()).righe
  assert.ok(righe.every((x) => /stesso nome/.test(x.blocco!)))
  assert.equal((await v.rinomina(righe)).fatti, 1, 'il secondo si ferma')
  assert.equal(v.elenco('Film/Azione').length, 2)
})

test('nomi scritti a mano: non validi, occupati o con un altro numero non passano', async () => {
  const c = 'Telefilm/I-M/Lucifer/Stagione 01'
  const t = await prepara([`${c}/Lucifer S1E1.mkv`, `${c}/Lucifer S1E2.mkv`], { titolo: 'Lucifer', serie: true })
  const [r] = (await t.anteprima()).righe
  for (const nome of ['Lucifer - 1x02 - Altro', 'Lucifer', '../Lucifer - 1x01', 'a/Lucifer - 1x01', 'Lucifer - 1x01?', 'Lucifer S1E2', '.Lucifer - 1x01', '@Lucifer - 1x01', `Lucifer - 1x01 - ${'è'.repeat(200)}`]) {
    const e = await t.rinomina([{ ...r, nuovo: nome }])
    assert.deepEqual([e.fatti, e.errori.length], [0, 1], nome)
  }
  assert.deepEqual(t.elenco(c), ['Lucifer S1E1.mkv', 'Lucifer S1E2.mkv'])
})

test('gli ospiti non possono rinominare', async (t) => {
  const { titolo, admin, giulia } = casa(t)
  titolo(1, 'Rotta Nord', { tipo: 'telefilm', file: ['a mkv 1'] })
  for (const [m, corpo] of [['GET', undefined], ['POST', { file: [] }]] as const) {
    assert.equal((await giulia(m, '/anime/1/rinomina-video', corpo)).codice, 403)
    assert.equal((await admin(m, '/anime/1/rinomina-video', corpo)).codice, 200)
  }
})

test('uno spazio prima dell\'estensione si toglie', async () => {
  const t = await prepara(['Telefilm/N-Q/Poirot/Serie 01/Poirot - 1x02 - Delitto ai Mews .mp4'], { titolo: 'Poirot', serie: true })
  const { righe } = await t.anteprima()
  assert.deepEqual([righe[0].nuovo, righe[0].blocco], ['Poirot - 1x02 - Delitto ai Mews', null])
})

test('episodi doppi, speciali e video personali', async () => {
  const c = 'Telefilm/E-H/Fringe'
  const t = await prepara([`${c}/Fringe 1x01-02.avi`, `${c}/Fringe 1x03 Il fantasma.avi`, `${c}/Fringe 0x01 Dietro le quinte.avi`], { titolo: 'Fringe', serie: true, quanti: [3], titoli: { 1: 'Uno', 2: 'Due', 3: 'Tre' } })
  const righe = (await t.anteprima()).righe
  assert.deepEqual(nuovi(righe.filter((r) => !r.blocco)), ['Fringe - 1x01-02 - Uno + Due', 'Fringe - 1x03 - Il fantasma'])
  assert.match(righe.find((r) => /0x01/.test(r.attuale))!.blocco!, /speciale/i)
  const p = await prepara(['Film/Amatoriali/mare.mkv'], { titolo: 'Mare', serie: false })
  assert.equal((await p.chiama('GET', `/anime/${p.id}/rinomina-video`)).codice, 403)
})

test('si scrive solo nelle cartelle scelte, e mai da una all\'altra', async () => {
  assert.deepEqual(leggiScrivibili('Film, Telefilm,Altro', { Film: '/film', Telefilm: '/t' }), ['Film', 'Telefilm'])
  assert.deepEqual(leggiScrivibili(undefined, { Film: '/film' }), [])
  const f = join('@Film', 'Azione', 'Hook.mkv')
  const t = await prepara(['Film/Azione/Hook.mkv'], { titolo: 'Hook', serie: false }, ['Telefilm'])
  await assert.rejects(t.disco.sposta('archivio', f, join('@Film', 'Azione', 'Altro.mkv')), /sola lettura/)
  assert.equal((await t.chiama('GET', `/anime/${t.id}/rinomina-video`)).codice, 403)
  assert.equal((await t.chiama('GET', `/anime/${t.id}`)).corpo.rinominaVideo, false)
  const s = await prepara(['Film/Azione/Hook.mkv'], { titolo: 'Hook', serie: false })
  assert.equal((await s.chiama('GET', `/anime/${s.id}`)).corpo.rinominaVideo, true)
  for (const a of [join('@Telefilm', 'Hook.mkv'), 'Hook.mkv', `@Film/../Cartoni/Hook.mkv`, '@Film']) await assert.rejects(s.disco.sposta('archivio', f, a), /sola lettura|non valida/, a)
  await assert.rejects(s.disco.elimina(f, 'x'), /sola lettura/)
  await assert.rejects(s.disco.copia('archivio', f, 'locale', 'Hook.mkv'), /sola lettura/)
  assert.ok(existsSync(join(s.radice, 'Film/Azione/Hook.mkv')))
})

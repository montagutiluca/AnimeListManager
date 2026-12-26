import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { creaArchiviazione } from '../server/archiviazione.ts'
import { discoDiretto, type Disco } from '../server/disco.ts'
import { creaVisione } from '../server/lista.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-o-'))
after(() => rmSync(base, { recursive: true, force: true }))
let n = 0

interface Anime { id: number; titolo: string; formato?: string; episodi?: number | null; dopo?: number; tipo?: string }
/** `file`: percorso sul NAS -> [anime, episodio], oppure null se non è collegato. */
async function prepara(anime: Anime[], file: Record<string, [number, number] | null>, pc: Record<string, [number, number]> = {}) {
  const qui = join(base, String(++n)), radici = { locale: join(qui, 'pc'), archivio: join(qui, 'nas') }
  const scrivi = (r: string, f: string) => { mkdirSync(dirname(join(r, f)), { recursive: true }); writeFileSync(join(r, f), `contenuto di ${f}`) }
  for (const r of Object.values(radici)) mkdirSync(r, { recursive: true })
  Object.keys(file).forEach((f) => scrivi(radici.archivio, f)); Object.keys(pc).forEach((f) => scrivi(radici.locale, f))
  const db = apriDb(':memory:')
  for (const a of anime) {
    const rel = [...a.dopo ? [{ tipo: 'PREQUEL', anilistId: a.dopo, formato: 'TV' }] : [], ...anime.filter((x) => x.dopo === a.id).map((x) => ({ tipo: 'SEQUEL', anilistId: x.id, formato: x.formato ?? 'TV' }))]
    db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, formato, aggiornato_il, relazioni, anno, tipo) VALUES (?,?,?,?,?,0,?,?,?)")
      .run(a.id, a.tipo ? -a.id : a.id, a.titolo, a.episodi === undefined ? 12 : a.episodi, a.formato ?? 'TV', JSON.stringify(rel), 2000 + a.id, a.tipo ?? 'anime')
    creaVisione(db, a.id, { stato: 'in_corso' })
  }
  const guasti: Partial<Disco> = {}
  const vero = discoDiretto(radici, () => {}, undefined, async (f) => rmSync(f))
  const disco: Disco = { ...vero, sposta: (...a) => (guasti.sposta ?? vero.sposta)(...a) }
  let copie = 0
  const archiviazione = creaArchiviazione(db, disco, { pausa: 0 })
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], disco, archiviazione, cerca: async () => [], primaDiRiordinare: async () => { copie++ } })
  after(() => app.close())
  const chiama = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, ...r.json() }
  }
  await chiama('POST', '/archivio/scansiona')
  const collega = async (luogo: string, m: Record<string, [number, number] | null>) => {
    for (const [f, c] of Object.entries(m)) if (c) db.prepare('INSERT INTO file_singolo VALUES (?,?,?,?)').run(luogo, join(f), c[0], c[1])
  }
  await collega('archivio', file); await collega('locale', pc)
  const elenco = (r = radici.archivio) => readdirSync(r, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name).slice(r.length + 1).replaceAll('\\', '/')).sort()
  const cartelle = () => readdirSync(radici.archivio, { recursive: true, withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => join(x.parentPath, x.name).slice(radici.archivio.length + 1).replaceAll('\\', '/')).sort()
  /** id del file -> anime ed episodio: non deve cambiare mai. */
  const legami = () => (db.prepare('SELECT file_id, anime_id, episodio, fino, riepilogo FROM collegamento_tutti ORDER BY file_id').all() as object[]).map((x) => JSON.stringify(x))
  const singoli = () => (db.prepare('SELECT count(*) AS n FROM file_singolo').get() as { n: number }).n
  const prova = (cartella: string, o: object = {}) => chiama('POST', '/riordino/anteprima', { cartella: join(cartella), ...o })
  const nuovi = async (cartella: string, o: object = {}) => (await prova(cartella, o)).file.map((f: any) => f.a.replaceAll('\\', '/').split('/').slice(2).join('/')).sort()
  const vai = async (cartella: string, o: object = {}) => { const p = await prova(cartella, o); return chiama('POST', '/riordino', { cartella: join(cartella), ...o, firma: p.firma }) }
  return { db, radici, chiama, elenco, cartelle, legami, singoli, prova, nuovi, vai, guasti, archiviazione, copie: () => copie, scansiona: () => chiama('POST', '/archivio/scansiona') }
}
const due: Anime[] = [{ id: 1, titolo: 'Alfa' }, { id: 2, titolo: 'Alfa 2', dopo: 1 }]
const ep = (cartella: string, nome: string, anime: number, quanti: number, da = 1, scarto = 0) => Object.fromEntries(Array.from({ length: quanti }, (_, i): [string, [number, number]] => [`${cartella}/${nome} - ${String(da + i).padStart(2, '0')} - Titolo ${anime}.${da + i}.mp4`, [anime, da + i - scarto]]))

test('riordino: la prima stagione dalla radice a "Stagione 01", con collegamenti, sottotitoli e Annulla', async () => {
  const file = { ...ep('A-D/Alfa', 'Alfa', 1, 3), ...ep('A-D/Alfa/Serie 02', 'Alfa 2', 2, 2), 'A-D/Alfa/Alfa - 01 - Titolo 1.1.it.srt': null }
  const t = await prepara(due, file)
  const prima = t.elenco(), legami = t.legami()
  assert.deepEqual((await t.chiama('GET', '/riordino')).serie.map((s: any) => [s.stato, s.file, s.motivi]), [['cartelle', 5, []]])
  assert.deepEqual(await t.nuovi('A-D/Alfa'), ['Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4', 'Stagione 01/Alfa - 1x02 - Titolo 1.2.mp4', 'Stagione 01/Alfa - 1x03 - Titolo 1.3.mp4', 'Stagione 02/Alfa - 2x01 - Titolo 2.1.mp4', 'Stagione 02/Alfa - 2x02 - Titolo 2.2.mp4'])
  assert.deepEqual(t.elenco(), prima, "l'anteprima non tocca i file")
  const r = await t.vai('A-D/Alfa')
  assert.deepEqual([r.fatti, r.errori, t.copie()], [5, [], 1])
  assert.ok(t.elenco().includes('A-D/Alfa/Stagione 01/Alfa - 1x01 - Titolo 1.1.it.srt'))
  assert.equal(readFileSync(join(t.radici.archivio, 'A-D/Alfa/Stagione 02/Alfa - 2x01 - Titolo 2.1.mp4'), 'utf8'), 'contenuto di A-D/Alfa/Serie 02/Alfa 2 - 01 - Titolo 2.1.mp4')
  assert.deepEqual(t.cartelle(), ['A-D', 'A-D/Alfa', 'A-D/Alfa/Stagione 01', 'A-D/Alfa/Stagione 02'], 'la cartella rimasta vuota sparisce')
  assert.deepEqual(t.legami(), legami)
  assert.equal(t.singoli(), 0, 'i collegamenti tornano di gruppo')
  await t.scansiona()
  assert.deepEqual(t.legami(), legami, 'anche dopo una nuova lettura')
  assert.equal((await t.chiama('GET', '/riordino')).serie[0].stato, 'ordine')
  // Un episodio nuovo si collega da solo.
  writeFileSync(join(t.radici.archivio, 'A-D/Alfa/Stagione 02/Alfa - 2x03 - Nuovo.mp4'), 'x')
  await t.scansiona()
  assert.deepEqual(t.db.prepare("SELECT c.anime_id, c.episodio FROM collegamento c JOIN file f ON f.id = c.file_id WHERE f.nome = 'Alfa' AND f.stagione = 2 AND f.episodio = 3").all().map((x) => ({ ...x })), [{ anime_id: 2, episodio: 3 }])
  rmSync(join(t.radici.archivio, 'A-D/Alfa/Stagione 02/Alfa - 2x03 - Nuovo.mp4')); await t.scansiona()
  // Non si annulla dalla finestra di rinomina.
  assert.equal((await t.chiama('GET', '/anime/1/rinomina')).ultima, null)
  const { fatti } = await t.chiama('GET', '/riordino')
  assert.deepEqual(fatti.map((x: any) => [x.lotto, x.file]), [[r.lotto, 5]])
  assert.deepEqual([(await t.chiama('POST', `/riordino/${r.lotto}/annulla`)).fatti], [5])
  assert.deepEqual(t.elenco(), prima)
  assert.deepEqual(t.legami(), legami)
  assert.deepEqual(t.cartelle(), ['A-D', 'A-D/Alfa', 'A-D/Alfa/Serie 02'])
  assert.equal((await t.chiama('POST', `/riordino/${r.lotto}/annulla`)).codice, 404)
})

test('riordino: parti della stessa stagione di seguito, numeri già scritti rispettati, saghe a stagioni proprie', async () => {
  const spy: Anime[] = [{ id: 1, titolo: 'Spia' }, { id: 2, titolo: 'Spia Cour 2', dopo: 1 }, { id: 3, titolo: 'Spia Season 2', dopo: 2 }]
  const t = await prepara(spy, { ...ep('R-Z/Spia', 'Spia', 1, 12), ...ep('R-Z/Spia/Spia Cour 2', 'Spia Cour 2', 2, 2), ...ep('R-Z/Spia/Serie 02', 'Spia', 3, 1) })
  const s = (await t.chiama('GET', '/riordino')).serie[0]
  assert.deepEqual([s.stato, s.motivi], ['cartelle', []])
  assert.deepEqual((await t.nuovi('R-Z/Spia')).slice(11), ['Stagione 01/Spia - 1x12 - Titolo 1.12.mp4', 'Stagione 01/Spia - 1x13 - Titolo 2.1.mp4', 'Stagione 01/Spia - 1x14 - Titolo 2.2.mp4', 'Stagione 02/Spia - 2x01 - Titolo 3.1.mp4'])
  const legami = t.legami(); await t.vai('R-Z/Spia'); await t.scansiona()
  assert.deepEqual([t.legami(), t.singoli()], [legami, 0])

  const slime = await prepara([{ id: 1, titolo: 'Slime' }, { id: 2, titolo: 'Slime Season 2', dopo: 1 }], { ...ep('R-Z/Slime', 'Slime', 1, 2), 'R-Z/Slime/Slime - 2x25 - Uno.mp4': [2, 1] })
  assert.ok((await slime.nuovi('R-Z/Slime')).includes('Stagione 02/Slime - 2x25 - Uno.mp4'))

  // Una voce sola divisa per stagioni da chi l'ha archiviata.
  const inu = await prepara([{ id: 1, titolo: 'Inu', episodi: 60 }, { id: 2, titolo: 'Inu Finale', dopo: 1 }], { 'I-M/Inu/Serie 01/Inu - 1x01 - A.mp4': [1, 1], 'I-M/Inu/Serie 02/Inu - 2x028 - B.mp4': [1, 28], 'I-M/Inu/Serie 03/Inu - 3x061 - C.mp4': [2, 1] })
  assert.deepEqual(await inu.nuovi('I-M/Inu'), ['Stagione 01/Inu - 1x01 - A.mp4', 'Stagione 02/Inu - 2x28 - B.mp4', 'Stagione 03/Inu - 3x61 - C.mp4'])
  const l = inu.legami(); await inu.vai('I-M/Inu'); await inu.scansiona()
  assert.deepEqual(inu.legami(), l)
})

test('riordino: una stagione sola resta nella radice, film e OAV nella loro cartella', async () => {
  const anime: Anime[] = [{ id: 1, titolo: 'Beta' }, { id: 2, titolo: 'Beta il film', formato: 'MOVIE', episodi: 1, dopo: 1 }, { id: 3, titolo: 'Beta: ricordi', formato: 'OVA', episodi: 2 }]
  const t = await prepara(anime, { ...ep('A-D/Beta', 'Beta', 1, 2), 'A-D/Beta/Beta_Ep_03_SUB_ITA.mp4': [1, 3], 'A-D/Beta/Beta - Il film.mkv': [2, 1], 'A-D/Beta/OAV/Beta - OAV 01.mp4': [3, 1], 'A-D/Beta/OAV/02 - Fine.mp4': [3, 2], 'A-D/Beta/Musica.mp4': null })
  const p = await t.prova('A-D/Beta')
  assert.deepEqual(await t.nuovi('A-D/Beta'), ['Beta - 03 [SUB ITA].mp4', 'Film e OAV/Beta - Il film.mkv', 'Film e OAV/Beta - OAV 01.mp4', 'Film e OAV/Beta - ricordi - 02 - Fine.mp4'])
  assert.ok((await t.nuovi('A-D/Beta', { etichette: false })).includes('Beta - 03.mp4'))
  assert.equal(p.nonCollegati, 1)
  const legami = t.legami(); await t.vai('A-D/Beta'); await t.scansiona()
  assert.deepEqual(t.legami(), legami)
  assert.ok(t.elenco().includes('A-D/Beta/Musica.mp4'), 'ciò che non è collegato resta dov\'è')
  // La seconda stagione è già nella lista: si prepara subito la cartella della prima.
  const u = await prepara(due, ep('A-D/Alfa', 'Alfa', 1, 1))
  assert.deepEqual(await u.nuovi('A-D/Alfa'), ['Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4'])
})

test('riordino: cartelle con nomi propri e serie diverse insieme si decidono a mano', async () => {
  const saga = await prepara([{ id: 1, titolo: 'Nave', episodi: 100 }], { 'N-Q/Nave/01 - Mare/Nave - 01 - A.mp4': [1, 1], 'N-Q/Nave/02 - Isola/Nave - 50 - B.mp4': [1, 50] })
  const s = (await saga.chiama('GET', '/riordino')).serie[0]
  assert.equal(s.stato, 'decidere'); assert.match(s.motivi[0], /01 - Mare/)
  const ranma = await prepara([{ id: 1, titolo: 'Mezzo' }, { id: 2, titolo: 'Mezzo (2024)' }], { ...ep('I-M/Mezzo', 'Mezzo', 1, 2), 'I-M/Mezzo/Mezzo 2024 - 01 - X.mp4': [2, 1] })
  const p = await ranma.prova('I-M/Mezzo')
  assert.match(p.motivi.join(), /stessa stagione/)
  assert.deepEqual(p.voci.map((v: any) => [v.animeId, v.posto]), [[1, 1], [2, 1]])
  assert.ok((await ranma.nuovi('I-M/Mezzo', { voci: { 2: 2 } })).includes('Stagione 02/Mezzo - 2x01 - X.mp4'))
  assert.deepEqual((await ranma.prova('I-M/Mezzo', { voci: { 2: 2 } })).motivi, [])
  assert.ok((await ranma.nuovi('I-M/Mezzo', { voci: { 2: 'extra' } })).some((x: string) => x.startsWith('Film e OAV/')))
  assert.ok(!(await ranma.nuovi('I-M/Mezzo', { voci: { 1: 'fermo', 2: 2 } })).some((x: string) => x.includes('Titolo 1.')))
  assert.equal((await ranma.chiama('POST', '/riordino/anteprima', { cartella: join('..', 'x') })).codice, 404)
})

test('riordino: mai sopra un file, errori singoli, anteprima superata, spostamenti in corso', async () => {
  const t = await prepara(due, { ...ep('A-D/Alfa', 'Alfa', 1, 3), 'A-D/Alfa/Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4': null })
  const p = await t.prova('A-D/Alfa')
  assert.match(p.file.find((f: any) => f.a.includes('1x01')).blocco, /Esiste già/)
  const legami = t.legami()
  const vero = discoDiretto(t.radici)
  t.guasti.sposta = async (l, da, a) => { if (a.includes('1x02')) throw Object.assign(new Error('occupato'), { code: 'EBUSY' }); return vero.sposta(l, da, a) }
  const r = await t.vai('A-D/Alfa')
  assert.deepEqual([r.fatti, r.errori.length], [1, 1]); assert.match(r.errori[0].motivo, /in uso/)
  assert.ok(t.elenco().includes('A-D/Alfa/Alfa - 02 - Titolo 1.2.mp4'))
  assert.equal(readFileSync(join(t.radici.archivio, 'A-D/Alfa/Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4'), 'utf8'), 'contenuto di A-D/Alfa/Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4')
  await t.scansiona()
  assert.deepEqual(t.legami(), legami, 'chi si è spostato e chi no restano collegati')
  assert.equal((await t.chiama('POST', '/riordino', { cartella: join('A-D/Alfa'), firma: 'vecchia' })).codice, 409)
  t.db.prepare("INSERT INTO spostamento (anime_id, episodio, dal) VALUES (1, 4, 0)").run()
  const q = await t.vai('A-D/Alfa')
  assert.equal(q.codice, 409); assert.match(q.errore, /spostamenti/)
})

test('riordino: scambio di nomi e cartoni con più stagioni in una scheda sola', async () => {
  const t = await prepara([{ id: 1, titolo: 'Gamma' }], { 'E-H/Gamma/Gamma - 01 - X.mp4': [1, 2], 'E-H/Gamma/Gamma - 02 - X.mp4': [1, 3] })
  const legami = t.legami(); const r = await t.vai('E-H/Gamma')
  assert.deepEqual([r.fatti, t.elenco()], [2, ['E-H/Gamma/Gamma - 02 - X.mp4', 'E-H/Gamma/Gamma - 03 - X.mp4']])
  assert.deepEqual(t.legami(), legami)

  const c = await prepara([{ id: 9, titolo: 'Drago', tipo: 'cartone', episodi: 5 }], Object.fromEntries([1, 2, 3, 4, 5].map((e) => [`A-D/Drago/Drago - 0${e} - E${e}ee.mkv`, null])))
  const gruppo = (c.db.prepare('SELECT DISTINCT gruppo FROM file').get() as { gruppo: string }).gruppo
  c.db.prepare('INSERT INTO stagione_video (anime_id, numero, episodi, tmdb) VALUES (9,1,3,3),(9,2,2,2)').run()
  c.db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,0,5,9,0)').run(gruppo)
  const l = c.legami(); assert.equal(l.length, 5)
  assert.deepEqual(await c.nuovi('A-D/Drago'), ['Stagione 01/Drago - 1x01 - E1ee.mkv', 'Stagione 01/Drago - 1x02 - E2ee.mkv', 'Stagione 01/Drago - 1x03 - E3ee.mkv', 'Stagione 02/Drago - 2x01 - E4ee.mkv', 'Stagione 02/Drago - 2x02 - E5ee.mkv'])
  await c.vai('A-D/Drago'); await c.scansiona()
  assert.deepEqual(c.legami(), l)
})

test('sposta sul NAS: la seconda stagione va in "Stagione 02" e la prima si mette in ordine', async () => {
  const t = await prepara(due, ep('A-D/Alfa', 'Alfa', 1, 2), { 'Alfa2/Alfa 2 - 01 - Via.mp4': [2, 1] })
  const p = await t.chiama('GET', '/anime/2/archivia')
  assert.deepEqual([p.cartella, p.file[0].nuovo, p.riordino.file], [join('A-D/Alfa/Stagione 02'), 'Alfa - 2x01 - Via.mp4', 2])
  const legami = t.legami()
  const d = { cartella: p.cartella, serie: '', etichette: false, auto: true, sposta: true, nonVisti: true }
  await t.chiama('PUT', '/anime/2/archivia', { ...d, riordina: true }); await t.archiviazione.lavora()
  assert.deepEqual(t.elenco(), ['A-D/Alfa/Stagione 01/Alfa - 1x01 - Titolo 1.1.mp4', 'A-D/Alfa/Stagione 01/Alfa - 1x02 - Titolo 1.2.mp4', 'A-D/Alfa/Stagione 02/Alfa - 2x01 - Via.mp4'])
  assert.deepEqual(t.legami(), legami)
  assert.equal((await t.chiama('GET', '/anime/2/archivia')).riordino, null)
  // Serie nuova con la seconda stagione già in lista, e film di una serie già sul NAS.
  const u = await prepara([...due, { id: 3, titolo: 'Alfa film', formato: 'MOVIE', episodi: 1, dopo: 2 }], { 'A-D/Zeta/Zeta - 01.mp4': null }, { 'Alfa/Alfa - 01 - Via.mp4': [1, 1] })
  const q = await u.chiama('GET', '/anime/1/archivia')
  assert.deepEqual([q.cartella, q.file[0].nuovo], [join('A-D/Alfa/Stagione 01'), 'Alfa - 1x01 - Via.mp4'])
  const f = await prepara([...due, { id: 3, titolo: 'Alfa film', formato: 'MOVIE', episodi: 1, dopo: 2 }], ep('A-D/Alfa', 'Alfa', 1, 1))
  assert.equal((await f.chiama('GET', '/anime/3/archivia')).cartella, join('A-D/Alfa/Film e OAV'))
})

test('riordino: spostamenti già fatti si possono ancora annullare, la cartella scelta segue i file', async () => {
  const t = await prepara(due, { ...ep('A-D/Alfa', 'Alfa', 1, 2), ...ep('A-D/Alfa/Serie 02', 'Alfa', 2, 1) })
  t.db.prepare("INSERT INTO destinazione VALUES (2, ?, '', 0, 1)").run(join('A-D/Alfa/Serie 02'))
  const da = join('A-D/Alfa/Serie 02/Alfa - 01 - Titolo 2.1.mp4')
  t.db.prepare("INSERT INTO spostamento (anime_id, episodio, dal, fase, file, fatto_il) VALUES (2, 1, 0, 'fatto', ?, ?)").run(JSON.stringify([{ da: 'x.mp4', a: da, impronta: 'f', byte: 1, modificato: 1 }]), Date.now())
  const dove = () => [(t.db.prepare('SELECT cartella FROM destinazione').get() as any).cartella, JSON.parse((t.db.prepare('SELECT file FROM spostamento').get() as any).file)[0].a]
  const prima = dove()
  const r = await t.vai('A-D/Alfa')
  assert.deepEqual(dove(), [join('A-D/Alfa/Stagione 02'), join('A-D/Alfa/Stagione 02/Alfa - 2x01 - Titolo 2.1.mp4')])
  assert.equal((await t.archiviazione.tutti())[0].annullabile, true)
  await t.chiama('POST', `/riordino/${r.lotto}/annulla`)
  assert.deepEqual(dove(), prima)
})

test('riordino: casi presi da un archivio vero', async () => {
  // Titoli in disaccordo: "2" per uno, "Part 2" per un altro. La numerazione prosegue.
  const g = await prepara([{ id: 1, titolo: 'Porta' }, { id: 2, titolo: 'Porta 2', dopo: 1 }], { ...ep('N-Q/Porta', 'Porta', 1, 12), ...ep('N-Q/Porta', 'Porta', 2, 2, 13, 12) })
  g.db.prepare("UPDATE anime SET titolo_romaji = 'Porta Part 2' WHERE id = 2").run()
  assert.equal((await g.prova('N-Q/Porta')).stato, 'ordine')
  // "1/2" non è una seconda stagione.
  const r = await prepara([{ id: 1, titolo: 'Mezzo 1/2' }], ep('I-M/Mezzo ½', 'Mezzo ½', 1, 2))
  assert.equal((await r.prova('I-M/Mezzo ½')).stato, 'ordine')
  // Speciali usciti sul web, e OAV senza il nome della serie.
  const s = await prepara([{ id: 1, titolo: 'Lord', formato: 'ONA' }, { id: 2, titolo: 'Lord Specials', formato: 'ONA', episodi: 3, dopo: 1 }], { ...ep('I-M/Lord', 'Lord', 1, 1), 'I-M/Lord/Oav - 03.mp4': [2, 3] })
  assert.deepEqual(await s.nuovi('I-M/Lord'), ['Film e OAV/Lord Specials - 03.mp4'])
  // Un titolo già scritto resta com'è, segni compresi.
  const nomi = ['Zeta - 01 - Direzione -Creed-.mp4', 'Zeta - 02 - Re_Born.mp4', 'Zeta - 03 - Il seguito....mp4', 'Zeta - 04 - 3-400.mp4', 'Zeta - 05 - Spazi\u00a0 strani.mp4']
  const z = await prepara([{ id: 1, titolo: 'Zeta' }], Object.fromEntries(nomi.map((x, i) => [`R-Z/Zeta/${x}`, [1, i + 1] as [number, number]])))
  assert.equal((await z.prova('R-Z/Zeta')).stato, 'ordine')
  // Oltre il limite di Windows il titolo si accorcia, e l'anteprima lo dice.
  const lungo = 'Storia'
  const w = await prepara([{ id: 1, titolo: lungo }, { id: 2, titolo: `${lungo} 2`, dopo: 1 }], { [`R-Z/${lungo}/${lungo} - 01 - Breve.mp4`]: [1, 1], [`R-Z/${lungo}/${lungo} - 02 - ${'parola '.repeat(24)}fine.mp4`]: [1, 2] })
  assert.deepEqual((await w.prova(`R-Z/${lungo}`)).file.map((m: any) => m.accorciato), [false, true])
  // Numeri scritti in modo strano: il titolo non si perde mai.
  const t = await prepara([{ id: 1, titolo: 'Zeta', episodi: 20 }], { 'R-Z/Zeta/Zeta - 02- Vi prego.mp4': [1, 2], 'R-Z/Zeta/Zeta - 13-14-15 - La guerra.mp4': [1, 13], 'R-Z/Zeta/Zeta - 07 Neve blu.mp4': [1, 7] })
  assert.deepEqual(await t.nuovi('R-Z/Zeta'), ['Zeta - 02 - Vi prego.mp4', 'Zeta - 07 - Neve blu.mp4'])
})

import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { avanza, creaVisione, eliminaVisione, modificaVisione } from '../server/lista.ts'
import { creaSincro, leggiMie, MOLTI } from '../server/sincro.ts'
import { anilistFinto } from './anilistFinto.ts'

const GETTONE = `a.${Buffer.from('{"exp":4000000000}').toString('base64url')}.c`

function prepara(t: TestContext, perPagina?: number) {
  const c = mkdtempSync(join(tmpdir(), 'alm-al-'))
  t.after(() => rmSync(c, { recursive: true, force: true }))
  t.mock.method(console, 'error', () => {})
  const db = apriDb(':memory:')
  const anime = (id: number, episodi: number | null = 12) =>
    (db.prepare('INSERT INTO anime (anilist_id, titolo, episodi, aggiornato_il) VALUES (?,?,?,0) ON CONFLICT DO UPDATE SET titolo=titolo RETURNING id').get(id, `Anime ${id}`, episodi) as { id: number }).id
  const finto = anilistFinto(GETTONE, {}, perPagina)
  const crea = () => creaSincro(db, { percorso: join(c, 'anilist.json'), chiama: finto.chiama, attendi: async () => {}, aggiungi: async (ids) => new Map(ids.filter((i) => i < 900).map((i) => [i, anime(i)])) })
  const s = crea()
  const io = (id: number) => { const m = leggiMie(db).get(id); return m && Object.values(m.dati).join(' ') }
  const loro = (id: number) => { const v = finto.voci.get(id); return v && [v.status, v.progress, v.repeat, v.score / 10 || ''].join(' ').trim() }
  const visione = (id: number) => leggiMie(db).get(id)!.principale
  /** Il ritardo delle risposte di AniList non riguarda queste prove: si invecchiano le ultime scritture. */
  const passa = () => db.exec('UPDATE sincro SET il = 0')
  return { db, anime, finto, s, crea, io, loro, visione, passa, file: join(c, 'anilist.json') }
}
const avvia = async (p: ReturnType<typeof prepara>, o: Partial<{ nuovi: number[]; voti: boolean; privato: boolean }> = {}) => {
  await p.s.collega(GETTONE)
  await p.s.avvia({ nuovi: [], voti: true, privato: true, ...o })
  await p.s.sincronizza()
  p.finto.scritture.length = 0
}

test('AniList: il primo invio parte dalla lista dell\'app e non perde nulla', async (t) => {
  const p = prepara(t, 2)
  const a = creaVisione(p.db, p.anime(1), { stato: 'in_corso' })
  modificaVisione(p.db, a, { episodio: 5, voto: 8 })
  creaVisione(p.db, p.anime(2), { stato: 'completato' })
  creaVisione(p.db, p.anime(3), { stato: 'da_guardare' })
  p.finto.metti(1, { status: 'CURRENT', progress: 9, score: 40 })
  p.finto.metti(2, { status: 'COMPLETED', progress: 12, score: 70 })
  p.finto.metti(50, { status: 'CURRENT', progress: 3 })
  p.finto.metti(51, { status: 'COMPLETED', progress: 12, repeat: 1 })
  await p.s.collega(`  ${GETTONE}\n`)
  const x = await p.s.anteprima()
  assert.deepEqual([x.nuove, x.diverse.map((d) => d.anilistId), x.soloAnilist.map((d) => d.anilistId)], [{ PLANNING: 1 }, [1, 2], [50, 51]])
  assert.equal(p.finto.scritture.length, 0, "l'anteprima non scrive")
  await p.s.controlla()
  assert.equal(p.finto.scritture.length, 0, 'prima della conferma non parte nulla')
  await p.s.avvia({ nuovi: [51], voti: true, privato: true })
  await p.s.sincronizza()
  assert.deepEqual([p.loro(1), p.loro(3), p.finto.voci.get(3)!.private, p.finto.voci.get(1)!.private], ['CURRENT 5 0 8', 'PLANNING 0 0', true, false])
  assert.equal(p.io(2), 'COMPLETED 12 0 7', 'il voto che mancava arriva da AniList')
  assert.equal(p.io(51), 'COMPLETED 12 1 ')
  assert.equal(p.io(50), undefined, 'non scelto: resta solo su AniList')
  p.finto.scritture.length = 0
  await p.s.sincronizza()
  assert.equal(p.finto.scritture.length, 0, 'a liste uguali non si scrive')
  p.finto.metti(50, { progress: 4 })
  await p.s.sincronizza()
  assert.equal(p.io(50), 'CURRENT 4 0 ', 'se poi cambia, entra')
})

test('AniList: i cambiamenti passano nei due versi e in conflitto vince l\'app', async (t) => {
  const p = prepara(t)
  for (const i of [1, 2, 3, 4]) creaVisione(p.db, p.anime(i), { stato: 'in_corso' })
  await avvia(p)
  avanza(p.db, p.visione(1), 1)
  p.finto.metti(2, { progress: 3, score: 85 })
  avanza(p.db, p.visione(3), 1)
  p.finto.metti(3, { progress: 6, score: 60 })
  p.finto.metti(4, { status: 'COMPLETED', progress: 12 })
  await p.s.controlla()
  assert.deepEqual([1, 2, 3, 4].map(p.io), ['CURRENT 1 0 ', 'CURRENT 3 0 9', 'CURRENT 1 0 6', 'COMPLETED 12 0 '])
  assert.deepEqual([1, 2, 3].map(p.loro), ['CURRENT 1 0', 'CURRENT 3 0 8.5', 'CURRENT 1 0 6'])
  assert.equal(p.finto.scritture.length, 2)
  assert.deepEqual(p.s.stato().registro.map((r) => (r as unknown as { tipo: string }).tipo).sort(), ['arrivato', 'arrivato', 'arrivato', 'conflitto'])
  assert.equal((p.db.prepare('SELECT count(*) n FROM visto').get() as { n: number }).n, 4, 'gli episodi arrivati contano nelle statistiche')
  p.finto.scritture.length = 0
  await p.s.sincronizza()
  assert.equal(p.finto.scritture.length, 0, 'il voto arrotondato non rimbalza')
})

test('AniList: rewatch in corso, finito e lasciato', async (t) => {
  const p = prepara(t)
  const a = p.anime(1)
  creaVisione(p.db, a, { stato: 'completato' })
  creaVisione(p.db, p.anime(2), { stato: 'completato' })
  await avvia(p)
  const r = creaVisione(p.db, a, { stato: 'in_corso', rewatch: true })
  avanza(p.db, r, 1)
  p.finto.metti(2, { status: 'REPEATING', progress: 4 })
  await p.s.sincronizza()
  assert.deepEqual([p.loro(1), p.io(2)], ['REPEATING 1 0', 'REPEATING 4 0 '])
  modificaVisione(p.db, r, { stato: 'completato' })
  p.finto.metti(2, { status: 'COMPLETED', progress: 12, repeat: 1 })
  await p.s.sincronizza()
  assert.deepEqual([p.loro(1), p.io(2)], ['COMPLETED 12 1', 'COMPLETED 12 1 '])
  p.finto.metti(2, { status: 'REPEATING', progress: 2 })
  await p.s.sincronizza()
  p.finto.metti(2, { status: 'COMPLETED', progress: 12 })
  await p.s.sincronizza()
  assert.equal(p.io(2), 'COMPLETED 12 1 ')
  p.finto.metti(2, { repeat: 4 })
  await p.s.sincronizza()
  assert.equal(p.io(2), 'COMPLETED 12 4 ')
})

test('AniList: nessuna eliminazione passa da sola', async (t) => {
  const p = prepara(t)
  for (const i of [1, 2, 3]) creaVisione(p.db, p.anime(i), { stato: 'da_guardare' })
  await avvia(p)
  p.finto.voci.delete(2)
  await p.s.sincronizza()
  assert.equal(p.s.stato().sospesi.length, 0, 'appena scritta: AniList può essere in ritardo')
  p.passa()
  for (const i of [1, 3]) eliminaVisione(p.db, p.visione(i))
  await p.s.controlla()
  assert.deepEqual(p.s.stato().sospesi.map((x) => [x.anilistId, x.manca]).sort(), [[1, 'app'], [2, 'anilist'], [3, 'app']])
  assert.deepEqual([p.finto.scritture.length, p.io(2) !== undefined], [0, true])
  assert.match(p.s.avviso()!, /3 anime/)
  await p.s.risolvi(1, 'elimina')
  await p.s.risolvi(3, 'rimetti')
  await assert.rejects(p.s.risolvi(2, 'elimina'), /scheda/)
  await p.s.risolvi(2, 'rimetti')
  await assert.rejects(p.s.risolvi(1, 'elimina'), /già a posto/)
  assert.deepEqual([p.finto.voci.has(1), p.loro(2), p.io(3), p.s.avviso()], [false, 'PLANNING 0 0', 'PLANNING 0 0 ', null])
  p.passa()
  p.finto.scritture.length = 0
  await p.s.sincronizza()
  assert.deepEqual([p.finto.scritture.length, p.s.stato().sospesi], [0, []])
})

test('AniList: una risposta vecchia non riporta indietro l\'app', async (t) => {
  const p = prepara(t)
  creaVisione(p.db, p.anime(1), { stato: 'in_corso' })
  await avvia(p)
  p.finto.vecchia = [...p.finto.voci.values()].map((v) => ({ ...v }))
  avanza(p.db, p.visione(1), 1)
  await p.s.sincronizza()
  await p.s.sincronizza()
  assert.deepEqual([p.io(1), p.loro(1)], ['CURRENT 1 0 ', 'CURRENT 1 0'])
})

test('AniList: molti cambiamenti insieme aspettano una conferma', async (t) => {
  const p = prepara(t)
  for (let i = 1; i <= MOLTI + 1; i++) creaVisione(p.db, p.anime(i), { stato: 'in_corso' })
  await avvia(p)
  for (let i = 1; i <= MOLTI + 1; i++) p.finto.metti(i, { status: 'PLANNING' })
  await p.s.sincronizza()
  assert.deepEqual([p.s.stato().fermi, p.io(1)], [MOLTI + 1, 'CURRENT 0 0 '])
  await p.s.sincronizza(true)
  assert.deepEqual([p.s.stato().fermi, p.io(1)], [0, 'PLANNING 0 0 '])
})

test('AniList: un invio interrotto riprende, una voce rifiutata non ferma le altre', async (t) => {
  const p = prepara(t)
  for (const i of [1, 2, 3, 4]) creaVisione(p.db, p.anime(i), { stato: 'da_guardare' })
  p.finto.rifiuta.add(1)
  await p.s.collega(GETTONE)
  p.finto.guasto = { status: 500, message: 'Internal Server Error', dopo: 4 }
  await p.s.avvia({ nuovi: [], voti: true, privato: false })
  await p.s.sincronizza()
  assert.deepEqual([p.finto.voci.size, /500/.test(p.s.stato().errore!), p.s.stato().rifiutate.length], [1, true, 1])
  p.finto.guasto = null
  await p.s.controlla()
  assert.equal(p.finto.voci.size, 1, 'dopo un errore si aspetta')
  await p.crea().controlla()
  assert.deepEqual([[...p.finto.voci.keys()], p.finto.voci.get(3)!.private], [[2, 3, 4], false])
})

test('AniList: voti e visibilità si cambiano dopo', async (t) => {
  const p = prepara(t)
  modificaVisione(p.db, creaVisione(p.db, p.anime(1), { stato: 'in_corso' }), { voto: 7 })
  await avvia(p, { voti: false })
  assert.deepEqual([p.loro(1), p.finto.voci.get(1)!.private], ['CURRENT 0 0', true])
  await p.s.imposta({ voti: true })
  await p.s.sincronizza()
  assert.equal(p.loro(1), 'CURRENT 0 0 7')
  await p.s.imposta({ privato: false, voti: false })
  await p.s.sincronizza()
  modificaVisione(p.db, p.visione(1), { voto: 3 })
  await p.s.sincronizza()
  assert.deepEqual([p.loro(1), p.finto.voci.get(1)!.private], ['CURRENT 0 0 7', false])
})

test('AniList: codice sbagliato, scaduto, scollegato e profilo diverso', async (t) => {
  const p = prepara(t)
  creaVisione(p.db, p.anime(1), { stato: 'da_guardare' })
  await assert.rejects(p.s.collega('ciao'), /non sembra/)
  await assert.rejects(p.s.collega('a.b.d'), /non riconosce/)
  await assert.rejects(p.s.anteprima(), /collega/)
  await avvia(p)
  assert.ok(!JSON.stringify(p.s.stato()).includes(GETTONE) && !JSON.stringify(p.db.prepare('SELECT * FROM impostazione').all()).includes(GETTONE))
  assert.equal(JSON.parse(readFileSync(p.file, 'utf8')).gettone, GETTONE)
  p.finto.guasto = { status: 400, message: 'Invalid token', dopo: 0 }
  await p.s.sincronizza()
  assert.match(p.s.avviso()!, /scaduto/)
  p.finto.guasto = null
  await p.s.collega(GETTONE)
  assert.deepEqual([p.s.avviso(), p.s.stato().avviata], [null, true])
  p.s.scollega()
  assert.deepEqual([existsSync(p.file), p.s.stato().utente], [false, null])
  p.finto.utente = 8
  await p.s.collega(GETTONE)
  assert.deepEqual([p.s.stato().avviata, p.db.prepare('SELECT count(*) n FROM sincro').get()!.n], [false, 0])
})

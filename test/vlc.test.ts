import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { apriDb } from '../server/db.ts'
import { creaVisione } from '../server/lista.ts'
import { conRipresa, creaRiproduzione } from '../server/riproduzione.ts'
import { preparaVlc, seguiVlc, type Segnale } from '../server/vlc.ts'

const video = (time: number, filename = 'Alfa - 01.mp4') => ({ state: 'playing', time, length: 1000, information: { category: { meta: { filename } } } })
const fermo = { state: 'stopped', time: 0, length: 0 }

/** VLC finto: dà uno stato per ogni richiesta, poi si chiude. */
async function segui(stati: object[], segnala: (s: Segnale) => Promise<unknown>) {
  const s = createServer((q, r) => {
    if (q.headers.authorization !== `Basic ${Buffer.from(':segreta').toString('base64')}`) { r.writeHead(401).end(); return }
    r.setHeader('connection', 'close')
    if (!stati.length) { r.writeHead(500).end(); return }
    r.end(JSON.stringify(stati.shift()))
  })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  await seguiVlc({ porta: (s.address() as AddressInfo).port, parola: 'segreta', nome: 'alfa - 01.mp4', segui: { visione: 7, episodio: 1, inizio: 0 }, segnala, passo: 5, ogni: 0 })
  s.close()
}

test('vlc: posizione, altri video, salti e chiusura', async () => {
  let arrivati: number[] = []
  const segnala = async (s: Segnale) => { arrivati.push(s.secondi) }
  // Un altro video nella stessa finestra non conta; un salto in fondo di una sola lettura nemmeno.
  await segui([{ state: 'opening' }, video(100), video(100), video(950, 'Beta.mp4'), video(950), video(300)], segnala)
  assert.deepEqual(arrivati, [100, 300])
  // Visto: si smette subito, così Annulla resta valido.
  arrivati = []
  await segui([video(880), video(905), video(910), video(915), video(920)], segnala)
  assert.deepEqual(arrivati, [880, 910])
  // Fine del video subito dopo la soglia.
  arrivati = []
  await segui([video(905), fermo, video(10)], segnala)
  assert.deepEqual(arrivati, [905])
  // NAS non raggiungibile per un momento: si riprova.
  arrivati = []
  let guasti = 2
  await segui([video(905), video(910), video(915), video(920), video(925)], async (s) => { if (guasti-- > 0) throw new Error('rete'); arrivati.push(s.secondi) })
  assert.deepEqual(arrivati, [920])
})

test('vlc: controllo solo locale, con password diversa ogni volta', async () => {
  const [a, b] = [await preparaVlc('D:\\Video\\a.mp4', 0), await preparaVlc('D:\\Video\\a.mp4', 61.7)]
  assert.ok(a.argomenti.includes('--http-host=127.0.0.1'))
  assert.notEqual(a.parola, b.parola)
  assert.equal(a.argomenti.at(-1), 'D:\\Video\\a.mp4')
  assert.deepEqual(b.argomenti.slice(-2), ['D:\\Video\\a.mp4', ':start-time=61'])
})

test('riproduzione: conta solo il prossimo episodio', () => {
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1, 1, 'Alfa', 2, 0)").run()
  const visione = creaVisione(db, 1, { stato: 'da_guardare' })
  const r = creaRiproduzione(db)
  const ora = () => conRipresa(db, db.prepare('SELECT id, stato, episodio FROM visione').all() as { id: number; stato: string; episodio: number }[])[0]
  r.registra({ visione, episodio: 2, secondi: 990, durata: 1000 })
  assert.deepEqual([ora().episodio, r.ultimo()], [0, null], 'saltare avanti non segna gli episodi in mezzo')
  r.registra({ visione, episodio: 1, secondi: 9, durata: 1000 })
  assert.equal(ora().ripresa, null)
  r.registra({ visione, episodio: 1, secondi: 400, durata: 1000 })
  assert.deepEqual([ora().ripresa, r.inizio(visione, 1), r.inizio(visione, 2)], [{ secondi: 400, durata: 1000 }, 395, 0])
  r.registra({ visione, episodio: 1, secondi: 900, durata: 1000 })
  assert.deepEqual([ora().episodio, ora().stato, ora().ripresa], [1, 'in_corso', null])
  r.registra({ visione, episodio: 1, secondi: 950, durata: 1000 })
  assert.equal(ora().episodio, 1, 'riguardarlo non avanza')
  r.registra({ visione, episodio: 2, secondi: 950, durata: 1000 })
  assert.deepEqual([ora().episodio, ora().stato, r.ultimo()!.prima.episodio], [2, 'completato', 1])
  r.registra({ visione: 99, episodio: 1, secondi: 950, durata: 1000 })
})

test('riproduzione: bastano pochi secondi, e un inizio da capo non cancella il punto salvato', () => {
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1, 1, 'Alfa', 2, 0)").run()
  const visione = creaVisione(db, 1, { stato: 'in_corso' })
  const r = creaRiproduzione(db)
  r.registra({ visione, episodio: 1, secondi: 15, durata: 1440 })
  assert.equal(r.inizio(visione, 1), 10)
  r.registra({ visione, episodio: 1, secondi: 2, durata: 1440 })
  assert.equal(r.inizio(visione, 1), 10)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { apriDb, type DB } from '../server/db.ts'
import { avanza, creaVisione, modificaVisione, ripristina } from '../server/lista.ts'
import { impostaAnno, leggiStatistiche } from '../server/statistiche.ts'

const QUI = new Date().getFullYear()
function prepara() {
  const db = apriDb(':memory:')
  const anime = db.prepare('INSERT INTO anime (id, anilist_id, titolo, episodi, anno, durata, generi, aggiornato_il) VALUES (?,?,?,?,?,?,?,0)')
  anime.run(1, 1, 'Alfa', 3, 2010, 24, '["Action","Drama"]')
  anime.run(2, 2, 'Beta', 50, 1999, null, '["Action"]')
  anime.run(3, 3, 'Gamma', 13, 2015, 20, '["Comedy"]')
  return { db, v: [1, 2, 3].map((a) => creaVisione(db, a, { stato: 'da_guardare' })) }
}
const periodo = (db: DB, anno: number | null) => leggiStatistiche(db).periodi.find((p) => p.anno === anno)
const diario = (db: DB) => db.prepare('SELECT visione_id AS v, da, a FROM visto ORDER BY id').all().map((x) => Object.values(x).join('-'))

test('diario: un episodio alla volta, e tornando indietro la data sparisce', () => {
  const { db, v } = prepara()
  avanza(db, v[0], 1)
  avanza(db, v[0], 1)
  const prima = db.prepare('SELECT stato, episodio, iniziata_il, finita_il, vista_il FROM visione WHERE id = ?').get(v[0]) as never
  avanza(db, v[0], 1)
  assert.deepEqual([periodo(db, QUI)?.finiti, periodo(db, QUI)?.episodi, periodo(db, QUI)?.minuti], [1, 3, 72])
  ripristina(db, v[0], prima)
  assert.deepEqual([diario(db), periodo(db, QUI)?.finiti, periodo(db, QUI)?.episodi], [[`${v[0]}-1-1`, `${v[0]}-2-2`], 0, 2])
  modificaVisione(db, v[2], { episodio: 5 })
  modificaVisione(db, v[2], { episodio: 3 })
  assert.equal(diario(db).at(-1), `${v[2]}-1-3`)
  assert.equal(periodo(db, QUI)!.mesi![new Date().getMonth()], 5)
})

test('statistiche: una serie registrata in blocco resta senza anno finché non lo si indica', () => {
  const { db, v } = prepara()
  modificaVisione(db, v[1], { stato: 'completato', voto: 9 })
  assert.deepEqual([diario(db), leggiStatistiche(db).periodi.length], [[], 1])
  assert.deepEqual(leggiStatistiche(db).senzaAnno.map((x) => x.titolo), ['Beta'])
  const t = periodo(db, null)!
  assert.deepEqual([t.finiti, t.episodi, t.minuti, t.senzaDurata, t.votoMedio, t.voti[8]], [1, 50, 0, 50, 9, 1])
  assert.throws(() => impostaAnno(db, [v[1]], 1990), /uscito nel 1999/)
  assert.throws(() => impostaAnno(db, [v[1]], QUI + 1), /non è ancora/)
  assert.throws(() => impostaAnno(db, [v[1], v[0]], 2012), /Alfa.*completati/)
  assert.equal(leggiStatistiche(db).senzaAnno.length, 1, 'con un errore non cambia nulla')
  impostaAnno(db, [v[1]], 2012)
  const p = periodo(db, 2012)!
  assert.deepEqual([p.finiti, p.episodi, p.mesi, p.generi, p.migliori.anime[0].titolo], [1, 50, null, [{ nome: 'Action', quanti: 1 }], 'Beta'])
  assert.equal(periodo(db, QUI), undefined)
  impostaAnno(db, [v[1]], null)
  assert.equal(leggiStatistiche(db).senzaAnno.length, 1)
})

test('statistiche: gli episodi senza data contano nell\'anno in cui la serie è finita, una volta sola', () => {
  const { db, v } = prepara()
  db.prepare("UPDATE visione SET stato='in_corso', episodio=11 WHERE id=?").run(v[2])
  avanza(db, v[2], 1)
  avanza(db, v[2], 1)
  assert.deepEqual([periodo(db, QUI)?.episodi, periodo(db, null)?.episodi], [13, 13])
})

test('statistiche: un database di prima tiene le date vere e scarta quelle di registrazione', (t) => {
  const c = mkdtempSync(join(tmpdir(), 'alm-s-'))
  t.after(() => rmSync(c, { recursive: true, force: true }))
  const file = join(c, 'x.db')
  apriDb(file).close()
  const grezzo = new DatabaseSync(file)
  grezzo.exec(`DROP TABLE visto; ALTER TABLE visione DROP COLUMN visto_anno; ALTER TABLE anime DROP COLUMN durata;
    INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1,1,'Vecchio',175,5),(2,2,'Vero',12,5);
    INSERT INTO visione (id, anime_id, stato, episodio, iniziata_il, finita_il, vista_il, creata_il) VALUES (1,1,'completato',175,1000,1000,1000,1),(2,2,'in_corso',7,500,NULL,2000,1);`)
  grezzo.close()
  const db = apriDb(file)
  assert.deepEqual([diario(db), (db.prepare('SELECT max(aggiornato_il) m FROM anime').get() as { m: number }).m], [['2-7-7'], 0])
  assert.deepEqual(leggiStatistiche(db).senzaAnno.map((x) => x.titolo), ['Vecchio'])
  db.close()
})

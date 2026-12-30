import type { TestContext } from 'node:test'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriAccesso } from '../server/accesso.ts'
import { creaApp } from '../server/app.ts'
import { apriDb, type DB } from '../server/db.ts'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

/** Un NAS inventato, con un amministratore e quattro ospiti già entrati. */
export function casa(t: TestContext, ospiti = true, altro?: (cartella: string, db: DB) => Partial<Parameters<typeof creaApp>[1]>) {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-c-'))
  const db = apriDb(':memory:')
  db.exec(`INSERT INTO amico (id, nome) VALUES (1, 'Giulia'), (2, 'Marco'), (3, 'Sara'), (4, 'Paolo');
    INSERT INTO ospite_chiave VALUES (1, 'k1'), (2, 'k2'), (3, 'k3'), (4, 'k4')`)
  const g = () => randomBytes(32).toString('base64url')
  const gettoni = [g(), g(), g(), g(), g()]
  const percorso = join(cartella, 'accesso.json')
  const persona = { sale: 'x', impronta: 'x' }
  writeFileSync(percorso, JSON.stringify({ sale: 'x', impronta: 'x', sessioni: [{ impronta: sha(gettoni[0]), usata: Date.now() }],
    ospiti: { sessioni: [1, 2, 3, 4].map((n) => ({ impronta: sha(gettoni[n]), usata: Date.now(), chi: `k${n}` })), persone: { k1: persona, k2: persona, k3: persona, k4: persona } } }))
  const app = creaApp(db, { dist: join(cartella, 'niente'), hostAmmessi: ['nas'], radici: { locale: cartella, archivio: cartella }, accesso: apriAccesso(percorso), ospiti, cerca: async () => [], ...altro?.(cartella, db) })
  t.after(async () => { await app.close(); rmSync(cartella, { recursive: true, force: true }) })
  const come = (n: number) => {
    const cookie = `alm=${gettoni[n]}`
    return Object.assign(async (method: Metodo, url: string, corpo?: object) => {
      const r = await app.inject({ method, url: `/api${url}`, headers: { host: 'nas', cookie }, payload: corpo })
      return { codice: r.statusCode, testo: r.body, dati: r.headers['content-type']?.toString().includes('json') ? r.json() : null }
    }, { cookie })
  }

  /** `file`: "a" = NAS, "l" = PC; estensione; episodio o "1-2". */
  function titolo(id: number, nome: string, o: { tipo?: string; formato?: string; episodi?: number | null; file?: string[]; visione?: boolean } = {}) {
    db.prepare(`INSERT INTO anime (id, anilist_id, titolo, tipo, formato, stato_uscita, episodi, anno, generi, aggiornato_il) VALUES (?,?,?,?,?,'FINISHED',?,2020,'["Azione"]',0)`)
      .run(id, id, nome, o.tipo ?? 'anime', o.formato ?? 'TV', o.episodi === undefined ? 3 : o.episodi)
    if (o.visione !== false) db.prepare("INSERT INTO visione (anime_id, stato, episodio, voto, note, creata_il) VALUES (?, 'in_corso', 1, 7, 'nota segreta', 0)").run(id)
    for (const f of o.file ?? []) {
      const [luogo, est, ep] = f.split(' ')
      const [da, fino] = ep.split('-').map(Number)
      const p = `${nome} riservato ${ep}.${est}`
      writeFileSync(join(cartella, p), '0123456789')
      const l = luogo === 'a' ? 'archivio' : 'locale'
      db.prepare("INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, fino, visto_il) VALUES (?,?,?,?,'',1,0,?,?,0)").run(l, p, `g${id}`, nome, da, fino ?? null)
      if (est !== 'iso') db.prepare('INSERT INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,?)').run(l, p, id, da)
      else db.prepare('INSERT OR IGNORE INTO abbinamento (gruppo, da, a, anime_id) VALUES (?,1,99,?)').run(`g${id}`, id)
    }
  }
  return { db, app, cartella, titolo, admin: come(0), giulia: come(1), marco: come(2), sara: come(3), paolo: come(4) }
}

/*
 * Copia dal NAS i dati dell'app in backup/<data e ora>, anche con l'app accesa. Uso, dalla cartella del progetto:
 *   npm run backup
 * "npm run nas" la fa da sé prima di ogni aggiornamento e si ferma se non riesce.
 * Password e gettoni li legge solo il contenitore: se da qui non si possono copiare vengono elencati, non aggirati.
 * Può contenere dati riservati: la cartella backup/ è esclusa da git. Le copie vecchie non si cancellano mai da sole.
 */
import '../server/ambiente.ts'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const due = (n) => String(n).padStart(2, '0')
const quando = (d) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}_${due(d.getHours())}-${due(d.getMinutes())}-${due(d.getSeconds())}`
const impronta = (f) => (existsSync(f) ? createHash('sha256').update(readFileSync(f)).digest('hex') : '')
const DB = ['anime.db', 'anime.db-wal']

/** Il database via rete non si apre: si copiano i file, e valgono solo se nel frattempo nessuno li ha cambiati. */
async function copiaFerma(da, a) {
  for (let i = 0; i < 10; i++) {
    for (const f of DB) { rmSync(join(a, f), { force: true }); if (existsSync(join(da, f))) copyFileSync(join(da, f), join(a, f)) }
    if (DB.every((f) => impronta(join(da, f)) === impronta(join(a, f)))) return
    await new Promise((ok) => setTimeout(ok, 1000))
  }
  throw new Error('Il database cambia di continuo: aspetta che l\'app finisca di lavorare e riprova')
}

export async function salvaDati(nas, storico, ora = new Date()) {
  const cartella = join(storico, quando(ora)), lavoro = `${cartella}.incompleto`
  const da = join(nas, 'dati'), dati = join(lavoro, 'dati')
  const riservati = []
  mkdirSync(dati, { recursive: true })
  try {
    // La cartella backup del NAS contiene già le sue copie giornaliere: non serve ripeterle ogni volta.
    for (const e of readdirSync(da, { withFileTypes: true })) if (e.isFile() && !e.name.startsWith('anime.db')) {
      try { copyFileSync(join(da, e.name), join(dati, e.name)) } catch (x) {
        if (x.code !== 'EPERM' && x.code !== 'EACCES') throw x
        riservati.push(e.name)
      }
    }
    await copiaFerma(da, dati)
    const db = new DatabaseSync(join(dati, 'anime.db'))
    let righe
    try {
      const esito = db.prepare('PRAGMA integrity_check').get().integrity_check
      if (esito !== 'ok') throw new Error(`Copia del database non valida: ${esito}`)
      // Le modifiche in sospeso entrano nel file principale: resta un solo file da ripristinare.
      db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE')
      const conta = (t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n
      righe = { visioni: conta('visione'), schede: conta('anime'), file: conta('file'), amici: conta('amico') }
    } finally { db.close() }
    // Il programma che girava con questi dati, per poter tornare indietro del tutto.
    if (existsSync(join(nas, 'app'))) cpSync(join(nas, 'app'), join(lavoro, 'programma'), { recursive: true, filter: (f) => basename(f) !== 'node_modules' })
    renameSync(lavoro, cartella)
    return { cartella, righe, riservati, byte: statSync(join(cartella, 'dati', 'anime.db')).size }
  } catch (e) {
    rmSync(lavoro, { recursive: true, force: true })
    throw e
  }
}

export async function backupDalNas() {
  if (!process.env.ALM_CONDIVISA) throw new Error('Scrivi in .env la cartella condivisa del NAS: ALM_CONDIVISA')
  const { cartella, righe, riservati, byte } = await salvaDati(join(process.env.ALM_CONDIVISA, 'anime-list-manager'), join(import.meta.dirname, '..', 'backup'))
  console.log(`Backup verificato: ${cartella}\n${righe.visioni} visioni, ${righe.schede} schede, ${righe.file} file, ${righe.amici} amici (${(byte / 1e6).toFixed(1)} MB)`)
  if (riservati.length) console.log(`Non copiati perché riservati al contenitore: ${riservati.join(', ')}`)
}

if (import.meta.main) await backupDalNas()

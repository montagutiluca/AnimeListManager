/*
 * Copia l'app sul NAS. Uso, dalla cartella del progetto:
 *   npm run nas            aggiorna solo il programma
 *   npm run nas -- --dati  copia anche la lista del PC, sostituendo quella sul NAS (contenitore fermo)
 * Dopo il passaggio fa fede la lista sul NAS: --dati serve solo per ripristinarla da questo PC.
 * Cartella condivisa e dominio si scrivono in .env (vedi .env.example).
 */
import '../server/ambiente.ts'
import { backup, DatabaseSync } from 'node:sqlite'
import { execSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const radice = join(import.meta.dirname, '..')
const condivisa = process.env.ALM_CONDIVISA
if (!condivisa) throw new Error('Scrivi in .env la cartella condivisa del NAS: ALM_CONDIVISA')
const meta = join(condivisa, 'anime-list-manager')
if (!existsSync(condivisa)) throw new Error(`${condivisa} non è raggiungibile`)

const esegui = (c, cwd) => execSync(c, { cwd, stdio: 'inherit' })
esegui('npm run build', radice)
const tmp = mkdtempSync(join(tmpdir(), 'alm-'))
try {
  const app = join(tmp, 'app')
  mkdirSync(app)
  for (const f of ['package.json', 'package-lock.json', 'server', 'dist']) cpSync(join(radice, f), join(app, f), { recursive: true })
  if (existsSync(join(radice, '.env'))) cpSync(join(radice, '.env'), join(app, '.env'))
  mkdirSync(join(app, 'caddy'))
  writeFileSync(join(app, 'caddy', 'Caddyfile'), readFileSync(join(radice, 'nas', 'Caddyfile'), 'utf8').replaceAll('esempio.ddns.net', process.env.ALM_DOMINIO ?? 'esempio.ddns.net'))
  esegui('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', app)
  for (const c of ['dati', 'certificati']) mkdirSync(join(meta, c), { recursive: true })
  // Robocopy rende la cartella del programma identica; i dati stanno in un'altra cartella. Sotto 8 è riuscito.
  const r = spawnSync('robocopy', [app, join(meta, 'app'), '/MIR', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NP'], { stdio: 'inherit' })
  if (r.status === null || r.status >= 8) throw new Error('Copia del programma non riuscita')

  const db = join(meta, 'dati', 'anime.db')
  if (!existsSync(db) || process.argv.includes('--dati')) {
    if (existsSync(`${db}-wal`)) throw new Error('Il database sul NAS è in uso: ferma prima il contenitore')
    if (existsSync(db)) renameSync(db, `${db}.prima-${Date.now()}`)
    const copia = join(tmp, 'anime.db')
    await backup(new DatabaseSync(join(radice, 'dati', 'anime.db'), { readOnly: true }), copia)
    copyFileSync(copia, db)
    console.log('Lista copiata sul NAS.')
  }
  console.log('Fatto. Se il contenitore è già attivo, riavvialo.')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

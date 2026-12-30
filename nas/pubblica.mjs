/*
 * Copia l'app sul NAS. Uso, dalla cartella del progetto:
 *   npm run nas            aggiorna solo il programma
 *   npm run nas -- --dati  copia anche la lista del PC, sostituendo quella sul NAS (contenitore fermo)
 * Prima di tutto esegue `npm run verifica` (tipi, prove, compilazione, prove nel browser): se qualcosa fallisce si ferma qui.
 * Prima di toccare il NAS copia i suoi dati in backup/<data e ora> (vedi backup.mjs); se non riesce, non pubblica.
 * Dopo il passaggio fa fede la lista sul NAS: --dati serve solo per ripristinarla da questo PC.
 * Cartella condivisa e dominio si scrivono in .env (vedi .env.example).
 */
import '../server/ambiente.ts'
import { backupDalNas } from './backup.mjs'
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

const esegui = (c, cwd, env = process.env) => execSync(c, { cwd, stdio: 'inherit', env })
// Senza i valori di .env: le prove usano solo dati inventati e non devono conoscere il NAS vero.
try { esegui('npm run verifica', radice, Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ALM_')))) } catch {
  console.error('\nVerifica non superata: sul NAS non è stato copiato nulla.')
  process.exit(1)
}
const tmp = mkdtempSync(join(tmpdir(), 'alm-'))
try {
  const app = join(tmp, 'app')
  mkdirSync(app)
  for (const f of ['package.json', 'package-lock.json', 'server', 'dist']) cpSync(join(radice, f), join(app, f), { recursive: true })
  if (existsSync(join(radice, '.env'))) cpSync(join(radice, '.env'), join(app, '.env'))
  mkdirSync(join(app, 'caddy'))
  // Facoltativo: un'altra app dietro lo stesso Caddy. Il suo blocco si accoda, così un aggiornamento non lo cancella.
  const altro = process.env.ALM_CADDY_ALTRO ? readFileSync(process.env.ALM_CADDY_ALTRO, 'utf8') : ''
  writeFileSync(join(app, 'caddy', 'Caddyfile'), (readFileSync(join(radice, 'nas', 'Caddyfile'), 'utf8') + altro).replaceAll('esempio.ddns.net', process.env.ALM_DOMINIO ?? 'esempio.ddns.net')
    .replace('172.29.77.1:443', `172.29.77.1:${process.env.ALM_PORTA_QTS || 443}`))
  esegui('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', app)
  for (const c of ['dati', 'certificati']) mkdirSync(join(meta, c), { recursive: true })
  // Solo ora che il programma è pronto: la copia dei dati è la più recente possibile.
  if (existsSync(join(meta, 'dati', 'anime.db'))) await backupDalNas()
  // Robocopy rende la cartella identica; i dati stanno in un'altra cartella. Sotto 8 è riuscito.
  const copia = (da, a, ...altro) => {
    const r = spawnSync('robocopy', [da, a, '/MIR', '/MT:8', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NP', ...altro], { stdio: 'inherit' })
    if (r.status === null || r.status >= 8) throw new Error('Copia del programma non riuscita')
  }
  // Le librerie sono migliaia di file piccoli e cambiano di rado: si copiano solo se è diverso l'elenco, scritto a copia finita.
  const elenco = readFileSync(join(app, 'package-lock.json'), 'utf8')
  const segno = join(meta, 'app', 'librerie.txt')
  const uguali = existsSync(segno) && readFileSync(segno, 'utf8') === elenco
  if (!uguali) {
    rmSync(segno, { force: true })
    copia(join(app, 'node_modules'), join(meta, 'app', 'node_modules'))
  }
  copia(app, join(meta, 'app'), '/XD', 'node_modules', '/XF', 'librerie.txt')
  if (!uguali) writeFileSync(segno, elenco)

  const db = join(meta, 'dati', 'anime.db')
  if (!existsSync(db) || process.argv.includes('--dati')) {
    if (existsSync(`${db}-wal`)) throw new Error('Il database sul NAS è in uso: ferma prima il contenitore')
    if (existsSync(db)) renameSync(db, `${db}.prima-${Date.now()}`)
    const lista = join(tmp, 'anime.db')
    await backup(new DatabaseSync(join(radice, 'dati', 'anime.db'), { readOnly: true }), lista)
    copyFileSync(lista, db)
    console.log('Lista copiata sul NAS.')
  }
  console.log('Fatto. Se il contenitore è già attivo, riavvialo.')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

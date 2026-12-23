import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, open, rename, rm, stat, unlink, utimes } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { ErroreDati } from './errori.ts'

/*
 * Copia di un file tra il PC e il NAS senza mai rischiare l'originale:
 * si scrive su un nome provvisorio, si confronta l'impronta e solo dopo si dà il nome definitivo.
 * Ogni passaggio si può ripetere dopo un'interruzione.
 */

export interface Copia { impronta: string; byte: number; modificato: number }
export type Cestino = (file: string) => Promise<void>

/** Comincia con un punto: le scansioni non lo vedono. */
const provvisorio = (file: string) => join(dirname(file), `.alm-${createHash('sha256').update(basename(file)).digest('hex').slice(0, 16)}.parziale`)

export async function impronta(file: string): Promise<string> {
  const h = createHash('sha256')
  for await (const pezzo of createReadStream(file, { highWaterMark: 1 << 20 })) h.update(pezzo as Buffer)
  return h.digest('hex')
}

/** Apertura esclusiva di Windows (UV_FS_O_EXLOCK): non riesce se un altro programma, per esempio VLC, ha il file aperto. */
const ESCLUSIVA = 0x10000000
async function libero(file: string) {
  if (process.platform !== 'win32') return
  try { await (await open(file, ESCLUSIVA)).close() } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EBUSY') throw new ErroreDati('Il video è ancora aperto', 423)
    throw e
  }
}

const occupato = (file: string) => new ErroreDati(`Esiste già un file diverso chiamato "${basename(file)}"`, 409)

export async function copia(da: string, a: string, controllaUso: boolean): Promise<Copia> {
  if (controllaUso) await libero(da)
  const prima = await stat(da)
  const esito = (h: string): Copia => ({ impronta: h, byte: prima.size, modificato: Math.floor(prima.mtimeMs) })
  if (existsSync(a)) {
    // Può essere la copia di un tentativo interrotto: se è identica va bene così.
    if ((await stat(a)).size !== prima.size) throw occupato(a)
    const h = await impronta(da)
    if (await impronta(a) !== h) throw occupato(a)
    return esito(h)
  }
  const tmp = provvisorio(a)
  const h = createHash('sha256')
  try {
    await mkdir(dirname(a), { recursive: true })
    await pipeline(createReadStream(da, { highWaterMark: 1 << 20 }), async function* (pezzi) {
      for await (const p of pezzi) { h.update(p as Buffer); yield p }
    }, createWriteStream(tmp, { highWaterMark: 1 << 20 }))
    const dopo = await stat(da)
    if (dopo.size !== prima.size || dopo.mtimeMs !== prima.mtimeMs) throw new ErroreDati('Il file sta ancora cambiando', 423)
    await utimes(tmp, prima.atime, prima.mtime).catch(() => {})
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {})
    throw e
  }
  return esito(h.digest('hex'))
}

/** Rilegge la copia e, se è identica all'originale, le dà il nome definitivo. */
export async function concludi(a: string, attesa: string): Promise<void> {
  const tmp = provvisorio(a)
  if (existsSync(a)) {
    if (await impronta(a) !== attesa) throw occupato(a)
    await rm(tmp, { force: true })
    return
  }
  if (!existsSync(tmp)) throw new Error('La copia non è arrivata a destinazione')
  if (await impronta(tmp) !== attesa) {
    await rm(tmp, { force: true })
    throw new Error('La copia non è identica all\'originale')
  }
  await rename(tmp, a)
}

/** Butta l'originale solo se è ancora quello copiato. */
export async function cestina(file: string, c: Pick<Copia, 'byte' | 'modificato'>, cestino: Cestino): Promise<void> {
  if (!existsSync(file)) return
  const s = await stat(file)
  if (s.size !== c.byte || Math.floor(s.mtimeMs) !== c.modificato) throw new ErroreDati(`"${basename(file)}" è cambiato dopo la copia: l'originale resta dov'è`, 409)
  await libero(file)
  await cestino(file)
}

/** Usata solo per annullare: il file è già tornato al suo posto, identico. */
export async function elimina(file: string, attesa: string): Promise<void> {
  if (!existsSync(file)) return
  if (await impronta(file) !== attesa) throw new ErroreDati(`"${basename(file)}" è cambiato sul NAS: non lo elimino`, 409)
  await unlink(file)
}

/** Il percorso arriva a PowerShell come variabile d'ambiente, mai dentro il comando. */
export const cestinoDiWindows: Cestino = (file) => new Promise((ok, no) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:ALM_CESTINO, 'OnlyErrorDialogs', 'SendToRecycleBin', 'ThrowException')`],
  { windowsHide: true, timeout: 60_000, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ALM_CESTINO: file } })
  let errore = ''
  p.stderr.on('data', (d) => { errore += d })
  p.on('error', no)
  p.on('exit', (c) => (c === 0 && !existsSync(file) ? ok() : no(new Error(errore.trim().slice(0, 300) || 'Windows non ha spostato il file nel Cestino'))))
})

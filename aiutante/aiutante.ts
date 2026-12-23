import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { discoDiretto, RADICI_PC } from '../server/disco.ts'
import { collega, creaSegnala, Scollegato } from './collegamento.ts'

/*
 * Aiutante di Anime List Manager per il PC.
 *   npm run aiutante              la prima volta collega il PC al NAS, poi si avvia (o si riavvia) in background
 *   npm run aiutante -- rimuovi   non parte più con Windows e dimentica il NAS
 */

const CARTELLA = process.env.ALM_AIUTANTE ?? join(import.meta.dirname, '..', 'dati')
const CONFIG = join(CARTELLA, 'aiutante-pc.json')
const REGISTRO = join(CARTELLA, 'aiutante-pc.log')
const questo = import.meta.filename
const leggi = () => existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, 'utf8')) as { indirizzo: string; gettone: string } : null

/** Una sola copia attiva: il canale resta occupato finché il programma vive. */
const unico = () => new Promise<boolean>((ok) => {
  const s = createServer((c) => c.end())
  s.once('error', () => ok(false))
  s.listen('\\\\.\\pipe\\anime-list-manager-aiutante', () => ok(true))
})

/** Collegamento nella cartella Esecuzione automatica dell'utente. */
function avvioConWindows(attivo: boolean) {
  const script = `
$ErrorActionPreference = 'Stop'
$f = Join-Path ([Environment]::GetFolderPath('Startup')) 'Anime List Manager - aiutante.lnk'
if ($env:ALM_ATTIVO -eq 'si') {
  $l = (New-Object -ComObject WScript.Shell).CreateShortcut($f)
  $l.TargetPath = Join-Path $env:SystemRoot 'System32\\conhost.exe'
  $l.Arguments = '--headless "' + $env:ALM_NODE + '" "' + $env:ALM_FILE + '" segui'
  $l.WorkingDirectory = Split-Path $env:ALM_FILE
  $l.Save()
} elseif (Test-Path $f) { Remove-Item $f }`
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ALM_ATTIVO: attivo ? 'si' : 'no', ALM_NODE: process.execPath, ALM_FILE: questo },
  }).status === 0
}

const APP = 'AnimeListManager'
/** Il testo arriva a PowerShell come variabile d'ambiente, mai dentro il comando. */
const powershell = (script: string, env: Record<string, string>) => new Promise<void>((ok, no) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'\n${script}`], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } })
  let errore = ''
  p.stderr.on('data', (d) => { errore += d })
  p.on('error', no)
  p.on('exit', (c) => (c === 0 ? ok() : no(new Error(errore.trim().slice(0, 300) || 'notifica non riuscita'))))
})
/** Nome mostrato nelle notifiche di Windows. */
const registra = () => powershell(`
$k = 'HKCU:\\Software\\Classes\\AppUserModelId\\${APP}'
if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }
Set-ItemProperty $k DisplayName 'Anime List Manager'`, {})
const notifica = (indirizzo: string) => (titolo: string, testo: string) => powershell(`
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml('<toast activationType="protocol"><visual><binding template="ToastGeneric"><text/><text/></binding></visual></toast>')
$x.DocumentElement.SetAttribute('launch', $env:ALM_URL)
$t = $x.GetElementsByTagName('text')
[void]$t.Item(0).AppendChild($x.CreateTextNode($env:ALM_TITOLO))
[void]$t.Item(1).AppendChild($x.CreateTextNode($env:ALM_TESTO))
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${APP}').Show((New-Object Windows.UI.Notifications.ToastNotification $x))`,
{ ALM_URL: `${indirizzo}/?apri=novita`, ALM_TITOLO: titolo, ALM_TESTO: testo })

async function segui() {
  const righe: string[] = []
  const scrivi = (t: string) => {
    righe.push(`${new Date().toLocaleString('it-IT')}  ${t}`)
    try { writeFileSync(REGISTRO, righe.splice(0, Math.max(0, righe.length - 200)) && righe.join('\n') + '\n') } catch { /* il registro non è indispensabile */ }
  }
  const c = leggi()
  if (!c || !await unico()) return process.exit(0)
  scrivi(`Avviato, NAS ${c.indirizzo}`)
  await registra().catch((e) => scrivi(`Notifiche senza nome: ${e.message}`))
  try {
    const fine = new AbortController().signal
    await collega({ ...c, avvisa: notifica(c.indirizzo), disco: discoDiretto(RADICI_PC, undefined, creaSegnala({ ...c, fine })), fine, osserva: RADICI_PC.locale, scrivi })
  } catch (e) {
    scrivi((e as Error).message)
    if (e instanceof Scollegato) rmSync(CONFIG, { force: true })
    process.exit(1)
  }
}

async function prepara() {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (!leggi()) {
      const predefinito = process.env.ALM_INDIRIZZO ?? 'http://192.168.1.10:4777'
      console.log('Nell\'app sul NAS apri Impostazioni, sezione "Collegamento con il PC", e premi "Crea un codice".\n')
      const indirizzo = new URL((await rl.question(`Indirizzo dell'app [${predefinito}]: `)).trim() || predefinito).origin
      const codice = (await rl.question('Codice: ')).trim()
      const r = await fetch(`${indirizzo}/api/aiutante/collega`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ codice, nome: hostname().slice(0, 60) }),
      })
      const d = await r.json().catch(() => ({})) as { gettone?: string; errore?: string }
      if (!r.ok || !d.gettone) throw new Error(d.errore ?? `Il NAS ha risposto ${r.status}`)
      mkdirSync(CARTELLA, { recursive: true })
      writeFileSync(CONFIG, JSON.stringify({ indirizzo, gettone: d.gettone }))
      console.log('\nPC collegato.')
      if (!/^n/i.test((await rl.question('Avviare l\'aiutante insieme a Windows? [S/n]: ')).trim())) {
        console.log(avvioConWindows(true) ? 'Fatto.' : 'Non riuscito: dovrai avviarlo a mano con "npm run aiutante".')
      }
    }
  } finally {
    rl.close()
  }
  // Dopo un aggiornamento la copia già attiva userebbe ancora il programma vecchio.
  await powershell(`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$env:ALM_FILE*segui*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`, { ALM_FILE: questo })
  spawn(process.execPath, [questo, 'segui'], { detached: true, windowsHide: true, stdio: 'ignore' }).unref()
  console.log('L\'aiutante è attivo in background: puoi chiudere questa finestra.')
}

const comando = process.argv[2]
try {
  if (comando === 'segui') await segui()
  else if (comando === 'rimuovi') {
    avvioConWindows(false)
    rmSync(CONFIG, { force: true })
    console.log('Non partirà più con Windows. Se è attivo, premi "Scollega" nelle Impostazioni dell\'app per fermarlo.')
  } else await prepara()
} catch (e) {
  const x = e as Error & { cause?: Error }
  console.error(`\nNon riuscito: ${x.message}${x.cause ? ` (${x.cause.message})` : ''}`)
  process.exitCode = 1
}

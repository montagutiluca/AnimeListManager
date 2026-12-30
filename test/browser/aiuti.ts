import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core'
import { apriAccesso, cifra } from '../../server/accesso.ts'
import { discoDiretto } from '../../server/disco.ts'
import { creaSincro } from '../../server/sincro.ts'
import { casa } from '../aiuti-ospiti.ts'

const radice = join(import.meta.dirname, '..', '..')
const VIDEO = join(radice, 'test', 'campioni', 'campione.mp4')
export const PC = { viewport: { width: 1280, height: 800 } }
export const TELEFONO = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' }

/** Edge o Chrome già presenti sul computer: non si scarica nulla. */
async function apriBrowser(): Promise<Browser> {
  const motivi: string[] = []
  for (const channel of ['msedge', 'chrome']) {
    try { return await chromium.launch({ channel, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] }) } catch (e) { motivi.push(`${channel}: ${(e as Error).message.split('\n')[0]}`) }
  }
  throw new Error(`Per queste prove serve Edge o Chrome.\n${motivi.join('\n')}`)
}

/** L'app compilata, su una porta libera di questo PC, con titoli inventati, un amministratore e l'ospite Debug. */
export async function appDiProva(t: TestContext) {
  assert.ok(existsSync(join(radice, 'dist', 'index.html')), 'Manca la versione compilata: esegui npm run build')
  // Valgono solo per questa esecuzione e non si scrivono da nessuna parte.
  const [admin, debug] = [randomBytes(12).toString('hex'), randomBytes(12).toString('hex')]
  const credenziali = async (password: string) => { const sale = randomBytes(16).toString('hex'); return { sale, impronta: await cifra(password, sale) } }
  const segreti = { ...await credenziali(admin), sessioni: [], ospiti: { sessioni: [], persone: { k1: await credenziali(debug) } } }
  const c = casa(t, true, (cartella, db) => {
    const percorso = join(cartella, 'accesso-vero.json')
    writeFileSync(percorso, JSON.stringify(segreti))
    return { disco: discoDiretto({ locale: cartella, archivio: cartella }, () => {}, undefined, undefined, { Telefilm: join(cartella, 'Telefilm') }, ['Telefilm']), dist: join(radice, 'dist'), hostAmmessi: ['localhost'], accesso: apriAccesso(percorso), sincro: creaSincro(db, { percorso: join(cartella, 'anilist.json'), aggiungi: async () => new Map(), chiama: async () => { throw new Error('niente rete') } }) }
  })
  c.db.exec("UPDATE amico SET nome = 'Debug' WHERE id = 1")
  c.titolo(1, 'Il treno delle volpi', { episodi: 4, file: ['a mp4 1', 'a mp4 2', 'a mp4 3'] })
  c.titolo(2, 'Accademia Nuvola', { file: ['a mp4 1'] })
  c.titolo(3, 'Ombre di carta', { file: ['a mp4 1'] })
  // Il codice HTML sta solo nel titolo: Windows non lo ammette nei nomi dei file.
  c.db.exec(`UPDATE anime SET titolo_romaji = '<b id="intruso">Ombre</b> di carta' WHERE id = 3; UPDATE visione SET note = '<b id="intruso">nota</b>' WHERE anime_id = 3`)
  c.titolo(4, 'Il faro capovolto', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['a mp4 1'] })
  const conVideo = (percorso: string) => copyFileSync(VIDEO, join(c.cartella, percorso))
  for (const { percorso } of c.db.prepare("SELECT percorso FROM file").all() as { percorso: string }[]) conVideo(percorso)
  /** Anche i titoli aggiunti dalla singola prova hanno un video vero. */
  const titolo: typeof c.titolo = (id, ...resto) => {
    c.titolo(id, ...resto)
    for (const { percorso } of c.db.prepare('SELECT percorso FROM file WHERE gruppo = ?').all(`g${id}`) as { percorso: string }[]) conVideo(percorso)
  }
  await c.app.listen({ port: 0, host: 'localhost' })
  const base = `http://localhost:${(c.app.server.address() as AddressInfo).port}`
  const browser = await apriBrowser()
  t.after(() => browser.close())

  /** Una finestra nuova, senza accesso. `errori`: tutto ciò che la pagina segnala. */
  async function finestra(o: BrowserContextOptions = PC) {
    const contesto = await browser.newContext({ locale: 'it-IT', ...o })
    contesto.setDefaultTimeout(8000)
    // Nessuna richiesta esce dal computer.
    await contesto.route((u) => u.hostname !== 'localhost', (r) => r.abort())
    const pagina = await contesto.newPage()
    const errori: string[] = []
    pagina.on('pageerror', (e) => errori.push(`errore: ${e.message}`))
    pagina.on('console', (m) => { if (m.type() === 'error') errori.push(`console: ${m.text()} ${m.location().url}`) })
    pagina.on('response', (r) => { if (r.status() >= 500) errori.push(`${r.status()} ${r.url()}`) })
    return { contesto, pagina, errori }
  }
  async function entra(pagina: Page, chi: 'admin' | 'ospite', password = chi === 'admin' ? admin : debug) {
    await pagina.goto(`${base}/`)
    await pagina.getByRole('button', { name: chi === 'admin' ? /^Amministratore/ : /^Ospite/ }).click()
    if (chi === 'ospite') await pagina.locator('input[name=nome]').fill('Debug')
    await pagina.locator('input[name=password]').fill(password)
    await pagina.getByRole('button', { name: 'Entra', exact: true }).click()
    await (chi === 'admin' ? pagina.getByRole('navigation', { name: 'Azioni' }) : pagina.getByRole('link', { name: 'Il tuo profilo, Debug' })).waitFor()
  }
  return { ...c, titolo, base, finestra, entra }
}

/** La pagina ha contenuto e non scorre di lato. */
export async function piena(pagina: Page, dove: string) {
  await pagina.waitForFunction(() => (document.querySelector('main')?.innerText.trim().length ?? 0) > 10, undefined, { timeout: 5000 }).catch(() => assert.fail(`${dove}: pagina vuota`))
  const [largo, schermo] = await pagina.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  assert.ok(largo <= schermo, `${dove}: scorre di lato (${largo} su ${schermo})`)
}

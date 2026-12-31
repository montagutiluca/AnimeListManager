import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { scansiona } from '../../server/archivio.ts'
import { discoDiretto } from '../../server/disco.ts'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`speciali al loro posto tra gli episodi da ${nome}`, async (t) => {
  const { finestra, entra, base, db, cartella } = await appDiProva(t)
  const campione = join(import.meta.dirname, '..', 'campioni', 'campione.mp4')
  const serie = join(cartella, 'Telefilm', 'R-Z', 'Rotta Nord')
  for (const f of ['Stagione 01/Rotta Nord - 1x01 - La partenza', 'Stagione 01/Rotta Nord - 1x02 (S1) - Il faro', 'Stagione 01/Rotta Nord - 1x02 - Il porto', 'Stagione 02/Rotta Nord - 2x01 (S1) - Il ponte', 'Stagione 02/Rotta Nord - 2x01 - Ghiaccio', 'Speciali/Rotta Nord - 0x01 - Dietro le quinte']) {
    const a = join(serie, `${f}.mp4`)
    mkdirSync(dirname(a), { recursive: true }); copyFileSync(campione, a)
  }
  const disco = discoDiretto({ locale: cartella, archivio: cartella }, () => {}, undefined, undefined, { Telefilm: join(cartella, 'Telefilm') })
  await scansiona(db, 'archivio', () => disco.leggi('archivio', 'Telefilm'), 'Telefilm')
  const { pagina: p, errori } = await finestra(schermo)
  await entra(p, 'admin')
  assert.equal(await p.evaluate(async (scelte) => (await fetch('/api/altri/conferma', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scelte }) })).status, [{ chiave: 's|rottanord', come: 'mano', titolo: 'Rotta Nord' }]), 200)

  await p.goto(`${base}/?sezione=altri&stato=tutti`)
  await p.getByRole('button', { name: /Rotta Nord/ }).filter({ hasNotText: /^$/ }).first().click()
  const scheda = p.locator('dialog[open]').first()
  await scheda.locator('summary').filter({ hasText: /^Stagioni ed episodi/ }).click()
  const righe = async () => scheda.locator('.stagioni .episodi > li').evaluateAll((e) => e.map((x) => x.querySelector('summary, span')?.firstChild?.textContent ?? ''))
  const apri = async (quale: string) => { const b = scheda.getByRole('button', { name: quale }); if (await b.getAttribute('aria-expanded') === 'false') await b.click() }
  await apri('Stagione 1')
  assert.deepEqual(await righe(), ['1x01', 'Il faro', '1x02'])
  await piena(p, 'speciali')
  if (process.env.FOTO) { await scheda.getByText('Il faro').scrollIntoViewIfNeeded(); await p.waitForTimeout(400) }
  if (process.env.FOTO) await p.screenshot({ path: `${process.env.FOTO}/sp-${nome}.png` })
  await apri('Stagione 2')
  assert.deepEqual(await righe(), ['Il ponte', '2x01'])
  await apri('Speciali')
  assert.deepEqual(await righe(), ['Rotta Nord - 0x01 - Dietro le quinte'])

  // Il 1x02 apre l'episodio, non lo speciale che lo precede.
  await apri('Stagione 1')
  const aperto = async (pulsante: string) => {
    // La risposta che dà l'indirizzo del video dice anche di quale file si tratta.
    const video = p.waitForResponse(async (r) => /json/.test(r.headers()['content-type'] ?? '') && (await r.text()).includes('/api/video/'))
    await scheda.getByRole('button', { name: pulsante, exact: true }).click()
    const { nome } = await (await video).json() as { nome: string }
    await p.locator('.lettore').getByRole('button', { name: 'Chiudi' }).first().click()
    await p.locator('.lettore').waitFor({ state: 'detached' })
    return nome
  }
  assert.match(await aperto("Guarda l'episodio 1x02"), /Il porto\.mp4$/)
  assert.match(await aperto('Guarda lo speciale Il faro'), /Il faro\.mp4$/)
  assert.deepEqual(errori, [])
})

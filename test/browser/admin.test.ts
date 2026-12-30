import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`amministratore da ${nome}: ogni pagina si apre senza errori`, async (t) => {
  const { finestra, entra, base } = await appDiProva(t)
  const { pagina: p, errori } = await finestra(schermo)
  await entra(p, 'admin')
  for (const sezione of ['anime', 'altri']) for (const vista of ['lista', 'griglia', 'compatta']) {
    await p.goto(`${base}/?sezione=${sezione}&stato=tutti&vista=${vista}`)
    await piena(p, `${sezione}, ${vista}`)
  }
  for (const [sezione, pannelli] of [['anime', ['aggiungi', 'amici', 'confronta', 'file', 'stagioni', 'impostazioni', 'novita', 'statistiche', 'anilist', '1', '3']], ['altri', ['aggiungi', 'file', 'statistiche', 'impostazioni', '4']]] as const) {
    for (const x of pannelli) {
      await p.goto(`${base}/?sezione=${sezione}&stato=tutti&apri=${x}`)
      const f = p.locator('dialog[open]')
      await f.waitFor()
      await p.waitForLoadState('networkidle')
      assert.ok((await f.innerText()).trim().length > 20, `${sezione}, ${x}: finestra vuota`)
      const [dentro, larga] = await f.evaluate((e) => [e.scrollWidth, e.clientWidth])
      assert.ok(dentro <= larga, `${sezione}, ${x}: scorre di lato (${dentro} su ${larga})`)
    }
  }
  // Titolo e nota con codice HTML si leggono come testo.
  await p.goto(`${base}/?stato=tutti&apri=3`)
  await p.locator('dialog[open]').getByText('<b id="intruso">Ombre</b> di carta').first().waitFor()
  await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] textarea')].some((x) => (x as HTMLTextAreaElement).value === '<b id="intruso">nota</b>'))
  assert.equal(await p.locator('#intruso').count(), 0)
  await p.goto(`${base}/?come=ospite#/home`)
  await p.getByRole('region', { name: 'Anteprima' }).waitFor()
  await piena(p, 'come ospite')
  assert.deepEqual(errori, [])
})

test('menu lingue: vale tutta la riga e il menu resta aperto', async (t) => {
  const { finestra, entra, base, db } = await appDiProva(t)
  const { pagina: p, errori } = await finestra()
  await entra(p, 'admin')
  await p.goto(`${base}/?stato=tutti&apri=1`)
  await p.locator('#lingua-scelte').click()
  const riga = (nome: string) => p.locator('#lingua-menu label', { hasText: nome })
  const scelte = () => db.prepare('SELECT lingua FROM visione WHERE id = 1').get()!.lingua as string
  const alto = (await p.locator('#lingua-scelte').boundingBox())!.height
  // Sul nome, poi nello spazio vuoto in fondo alla riga: due lingue senza riaprire il menu.
  await riga('Italiano').click({ position: { x: 60, y: 12 } })
  await p.waitForFunction(() => document.querySelector<HTMLInputElement>('#lingua-menu label:nth-of-type(4) input')?.checked)
  const { width, height } = (await riga('Inglese').boundingBox())!
  await riga('Inglese').click({ position: { x: width - 4, y: height / 2 } })
  await p.waitForFunction(() => document.querySelector<HTMLInputElement>('#lingua-menu label:nth-of-type(5) input')?.checked)
  assert.match(scelte(), /ita.*eng|eng.*ita/)
  assert.equal((await p.locator('#lingua-scelte').boundingBox())!.height, alto, 'con più lingue il pulsante cambia altezza')
  await p.keyboard.press('Escape')
  await p.locator('#lingua-menu').waitFor({ state: 'detached' })
  assert.equal(await p.locator('dialog[open]').count(), 1, 'Esc ha chiuso anche la scheda')
  assert.deepEqual(errori, [])
})

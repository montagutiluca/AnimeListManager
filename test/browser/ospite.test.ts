import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`ospite da ${nome}: entrare, cercare, aggiungere, togliere, guardare, uscire`, async (t) => {
  const { finestra, entra, base, db } = await appDiProva(t)
  const { pagina: p, errori } = await finestra(schermo)
  await entra(p, 'ospite')
  const vai = async (dove: string) => { await p.goto(`${base}/#/${dove}`); await piena(p, dove) }

  // Ogni pagina si apre; uscendo da «La mia lista» non resta vuota.
  for (const dove of ['home', 'catalogo', 'lista', 'insieme', 'profilo', 'lista', 'catalogo', 'lista', 'home']) await vai(dove)

  await vai('catalogo')
  await p.getByRole('searchbox').fill('volpi')
  await p.getByText('Accademia Nuvola').waitFor({ state: 'detached' })
  await p.getByRole('searchbox').fill('')

  // Titolo con codice HTML: si legge, non diventa pagina.
  await p.getByText('<b id="intruso">Ombre</b> di carta').first().waitFor()
  assert.equal(await p.locator('#intruso').count(), 0)

  await p.getByRole('button', { name: 'Aggiungi Accademia Nuvola ai titoli da guardare' }).click()
  const avviso = p.locator('.avviso:has(button)')
  await avviso.getByRole('button', { name: 'Vedi' }).waitFor()
  const misura = async () => (await avviso.boundingBox())!.height
  const prima = await misura()
  await avviso.getByRole('button', { name: 'Vedi' }).hover()
  assert.equal(await misura(), prima, 'la notifica cambia altezza con il mouse sopra')
  await avviso.getByRole('button', { name: 'Vedi' }).click()
  await p.getByRole('button', { name: 'Togli Accademia Nuvola dalla lista' }).waitFor()

  // La conferma si riapre subito dopo «Tieni».
  const togli = p.getByRole('button', { name: 'Togli Accademia Nuvola dalla lista' })
  const conferma = p.getByRole('dialog').getByRole('button', { name: 'Togli', exact: true })
  await togli.click()
  await conferma.waitFor()
  // Senza pause: la chiusura della prima finestra arriva quando la seconda è già aperta.
  await p.evaluate(() => {
    document.querySelector<HTMLElement>('dialog[open] [data-fuoco]')!.click()
    document.querySelector<HTMLElement>('[aria-label="Togli Accademia Nuvola dalla lista"]')!.click()
  })
  await p.waitForTimeout(500)
  assert.equal(await conferma.count(), 1, 'la conferma riaperta subito si è chiusa da sola')
  await conferma.click()
  await togli.waitFor({ state: 'detached' })
  assert.equal((db.prepare('SELECT count(*) AS n FROM ospite_visione WHERE amico_id = 1 AND in_lista = 1').get() as { n: number }).n, 0)

  // Il video parte davvero, l'episodio successivo è nella barra e apre quello giusto.
  await p.goto(`${base}/#/catalogo/1`)
  await p.getByRole('button', { name: 'Guarda l\'episodio 1', exact: true }).first().click()
  const parte = () => p.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3)
  await parte()
  await p.locator('.schermo').hover()
  await p.getByRole('button', { name: 'Episodio successivo: 2' }).first().click()
  await p.getByRole('heading', { name: /Episodio 2 di 4/ }).waitFor()
  await parte()
  await p.locator('.lettore').getByRole('button', { name: 'Chiudi' }).first().click()
  await p.locator('.lettore').waitFor({ state: 'detached' })

  await p.goto(`${base}/#/profilo`)
  await p.getByRole('button', { name: 'Esci' }).click()
  await p.getByText('Chi sta entrando?').waitFor()
  assert.deepEqual(errori, [])
})

test('l\'ultimo file disponibile dice perché non c\'è il successivo; un film non ha l\'icona', async (t) => {
  const { finestra, entra, base } = await appDiProva(t)
  const { pagina: p, errori } = await finestra()
  await entra(p, 'ospite')
  const guarda = async (id: number, nome: RegExp) => {
    await p.goto(`${base}/#/catalogo/${id}`)
    // Cambiando solo l'indirizzo dopo # la rete risulta già ferma: si aspetta che la scheda abbia i suoi episodi.
    await p.locator('dialog[open] .guarda-riga').waitFor()
    const elenco = p.locator('summary', { hasText: 'Episodi' })
    if (await elenco.count()) await elenco.click()
    await p.getByRole('button', { name: nome }).first().click()
    await p.locator('.fila-video').waitFor()
  }
  await guarda(1, /^Guarda l'episodio 3/)
  // Il video dura 3 secondi: finisce da solo e il motivo compare in mezzo.
  await p.locator('.finale').getByText('L\'episodio 4 non è ancora sul NAS.').waitFor()
  await p.locator('.lettore').getByRole('button', { name: 'Chiudi' }).first().click()
  await p.locator('.lettore').waitFor({ state: 'detached' })
  await guarda(4, /^Guarda il film/)
  assert.equal(await p.getByRole('button', { name: /Episodio successivo/ }).count(), 0)
  assert.deepEqual(errori, [])
})

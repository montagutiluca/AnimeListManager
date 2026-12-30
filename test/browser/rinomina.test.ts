import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { scansiona } from '../../server/archivio.ts'
import { discoDiretto } from '../../server/disco.ts'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`rinomina di una serie da ${nome}`, async (t) => {
  const { finestra, entra, base, db, cartella } = await appDiProva(t)
  const file = ['Serie 01/Rotta Nord - 1x01 - La partenza.mkv', 'Serie 01/Rotta Nord - 1x02 - Il porto.mkv', 'Rotta Nord S2E1.mkv', 'Rotta Nord S2E1.it.srt', 'Rotta Nord S2E2.mkv']
  const serie = join(cartella, 'Telefilm', 'R-Z', 'Rotta Nord')
  for (const f of file) { mkdirSync(dirname(join(serie, f)), { recursive: true }); writeFileSync(join(serie, f), 'x') }
  const disco = discoDiretto({ locale: cartella, archivio: cartella }, () => {}, undefined, undefined, { Telefilm: join(cartella, 'Telefilm') })
  await scansiona(db, 'archivio', () => disco.leggi('archivio', 'Telefilm'), 'Telefilm')
  const { pagina: p, errori } = await finestra(schermo)
  await entra(p, 'admin')
  assert.equal(await p.evaluate(async (scelte) => (await fetch('/api/altri/conferma', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scelte }) })).status, [{ chiave: 's|rottanord', come: 'mano', titolo: 'Rotta Nord' }]), 200)
  const id = (db.prepare("SELECT id FROM anime WHERE titolo = 'Rotta Nord'").get() as { id: number }).id
  db.prepare("INSERT INTO episodio (anime_id, numero, titolo) VALUES (?,2,'Un porto lontano'), (?,3,'Ghiaccio')").run(id, id)

  const foto = async (n: string) => { if (process.env.FOTO) { await p.waitForTimeout(350); await p.screenshot({ path: `${process.env.FOTO}/r-${nome}-${n}.png` }) } }
  await p.goto(`${base}/?sezione=altri&stato=tutti`)
  await p.getByRole('button', { name: /Rotta Nord/ }).filter({ hasNotText: /^$/ }).first().click()
  const scheda = p.locator('dialog[open]').first()
  await scheda.locator('summary').filter({ hasText: /^File/ }).click()
  await scheda.getByRole('button', { name: 'Rinomina i file' }).click()
  const f = p.locator('dialog[open]').last()
  await f.getByRole('button', { name: 'Rinomina 1 file' }).waitFor()
  assert.equal(await f.locator('.rinomina > li').count(), 2, 'i file in ordine non si vedono')
  await foto('anteprima')
  await f.getByLabel(/Mostra anche i 2 file/).check()
  await f.getByRole('button', { name: /Un porto lontano/ }).click()
  assert.equal(await f.getByLabel(/^Nome nuovo/).nth(1).inputValue(), 'Rotta Nord - 1x02 - Un porto lontano')
  await f.getByLabel(/^Dividi in cartelle/).check()
  await f.getByText('Serie 01 → Stagione 01').waitFor()
  await f.getByRole('button', { name: 'Seleziona tutti', exact: true }).click()
  await foto('dividi')
  await piena(p, 'rinomina')
  await f.getByRole('button', { name: 'Rinomina 3 file e 1 cartella' }).click()
  await f.getByText('Rinominati: 3 file e 1 cartella.').waitFor()
  assert.deepEqual([readdirSync(serie).sort(), readdirSync(join(serie, 'Stagione 02')).sort()], [['Stagione 01', 'Stagione 02'], ['Rotta Nord - 2x01 - Ghiaccio.it.srt', 'Rotta Nord - 2x01 - Ghiaccio.mkv', 'Rotta Nord - 2x02.mkv']])
  assert.deepEqual(readdirSync(join(serie, 'Stagione 01')).sort(), ['Rotta Nord - 1x01 - La partenza.mkv', 'Rotta Nord - 1x02 - Un porto lontano.mkv'], 'il nome scelto prima di dividere è rimasto')
  await foto('fatto')
  await f.getByRole('button', { name: "Annulla l'ultima rinomina" }).click()
  await f.getByText('Nome di prima ripristinato: 3 file e 1 cartella.').waitFor()
  for (const x of file) assert.ok(existsSync(join(serie, x)), x)
  assert.equal(existsSync(join(serie, 'Stagione 02')), false)
  assert.deepEqual(errori, [])
})

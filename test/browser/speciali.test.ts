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
  assert.deepEqual(await righe(), ['Dietro le quinte'])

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

  // Come un episodio: è il prossimo, si riprende da dove eri, e si segna anche a mano.
  const posizione = (chi: typeof p, dove: string, corpo: object) => chi.evaluate(async ([d, c]) => (await fetch(`/api${d}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) })).status, [dove, corpo] as const)
  const visione = db.prepare("SELECT v.id, v.anime_id FROM visione v JOIN anime a ON a.id = v.anime_id WHERE a.titolo = 'Rotta Nord'").get() as { id: number; anime_id: number }
  const faro = (db.prepare("SELECT id FROM file WHERE percorso LIKE '%Il faro%'").get() as { id: number }).id
  assert.equal(await posizione(p, `/visioni/${visione.id}/video`, { episodio: 1, secondi: 95, durata: 100 }), 200)
  assert.equal(await posizione(p, `/visioni/${visione.id}/video`, { speciale: faro, secondi: 65, durata: 100 }), 200)
  await p.reload()
  await p.getByRole('button', { name: 'Riprendi lo speciale Il faro di Rotta Nord da 1:05' }).first().waitFor()
  if (!await scheda.isVisible()) await p.getByRole('button', { name: /Rotta Nord/ }).filter({ hasNotText: /^$/ }).first().click()
  await scheda.getByRole('button', { name: 'Riprendi lo speciale Il faro da 1:05' }).waitFor()
  await scheda.locator('summary').filter({ hasText: /^Stagioni ed episodi/ }).click()
  await apri('Stagione 1')
  await scheda.getByText('Speciale · interrotto a 1:05').waitFor()
  if (process.env.FOTO) { await scheda.getByText('Speciale · interrotto').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.FOTO}/sr-${nome}.png` }) }
  const segno = scheda.getByRole('button', { name: 'Visto: speciale Il faro' })
  await segno.click()
  await scheda.locator('.primario').filter({ hasText: "Guarda l'episodio 1x02" }).waitFor()
  assert.equal(await segno.getAttribute('aria-pressed'), 'true')
  await segno.click()
  await scheda.locator('.primario').filter({ hasText: 'Guarda lo speciale Il faro' }).waitFor()
  assert.equal(await segno.getAttribute('aria-pressed'), 'false')
  await piena(p, 'scheda con speciali')
  assert.deepEqual(errori, [])

  // L'ospite li vede come caselle, nello stesso punto.
  const ospite = await finestra(schermo), o = ospite.pagina
  await entra(o, 'ospite')
  await o.goto(`${base}/#/catalogo/${(db.prepare("SELECT id FROM anime WHERE titolo = 'Rotta Nord'").get() as { id: number }).id}`)
  await o.locator('summary').filter({ hasText: /^Episodi/ }).click()
  const caselle = (g: string) => o.getByRole('group', { name: g, exact: true }).getByRole('button')
  assert.deepEqual([await caselle('Stagione 1').allTextContents(), await caselle('Stagione 2').allTextContents(), await caselle('Speciali').allTextContents()], [['1', 'S1', '2'], ['S1', '1'], ['S1']])
  await o.getByText('3 sul NAS · 3 speciali').waitFor()
  for (const b of await caselle('Stagione 1').all()) assert.ok((await b.boundingBox())!.height >= 44)
  if (process.env.FOTO) { await caselle('Stagione 2').last().scrollIntoViewIfNeeded(); await o.waitForTimeout(400); await o.screenshot({ path: `${process.env.FOTO}/so-${nome}.png` }) }
  await piena(o, 'scheda ospite')
  await o.getByRole('button', { name: 'S1, guarda lo speciale Il faro' }).click()
  await o.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3)
  await o.getByText('Speciale: Il faro').first().waitFor()
  if (process.env.FOTO) await o.screenshot({ path: `${process.env.FOTO}/sl-${nome}.png` })
  // Dopo lo speciale viene l'episodio che lo segue.
  await o.locator('.schermo').hover()
  await o.getByRole('button', { name: 'Episodio successivo: 1x02' }).first().click()
  await o.getByRole('heading', { name: /Episodio 1x02/ }).waitFor()
  await o.locator('.lettore').getByRole('button', { name: 'Chiudi' }).first().click()
  await o.locator('.lettore').waitFor({ state: 'detached' })
  // Il suo punto è suo: guardato il primo episodio, il seguente è lo speciale.
  assert.equal(await posizione(o, `/ospite/titoli/${visione.anime_id}/video`, { episodio: 1, secondi: 95, durata: 100 }), 200)
  assert.equal(await posizione(o, `/ospite/titoli/${visione.anime_id}/video`, { speciale: faro, secondi: 65, durata: 100 }), 200)
  await o.reload()
  await o.getByRole('button', { name: 'Riprendi lo speciale Il faro', exact: true }).waitFor()
  await o.locator('summary').filter({ hasText: /^Episodi/ }).click()
  await o.getByRole('button', { name: 'S1, guarda lo speciale Il faro, interrotto a 1:05' }).waitFor()
  if (process.env.FOTO) { await caselle('Stagione 2').last().scrollIntoViewIfNeeded(); await o.waitForTimeout(400); await o.screenshot({ path: `${process.env.FOTO}/sq-${nome}.png` }) }
  assert.equal(await posizione(o, `/ospite/titoli/${visione.anime_id}/video`, { speciale: faro, secondi: 95, durata: 100 }), 200)
  await o.reload()
  await o.getByRole('button', { name: "Guarda l'episodio 1x02" }).first().waitFor()
  await o.locator('summary').filter({ hasText: /^Episodi/ }).click()
  await o.getByRole('button', { name: 'S1, guarda lo speciale Il faro, già visto' }).waitFor()
  await piena(o, 'scheda ospite')
  assert.deepEqual(ospite.errori, [])
})

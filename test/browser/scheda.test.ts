import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`scheda, lista e testata da ${nome}`, async (t) => {
  const { finestra, entra, base, titolo, db } = await appDiProva(t)
  const tel = nome === 'telefono'
  titolo(5, 'Solo in casa', { file: ['l mp4 1', 'l mp4 2'] })
  titolo(6, 'Nastri antichi', { file: ['a avi 1', 'a avi 2'] })
  titolo(7, 'Telefilm di prova', { tipo: 'telefilm', file: ['a mp4 1', 'a mp4 2'] })
  titolo(8, 'La lunga rotta delle balene', { episodi: 40, file: Array.from({ length: 36 }, (_, i) => `a mp4 ${i + 1}`) })
  db.exec('UPDATE visione SET episodio = 21 WHERE anime_id = 8')
  const { pagina: p, errori } = await finestra(schermo)
  const foto = async (n: string) => { if (process.env.FOTO) { await p.waitForTimeout(350); await p.screenshot({ path: `${process.env.FOTO}/s-${tel ? 'tel' : 'pc'}-${n}.png` }) } }
  // VLC non si apre davvero: si guarda solo che cosa verrebbe chiesto.
  const inVlc: string[] = []
  await p.route('**/api/file/*/apri', (r) => { inVlc.push(r.request().postData() ?? ''); return r.fulfill({ json: { seguito: true } }) })
  const fuori: string[] = []
  p.on('request', (r) => { if (new URL(r.url()).hostname !== 'localhost') fuori.push(r.url()) })
  await entra(p, 'admin')
  const f = p.locator('dialog[open]')
  const chiudiLettore = async () => {
    await p.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.1)
    await p.locator('.lettore').getByRole('button', { name: 'Chiudi' }).first().click()
    await p.locator('.lettore').waitFor({ state: 'detached' })
  }

  // Interrotto in VLC (il punto è lo stesso per tutti e due): il play della lista riprende nel browser, 5 secondi prima.
  db.exec('INSERT INTO ripresa (visione_id, episodio, secondi, durata, il) SELECT id, 2, 7, 1400, 0 FROM visione WHERE anime_id = 7')
  await p.addInitScript(() => {
    document.addEventListener('playing', (e) => { (window as unknown as { primo?: number }).primo ??= (e.target as HTMLVideoElement).currentTime }, true)
    // Il campione dura 3 secondi: qui si finge un episodio intero, altrimenti non ci sarebbe nulla da riprendere.
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', { get: () => 1400 })
  })
  await p.goto(`${base}/?sezione=altri&stato=tutti`)
  await p.getByRole('button', { name: "Riprendi l'episodio 2 di Telefilm di prova da 0:07" }).click()
  await p.waitForFunction(() => (window as unknown as { primo?: number }).primo !== undefined)
  assert.ok(await p.evaluate(() => (window as unknown as { primo: number }).primo) >= 1.9, 'il video è ripartito dall\'inizio')
  await chiudiLettore()

  // Il play della lista apre nel browser, anche tra gli altri video; se non si può lo dice e propone VLC.
  for (const [sezione, titoloVideo] of [['anime', 'Il treno delle volpi'], ['altri', 'Telefilm di prova']]) for (const vista of ['lista', 'griglia', 'compatta']) {
    await p.goto(`${base}/?sezione=${sezione}&stato=tutti&vista=${vista}`)
    if (sezione === 'anime') await foto(`vista-${vista}`)
    await p.getByRole('button', { name: new RegExp(`^(Guarda|Riprendi) l'episodio .+ di ${titoloVideo}`) }).click()
    await chiudiLettore()
  }
  assert.deepEqual(inVlc, [])
  await p.goto(`${base}/?stato=tutti&vista=griglia`)
  await foto('griglia')
  if (tel) assert.equal(await p.locator('.griglia').evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length), 2)
  for (const [quale, perche] of [['Solo in casa', /solo sul PC di casa/], ['Nastri antichi', /formato che il browser non legge/]] as const) {
    await p.getByRole('button', { name: `Guarda l'episodio 2 di ${quale}` }).click()
    await p.locator('.avviso').getByText(perche).waitFor()
    await foto(`avviso-${quale.slice(0, 4)}`)
    const vlc = p.locator('.avviso').getByRole('button', { name: 'Apri in VLC' })
    if (tel) {
      // Dal telefono VLC prende il video dal NAS: un file che sta solo sul PC non ci arriva.
      assert.equal(await vlc.count(), quale === 'Solo in casa' ? 0 : 1)
      await p.locator('.avviso').getByRole('button', { name: 'Chiudi' }).click()
      continue
    }
    await vlc.click()
    await p.locator('.avviso').getByText(/aperto in VLC/).waitFor()
  }
  assert.equal(inVlc.length, tel ? 0 : 2)

  // Scheda: il necessario è in vista, il resto è chiuso e dice già l'essenziale.
  await p.goto(`${base}/?stato=tutti&apri=1`)
  await f.getByRole('button', { name: /^(Guarda|Riprendi) l'episodio 2/ }).first().waitFor()
  assert.equal(await f.locator('details.pezzo[open]').count(), 0)
  for (const parte of ['Episodi', 'Con chi e rewatch', 'File', 'Altro']) await f.locator('summary').getByText(parte, { exact: true }).waitFor()
  assert.equal(await f.getByText('Link alla pagina').count(), 0)
  const siti = f.locator('.siti a')
  assert.deepEqual(await siti.evaluateAll((a) => a.map((x) => x.getAttribute('aria-label'))), ['Cerca su AnimeWorld', 'Cerca su AnimeUnity', 'Cerca su AnimeSaturn'])
  assert.ok(await siti.locator('img').evaluateAll((i) => i.every((x) => (x as HTMLImageElement).naturalWidth > 0)), 'icone dei siti non caricate')
  await foto('scheda')
  const guardaBasso = await f.locator('.guarda-riga .primario').evaluate((e) => e.getBoundingClientRect().bottom)
  assert.ok(guardaBasso <= schermo.viewport.height, 'per guardare bisogna scorrere')
  for (const x of await f.locator('details.pezzo > summary').all()) await x.click()
  await f.getByRole('button', { name: "Guarda l'episodio 3", exact: true }).waitFor()
  await foto('scheda-aperta')
  await f.locator('details.pezzo').last().scrollIntoViewIfNeeded()
  await f.evaluate((e) => e.scrollTo(0, 1e6))
  await foto('scheda-fondo')
  const [dentro, larga] = await f.evaluate((e) => [e.scrollWidth, e.clientWidth])
  assert.ok(dentro <= larga, `scheda aperta: scorre di lato (${dentro} su ${larga})`)
  await f.getByRole('button', { name: "Guarda l'episodio 3", exact: true }).click()
  await chiudiLettore()

  // Una serie lunga si apre già sul prossimo episodio.
  const lunga = db.prepare('SELECT id FROM visione WHERE anime_id = 8').get()!.id
  await p.goto(`${base}/?stato=tutti&apri=${lunga}`)
  await f.locator('summary').getByText('Episodi', { exact: true }).click()
  await p.waitForTimeout(300)
  const scarto = await f.locator('[data-prossimo]').evaluate((e) => e.getBoundingClientRect().top - e.closest('.scorrevole')!.getBoundingClientRect().top)
  assert.ok(Math.abs(scarto) < 4, `il prossimo episodio è a ${scarto} px dall'inizio dell'elenco`)

  // Quando il browser non basta il pulsante grande passa a VLC.
  await p.goto(`${base}/?stato=tutti&apri=5`)
  if (tel) await f.getByText(/Spostalo sul NAS per vederlo da qui/).waitFor()
  else {
    await f.locator('.guarda-riga .primario', { hasText: "Guarda l'episodio 2 in VLC" }).waitFor()
    await f.getByText(/Aprilo con VLC o spostalo sul NAS/).waitFor()
  }
  await foto('scheda-pc')
  await f.locator('.guarda-riga').getByRole('button', { name: 'Sposta sul NAS…' }).waitFor()

  // Altri video: stessa scheda.
  await p.goto(`${base}/?sezione=altri&stato=tutti&apri=7`)
  await f.locator('.guarda-riga .primario').waitFor()
  await foto('scheda-telefilm')

  // Filtri della lista: etichette da togliere, pannello sul telefono.
  await p.goto(`${base}/?stato=tutti`)
  if (tel) await p.getByRole('button', { name: /^Filtri/ }).click()
  await (tel ? f : p.locator('.barra-cerca .solo-pc')).getByLabel('Dove').selectOption('locale')
  if (tel) { await foto('filtri'); await f.getByRole('button', { name: 'Mostra 1 anime' }).click(); await f.waitFor({ state: 'detached' }) }
  await p.getByRole('status').getByText('1 anime', { exact: true }).waitFor()
  await foto('filtrata')
  await p.getByRole('button', { name: 'Togli il filtro In locale' }).click()
  await p.getByText('Accademia Nuvola').first().waitFor()
  await foto('lista')
  await piena(p, 'lista')
  // Un collegamento salvato con un filtro che non c'è più apre tutta la lista.
  await p.goto(`${base}/?stato=tutti&dove=web`)
  await p.getByText('Accademia Nuvola').first().waitFor()

  // Testata: sul telefono tre pulsanti, il resto nel Menu.
  const azioni = p.getByRole('navigation', { name: 'Azioni' })
  if (tel) {
    assert.equal(await azioni.getByRole('button').count(), 3)
    await azioni.getByRole('button', { name: 'Menu' }).click()
    await foto('menu')
    assert.deepEqual(await f.locator('.voci-menu button').allInnerTexts(), ['Amici', 'File', 'Stagioni', 'Statistiche', 'Impostazioni', 'Tema: automatico'])
    await f.getByRole('button', { name: 'Impostazioni' }).click()
  } else await azioni.getByRole('button', { name: 'Impostazioni' }).click()
  const imp = p.getByRole('dialog', { name: 'Impostazioni' })
  await imp.locator('summary').getByText('Confronta con AnimeWorld').waitFor()
  await foto('impostazioni')
  await imp.locator('summary').getByText('Confronta con AnimeWorld').click()
  await imp.getByRole('button', { name: 'Apri il confronto' }).click()
  await p.getByRole('dialog', { name: 'Confronta con AnimeWorld' }).waitFor()

  // Novità: l'indirizzo di un sito si corregge a mano, e uno sbagliato non passa.
  await p.goto(`${base}/?apri=novita`)
  await f.locator('summary').getByText('Siti controllati').click()
  const campo = f.getByLabel('Indirizzo di AnimeWorld')
  await campo.fill('www.altrosito.it')
  await f.getByRole('button', { name: 'Salva indirizzi' }).click()
  await f.getByText(/Scrivi l'indirizzo di AnimeWorld/).waitFor()
  await campo.fill('https://www.animeworld.so/')
  await f.getByRole('button', { name: 'Salva indirizzi' }).click()
  await f.getByText('Indirizzi salvati').waitFor()
  assert.equal(await campo.inputValue(), 'www.animeworld.so')
  await foto('siti')

  await p.goto(`${base}/?apri=file`)
  await f.getByRole('button', { name: 'Rileggi le cartelle' }).waitFor()
  await foto('file')
  assert.deepEqual(fuori, [], 'richieste uscite dal computer')
  // Il 400 dell'indirizzo sbagliato è voluto.
  assert.deepEqual(errori.filter((e) => !/status of 400/.test(e)), [])
})

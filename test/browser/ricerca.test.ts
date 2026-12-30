import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PC, TELEFONO, appDiProva, piena } from './aiuti.ts'

for (const [nome, schermo] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`ricerca e filtri da ${nome}`, async (t) => {
  const { finestra, entra, base, titolo, db } = await appDiProva(t)
  const nomi = ['Le cronache del vetro', 'Mare di lucciole', 'Quartiere sospeso', 'La cometa di Nori', 'Dodici lanterne', 'Il giardino elettrico', 'Radio Mezzanotte', 'Orso e Temporale', 'La biblioteca sommersa', 'Vento di rame', 'Sette passi a nord', 'Il custode dei gatti']
  nomi.forEach((n, i) => titolo(10 + i, n, { file: ['a mp4 1'], tipo: i % 4 === 3 ? 'film' : 'anime' }))
  db.exec(`UPDATE anime SET generi = '["Fantasy"]' WHERE id IN (10, 11, 14); UPDATE file SET visto_il = s.anime_id FROM file_singolo s WHERE s.percorso = file.percorso`)
  const { pagina: p, errori } = await finestra(schermo)
  const tel = nome === 'telefono'
  const foto = async (n: string) => { if (process.env.FOTO) { await p.waitForTimeout(300); await p.screenshot({ path: `${process.env.FOTO}/v-${tel ? 'tel' : 'pc'}-${n}.png` }) } }
  await entra(p, 'ospite')
  const campo = p.getByRole('searchbox')
  const query = () => decodeURIComponent(p.url().split('#')[1])
  const carte = p.locator('.griglia.catalogo > li')

  // Appena entrato: saluto breve e due righe piene.
  await p.getByText('Cerca un titolo o scegline uno').waitFor()
  await foto('nuovo')
  const righePiene = async () => {
    // Le righe si ricalcolano appena cambia la larghezza: a computer carico serve un attimo in più.
    await p.waitForFunction(() => { const u = [...document.querySelectorAll('.griglia.catalogo')].at(-1); return u && u.children.length % getComputedStyle(u).gridTemplateColumns.split(' ').length === 0 }, undefined, { timeout: 3000 }).catch(() => {})
    const [n, colonne] = await p.locator('.griglia.catalogo').last().evaluate((u) => [u.children.length, getComputedStyle(u).gridTemplateColumns.split(' ').length])
    assert.equal(n % colonne, 0, `${n} copertine su ${colonne} colonne`)
    assert.ok(n > 0)
  }
  await righePiene()
  if (!tel) for (const width of [800, 1000, 1600]) { await p.setViewportSize({ width, height: 800 }); await p.waitForTimeout(100); await righePiene(); await piena(p, `Home a ${width}`) }
  await p.setViewportSize(schermo.viewport)

  // Scrivendo in Home si passa al Catalogo: stesso campo, cursore al suo posto, una sola voce nella cronologia.
  await campo.evaluate((e) => { (window as unknown as { campo: Element }).campo = e })
  const voci = await p.evaluate(() => history.length)
  await campo.click()
  await p.keyboard.type('  LA ', { delay: 30 })
  await p.getByRole('heading', { name: 'Catalogo', exact: true }).waitFor()
  assert.ok(await campo.evaluate((e) => (window as unknown as { campo: Element }).campo === e && document.activeElement === e), 'il campo ha perso il cursore')
  await p.keyboard.type('com', { delay: 30 })
  await p.getByText('1 titolo', { exact: true }).waitFor()
  assert.equal(await campo.inputValue(), await p.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('q')))
  assert.match(await campo.inputValue(), /LA com$/)
  assert.equal(await p.evaluate(() => history.length), voci + 1)
  await p.goBack()
  await p.getByRole('heading', { name: /^Ciao/ }).waitFor()
  assert.equal(await campo.inputValue(), '')
  await p.goForward()
  await p.getByText('1 titolo', { exact: true }).waitFor()

  // Filtri: etichette da togliere, pannello sul telefono, tutto resta ricaricando e aprendo una scheda.
  await campo.fill('l')
  const filtri = async (fai: (dentro: ReturnType<typeof p.locator>) => Promise<unknown>) => {
    if (!tel) return void await fai(p.locator('.barra-cerca .solo-pc'))
    await p.getByRole('button', { name: /^Filtri/ }).click()
    const f = p.getByRole('dialog', { name: 'Filtri e ordine' })
    await fai(f)
    await foto('pannello')
    await f.getByRole('button', { name: /^Mostra/ }).click()
    await f.waitFor({ state: 'detached' })
  }
  await filtri(async (d) => { await d.getByLabel('Genere').selectOption('Fantasy'); await d.getByLabel('Ordina per').selectOption('titolo') })
  await p.getByText('3 titoli', { exact: true }).waitFor()
  await foto('catalogo')
  assert.deepEqual(await carte.locator('strong').allTextContents(), ['Dodici lanterne', 'Le cronache del vetro', 'Mare di lucciole'])
  await carte.first().locator('.apri').click()
  await p.locator('dialog[open]').waitFor()
  assert.match(query(), /^\/catalogo\/14\?q=l&genere=Fantasy&ordine=titolo$/)
  await p.goBack()
  await p.locator('dialog[open]').waitFor({ state: 'detached' })
  await p.reload()
  await p.getByText('3 titoli', { exact: true }).waitFor()
  assert.equal(await campo.inputValue(), 'l')

  // Nessun risultato per colpa dei filtri: si dice, e si esce con un clic.
  await campo.fill('volpi')
  await p.getByText('Nessun titolo per “volpi” con questi filtri.').waitFor()
  await foto('nessuno')
  await p.getByRole('button', { name: 'Cerca senza filtri (1)' }).click()
  await p.getByText('Il treno delle volpi').waitFor()
  assert.match(query(), /^\/catalogo\?q=volpi&ordine=titolo$/)
  await campo.fill('zzz')
  await p.getByRole('button', { name: 'Cancella la ricerca' }).click()
  await p.getByRole('button', { name: 'Film', exact: true }).click()
  await p.getByText('4 titoli', { exact: true }).waitFor()
  await piena(p, 'catalogo')

  // La mia lista: stessi comandi, conteggi che seguono la ricerca, titolo trovato in un altro elenco.
  await p.evaluate(async () => {
    const manda = (m: string, u: string, b: object) => fetch(`/api/ospite${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
    for (const id of [1, 2, 10, 11, 12]) await manda('POST', '/lista', { id })
    await manda('PATCH', '/lista/1', { stato: 'in_corso' }); await manda('PATCH', '/lista/11', { stato: 'completato', voto: 6 }); await manda('PATCH', '/lista/12', { stato: 'completato', voto: 9 })
  })
  await p.goto(`${base}/#/lista`)
  await p.reload()
  const stati = async () => (await p.getByRole('group', { name: 'Stato' }).getByRole('button').allInnerTexts()).map((s) => s.replace(/\s+/g, ' '))
  await p.getByRole('button', { name: /^Completati/ }).click()
  await filtri((d) => d.getByLabel('Ordina per').selectOption('voto'))
  assert.deepEqual(await p.locator('.lista strong:first-child').allTextContents().then((l) => l.filter((x) => nomi.includes(x))), ['Quartiere sospeso', 'Mare di lucciole'])
  await foto('lista')
  await campo.fill('volpi')
  await p.getByText('Niente in "Completati", ma c\'è in un altro elenco:').waitFor()
  assert.deepEqual(await stati(), ['In corso 1', 'Completati 0', 'In pausa 0', 'Droppati 0', 'Da guardare 0'])
  await foto('altrove')
  await p.getByRole('button', { name: 'In corso (1)' }).click()
  await p.locator('.lista').getByText('Il treno delle volpi').waitFor()
  assert.match(query(), /stato=in_corso/)
  await p.reload()
  await p.locator('.lista').getByText('Il treno delle volpi').waitFor()
  await piena(p, 'lista')

  // Il menu riporta alla ricerca di prima; «Vedi tutti» dalla Home apre l'elenco pulito.
  await p.locator('nav:visible').getByRole('link', { name: 'Home' }).click()
  await p.getByRole('heading', { name: 'Da guardare' }).waitFor()
  await foto('home')
  await p.locator('nav:visible').getByRole('link', { name: 'La mia lista' }).click()
  await p.locator('.lista').getByText('Il treno delle volpi').waitFor()
  assert.equal(await campo.inputValue(), 'volpi')
  await p.goBack()
  await p.locator('.capo-o', { hasText: 'Da guardare' }).getByRole('link').click()
  await p.locator('.lista').getByText('Accademia Nuvola').waitFor()
  assert.equal(await campo.inputValue(), '')
  assert.deepEqual(errori, [])
})

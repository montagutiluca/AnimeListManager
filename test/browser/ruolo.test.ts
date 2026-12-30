import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appDiProva } from './aiuti.ts'

test('chi altera la pagina resta ospite', async (t) => {
  const { finestra, entra, base, admin } = await appDiProva(t)
  void admin
  const { contesto, pagina: p } = await finestra()
  await entra(p, 'ospite')
  const profilo = p.getByRole('link', { name: 'Il tuo profilo, Debug' })
  /** Ciò che ottiene davvero uno script nella pagina. */
  const chiede = () => p.evaluate(async () => {
    const r = async (m: string, u: string, b?: object) => (await fetch(`/api${u}`, { method: m, headers: b && { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) })).status
    return [await r('GET', '/lista'), await r('GET', '/anime/1'), await r('GET', '/file?q=a'), await r('GET', '/ospiti'), await r('PATCH', '/visioni/1', { note: 'x' }), await r('DELETE', '/visioni/1'), await r('POST', '/ospiti/1/invito'), await r('GET', '/ospite/io')]
  })
  const RIFIUTI = [403, 403, 403, 403, 403, 403, 403, 200]
  assert.deepEqual(await chiede(), RIFIUTI)

  await p.evaluate(() => { localStorage.setItem('ultimo-accesso', 'admin'); localStorage.setItem('ruolo', 'admin') })
  for (const dove of ['/', '/?come=ospite', '/?come=admin', '/#admin', '/?apri=impostazioni']) {
    await p.goto('about:blank')
    await p.goto(base + dove)
    await profilo.waitFor()
    assert.equal(await p.getByRole('navigation', { name: 'Azioni' }).count(), 0, dove)
    assert.deepEqual(await chiede(), RIFIUTI, dove)
  }
  // Il cookie non si legge dalla pagina, e scriverne un altro accanto non serve.
  assert.equal(await p.evaluate(() => { document.cookie = 'ruolo=admin'; return document.cookie.includes('alm=') }), false)
  assert.deepEqual(await chiede(), RIFIUTI)

  // Risposta di /api/accesso alterata: compare l'app dell'amministratore, ma vuota e senza comandi.
  await p.route('**/api/accesso', async (r) => { const v = await r.fetch(); await r.fulfill({ response: v, json: { ...await v.json(), ruolo: 'admin' } }) })
  const negate: number[] = []
  p.on('response', (r) => { if (r.url().endsWith('/api/lista')) negate.push(r.status()) })
  await p.goto(`${base}/?stato=tutti`)
  await p.getByRole('navigation', { name: 'Azioni' }).waitFor()
  await p.waitForLoadState('networkidle')
  assert.ok(negate.length > 0 && negate.every((c) => c === 403), `lista: ${negate}`)
  assert.doesNotMatch(await p.locator('body').innerText(), /treno delle volpi|nota segreta/)
  assert.deepEqual(await chiede(), RIFIUTI)

  // Cookie inventato: si torna alla porta.
  await p.unroute('**/api/accesso')
  await contesto.clearCookies()
  await contesto.addCookies([{ name: 'alm', value: 'admin', url: base }])
  await p.goto(`${base}/`)
  await p.getByText('Chi sta entrando?').waitFor()
})

test('bloccato mentre usa l\'app, l\'ospite torna alla porta e il vecchio cookie non vale', async (t) => {
  const { finestra, entra, base } = await appDiProva(t)
  const [ospite, capo] = [await finestra(), await finestra()]
  await entra(ospite.pagina, 'ospite')
  await entra(capo.pagina, 'admin')
  const cookie = await ospite.contesto.cookies()
  assert.ok(cookie.every((c) => c.name !== 'alm' || (c.httpOnly && c.sameSite === 'Lax')))
  assert.equal(await capo.pagina.evaluate(async () => (await fetch('/api/ospiti/1/blocco', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"bloccato":true}' })).status), 200)
  await ospite.pagina.goto(`${base}/#/lista`)
  await ospite.pagina.reload()
  await ospite.pagina.getByText('Chi sta entrando?').waitFor()
  const nuova = await finestra()
  await nuova.contesto.addCookies(cookie)
  await nuova.pagina.goto(`${base}/`)
  await nuova.pagina.getByText('Chi sta entrando?').waitFor()
})

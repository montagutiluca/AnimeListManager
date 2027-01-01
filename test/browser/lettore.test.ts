import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PC, TELEFONO, appDiProva } from './aiuti.ts'

/** [larghezza, altezza]: finestre larghe, dove il video è limitato dall'altezza, e una quasi quadrata. */
const FINESTRE = { PC: [[3440, 1271], [1920, 950], [1280, 800], [1100, 1000], [900, 420]], telefono: [[375, 812], [812, 375]] }

for (const [nome, opzioni] of [['PC', PC], ['telefono', TELEFONO]] as const) test(`il video sta tutto nel suo riquadro da ${nome}`, async (t) => {
  const { finestra, entra } = await appDiProva(t)
  const { pagina: p, errori } = await finestra(opzioni)
  await entra(p, 'admin')
  await p.getByRole('button', { name: /^(Guarda|Riprendi) .*Il treno delle volpi/ }).first().click()
  await p.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 1)
  const misura = () => p.evaluate(() => {
    const r = (s: string) => { const { top, bottom, width, height } = document.querySelector(s)!.getBoundingClientRect(); return { top, bottom, width, height } }
    const d = document.querySelector('dialog.lettore')!
    return { video: r('.schermo video'), riquadro: r('.schermo'), barra: r('.barra-video'), scorre: d.scrollHeight - d.clientHeight, largo: d.scrollWidth - d.clientWidth }
  })
  for (const [width, height] of FINESTRE[nome]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(200)
    const m = await misura(), dove = `${width}x${height} ${JSON.stringify(m)}`
    if (process.env.FOTO) await p.screenshot({ path: `${process.env.FOTO}/let-${width}x${height}.png` })
    assert.ok(Math.abs(m.video.height - m.riquadro.height) < 1 && Math.abs(m.video.top - m.riquadro.top) < 1, `tagliato: ${dove}`)
    assert.ok(Math.abs(m.barra.bottom - m.riquadro.bottom) < 1, `comandi fuori posto: ${dove}`)
    // Mai più alto di quanto serve a un video 16:9, mai più della finestra, mai ridotto a una striscia.
    assert.ok(m.riquadro.height <= width * 9 / 16 + 1 && m.riquadro.height <= height + 1 && m.riquadro.height >= Math.min(width * 9 / 16, height / 2) - 1, `altezza: ${dove}`)
    assert.ok(m.largo <= 0, `scorre di lato: ${dove}`)
    if (height >= 800) assert.ok(m.scorre <= 0, `non sta nella finestra: ${dove}`)
  }
  if (nome === 'PC') {
    await p.setViewportSize({ width: 3440, height: 1271 })
    await p.keyboard.press('f')
    await p.locator('.schermo.intero').waitFor()
    await p.waitForTimeout(300)
    const { video, riquadro } = await misura(), alta = await p.evaluate(() => innerHeight)
    assert.deepEqual([video.top, video.height, riquadro.height], [0, alta, alta])
  }
  assert.deepEqual(errori, [])
})

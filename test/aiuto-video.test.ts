import { test } from 'node:test'
import assert from 'node:assert/strict'
import { senzaImmagini } from '../web/aiutoVideo.ts'

test('immagini che non si vedono: a chi è già su Chrome si dice che cosa attivare, non di usare Chrome', () => {
  const t = senzaImmagini({ hevc: false, telefono: false, vlc: false })
  assert.match(t, /HEVC/)
  assert.match(t, /accelerazione grafica/)
  assert.doesNotMatch(t, /Prova con Chrome/)
})

test('sul telefono niente impostazioni del computer; con VLC a disposizione lo si propone', () => {
  assert.doesNotMatch(senzaImmagini({ hevc: false, telefono: true, vlc: false }), /accelerazione|computer non/)
  assert.match(senzaImmagini({ hevc: false, telefono: false, vlc: true }), /VLC/)
})

test('se il browser dichiara di leggere HEVC non si dà la colpa a quello', () => {
  assert.doesNotMatch(senzaImmagini({ hevc: true, telefono: false, vlc: false }), /HEVC/)
})

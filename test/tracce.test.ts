import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accendi, attuale, conAudio, conSottotitoli, conVolume, vociAudio, vociSottotitoli, type Tracce } from '../web/tracce.ts'

const a = (indice: number, lingua: string, x = {}) => ({ indice, lingua, canali: 2, commento: false, web: true, ...x })
const s = (indice: number, lingua: string, x = {}) => ({ indice, lingua, cartelli: false, commento: false, testo: true, ...x })
const DUE: Tracce = {
  audio: [a(0, 'jpn', { web: false }), a(1, 'jpn'), a(2, 'ita'), a(3, 'fre', { web: false })],
  sottotitoli: [s(0, 'ita', { cartelli: true }), s(1, 'ita'), s(2, 'eng', { testo: false }), s(3, 'ita')],
}

test('audio: una voce per lingua, quella che il browser legge; le altre si vedono ma non si scelgono', () => {
  assert.deepEqual(vociAudio(DUE).map((v) => [v.valore, v.indice, v.nome, v.no ?? '']), [['jpn', 1, 'Giapponese', ''], ['ita', 2, 'Italiano', ''], ['fre', 3, 'Francese', 'non ascoltabile nel browser']])
  assert.deepEqual(vociAudio({ audio: [a(0, 'it'), a(1, 'ita', { commento: true }), a(2, 'und')], sottotitoli: [] }).map((v) => v.nome), ['Italiano', 'Italiano, commento', 'Lingua non indicata'])
})

test('sottotitoli: cartelli distinti, doppioni numerati, immagini non selezionabili', () => {
  assert.deepEqual(vociSottotitoli(DUE).map((v) => [v.valore, v.nome, v.no ?? '']), [
    ['ita:cartelli', 'Italiano, solo cartelli', ''], ['ita', 'Italiano', ''], ['eng', 'Inglese', 'sono immagini: non nel browser'], ['ita:2', 'Italiano 2', '']])
})

test('senza scelte: il primo audio leggibile, e i cartelli solo se si ascolta in italiano', () => {
  assert.deepEqual([attuale(DUE, {}).audio?.indice, attuale(DUE, {}).sottotitoli], [1, null])
  const ita = attuale(DUE, { audio: 'ita' })
  assert.deepEqual([ita.audio?.indice, ita.sottotitoli?.valore], [2, 'ita:cartelli'])
  // Cartelli senza lingua dichiarata: in un file con l'audio italiano sono quelli.
  assert.equal(attuale({ audio: [a(0, 'ita')], sottotitoli: [s(0, 'und', { cartelli: true })] }, {}).sottotitoli?.indice, 0)
  assert.equal(attuale({ audio: [a(0, 'ita')], sottotitoli: [s(0, 'eng', { cartelli: true }), s(1, 'ita')] }, {}).sottotitoli, null)
  assert.deepEqual(attuale(undefined, { audio: 'ita' }), { audio: null, sottotitoli: null })
})

test('le scelte valgono per la lingua che si ascolta', () => {
  let p = conAudio({}, 'jpn')
  p = conSottotitoli(DUE, p, 'ita')
  assert.equal(attuale(DUE, p).sottotitoli?.indice, 1)
  assert.equal(attuale(DUE, conAudio(p, 'ita')).sottotitoli?.valore, 'ita:cartelli')
  assert.equal(attuale(DUE, conSottotitoli(DUE, conAudio(p, 'ita'), 'no')).sottotitoli, null)
  // Un episodio senza quella traccia non perde la scelta e non si blocca.
  const altro: Tracce = { audio: [a(0, 'ita')], sottotitoli: [] }
  assert.deepEqual([attuale(altro, p).audio?.valore, attuale(altro, p).sottotitoli], ['ita', null])
})

test('il pulsante dei sottotitoli accende quelli più utili', () => {
  assert.equal(accendi(DUE), 'ita')
  assert.equal(accendi({ audio: [], sottotitoli: [s(0, 'eng'), s(1, 'ita', { cartelli: true })] }), 'eng')
  assert.equal(accendi({ audio: [], sottotitoli: [s(0, 'ita', { testo: false })] }), null)
})

test('volume: si ricorda quando cambia; togliere l\'audio non cancella quello scelto', () => {
  assert.deepEqual(conVolume({ velocita: 1.25 }, 0.15000000000000002, false), { velocita: 1.25, volume: 0.15 })
  assert.deepEqual(conVolume({ volume: 0.2 }, 1, false), { volume: 1 })
  assert.equal(conVolume({ volume: 0.2 }, 0.2, false), null)
  assert.equal(conVolume({}, 1, false), null)
  assert.equal(conVolume({ volume: 0.2 }, 0, true), null)
  assert.equal(conVolume({ volume: 0.2 }, 0.5, true), null)
})

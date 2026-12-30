import { test } from 'node:test'
import assert from 'node:assert/strict'
import { successivo } from '../web/dopo.ts'

const uno = (episodio: number, fino = episodio, web = true) => ({ episodio, fino, web })
const file = [uno(23), uno(24), uno(25), uno(26)]
const serie = { episodi: 26, usciti: 26 }
const breve = (s: ReturnType<typeof successivo>) => [s.episodio, s.file?.episodio ?? null, s.perche]

test('se il file c\'è si apre, che l\'episodio sia nuovo o già visto', () => {
  assert.deepEqual(breve(successivo(file, uno(24), serie)), [25, 25, null])
  assert.deepEqual(breve(successivo(file, uno(25), serie)), [26, 26, null])
})

test('ultimo episodio', () => {
  assert.deepEqual(breve(successivo(file, uno(26), serie)), [27, null, 'ultimo'])
  // Il totale può non essere ancora annunciato: allora non si può dire che sia l'ultimo.
  assert.deepEqual(breve(successivo(file, uno(26), { episodi: null, usciti: null })), [27, null, 'assente'])
})

test('non ancora uscito, oppure uscito ma senza file', () => {
  assert.deepEqual(breve(successivo([uno(11)], uno(11), { episodi: 12, usciti: 11 })), [12, null, 'non_uscito'])
  assert.deepEqual(breve(successivo([uno(11)], uno(11), { episodi: 12, usciti: 12 })), [12, null, 'assente'])
  assert.deepEqual(breve(successivo([uno(11)], uno(11), { episodi: 12, usciti: null })), [12, null, 'assente'])
  assert.deepEqual(breve(successivo([uno(1), uno(3)], uno(1), { episodi: 3, usciti: 3 })), [2, null, 'assente'])
})

test('il file conta più del calendario, che può essere in ritardo', () => {
  assert.deepEqual(breve(successivo([uno(11), uno(12)], uno(11), { episodi: 12, usciti: 11 })), [12, 12, null])
  assert.deepEqual(breve(successivo([uno(12), uno(13)], uno(12), { episodi: 12, usciti: 12 })), [13, 13, null])
})

test('solo sul PC, oppure in un formato che il browser non apre', () => {
  assert.deepEqual(breve(successivo([uno(1)], uno(1), { ...serie, pc: [1, 2] })), [2, null, 'pc'])
  assert.deepEqual(breve(successivo([uno(1), uno(2, 2, false)], uno(1), { ...serie, pc: [2] })), [2, null, 'formato'])
})

test('finché i file non si conoscono non si inventa un motivo', () => {
  assert.deepEqual(breve(successivo('cerco', uno(24), serie)), [25, null, 'cerco'])
  assert.deepEqual(breve(successivo('ignoto', uno(24), serie)), [25, null, 'ignoto'])
  // Dopo l'ultimo non c'è niente da cercare.
  assert.deepEqual(breve(successivo('ignoto', uno(26), serie)), [27, null, 'ultimo'])
})

test('un file con più episodi si salta per intero, da qualunque suo episodio si parta', () => {
  const doppi = [uno(1), uno(2, 3), uno(3, 3), uno(4)]
  // Aperto dal secondo pezzo o dal primo, senza sapere che il file va oltre.
  assert.deepEqual(breve(successivo(doppi, uno(2), { episodi: 4, usciti: 4 })), [4, 4, null])
  assert.deepEqual(breve(successivo(doppi, uno(2, 3), { episodi: 4, usciti: 4 })), [4, 4, null])
  assert.equal(successivo(doppi, uno(1), { episodi: 4, usciti: 4 }).file?.fino, 3)
})

test('dopo un riepilogo o uno speciale si riprende dall\'episodio seguente', () => {
  assert.deepEqual(breve(successivo(file, uno(23.5), serie)), [24, 24, null])
})

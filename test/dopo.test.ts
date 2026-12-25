import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dopo } from '../web/dopo.ts'

const file = [{ episodio: 23, fino: 23 }, { episodio: 24, fino: 24 }, { episodio: 25, fino: 25 }, { episodio: 26, fino: 26 }]
const uno = (episodio: number, fino = episodio) => ({ episodio, fino })

test('riguardando un episodio già visto si propone quello dopo, anche se la lista è più avanti', () => {
  assert.equal(dopo(file, uno(24), { stato: 'in_corso', episodio: 25 })?.episodio, 25)
  assert.equal(dopo(file, uno(24), { stato: 'completato', episodio: 26 })?.episodio, 25)
  assert.equal(dopo(file, uno(25), { stato: 'in_corso', episodio: 25 })?.episodio, 26)
})

test('l\'episodio che fa avanzare la lista deve prima risultare visto', () => {
  assert.equal(dopo(file, uno(26), { stato: 'in_corso', episodio: 25 }), null)
  assert.equal(dopo(file, uno(24), { stato: 'in_corso', episodio: 23 }), null)
  assert.equal(dopo(file, uno(24), { stato: 'in_corso', episodio: 24 })?.episodio, 25)
})

test('niente da proporre: ultimo episodio, un buco nei file, speciali', () => {
  assert.equal(dopo(file, uno(26), { stato: 'completato', episodio: 26 }), null)
  assert.equal(dopo([uno(1), uno(3)], uno(1), { stato: 'completato', episodio: 3 }), null)
  assert.equal(dopo(file, uno(23.5), { stato: 'completato', episodio: 26 }), null)
})

test('un file con più episodi si salta per intero, da qualunque suo episodio si parta', () => {
  // Compare una volta per ogni episodio che contiene.
  const doppi = [uno(1), { episodio: 2, da: 2, fino: 3 }, { episodio: 3, da: 2, fino: 3 }, uno(4)]
  assert.equal(dopo(doppi, uno(2), { stato: 'completato', episodio: 4 })?.episodio, 4)
  assert.deepEqual(dopo(doppi, uno(1), { stato: 'completato', episodio: 4 }), { episodio: 2, da: 2, fino: 3 })
})

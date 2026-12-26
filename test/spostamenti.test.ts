import { test } from 'node:test'
import assert from 'node:assert/strict'
import { perSerie, riassunto } from '../web/spostamenti.ts'
import type { SpostamentoSerie } from '../web/api.ts'

const riga = (id: number, animeId: number, m: Partial<SpostamentoSerie> = {}): SpostamentoSerie => ({
  id, animeId, titolo: `Serie ${animeId}`, episodio: id, fase: 'attesa', fermo: false, inCorso: false, dal: 0, errore: null, nome: null, dove: null, annullabile: false, ...m,
})

test('spostamenti: una voce per serie, prima quella in corso, poi le ferme, le code e le finite', () => {
  const s = perSerie([
    riga(1, 1, { fase: 'fatto' }), riga(2, 2), riga(3, 3, { fermo: true, errore: 'Spazio esaurito' }), riga(5, 4, { inCorso: true }), riga(4, 4, { fase: 'fatto' }), riga(6, 4),
  ])
  assert.deepEqual(s.map((x) => [x.titolo, x.finiti, x.totale]), [['Serie 4', 1, 3], ['Serie 3', 0, 1], ['Serie 2', 0, 1], ['Serie 1', 1, 1]])
  assert.deepEqual(s[0].righe.map((r) => r.episodio), [4, 5, 6])
  assert.equal(s[0].inCorso?.episodio, 5)
  assert.equal(s[1].fermi, 1)
})

test('spostamenti: il riassunto conta in corso, in attesa, fermi e finiti', () => {
  assert.equal(riassunto([]), 'Nessuno spostamento in corso')
  assert.equal(riassunto([riga(1, 1, { inCorso: true }), riga(2, 1), riga(3, 1), riga(4, 1, { fermo: true }), riga(5, 1, { fase: 'fatto' })]), '1 in corso, 2 in attesa, 1 fermo, 1 finito')
  assert.equal(riassunto([riga(1, 1, { fase: 'fatto' }), riga(2, 1, { fase: 'fatto' })]), '2 finiti')
})

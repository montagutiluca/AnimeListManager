import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { DatiScheda } from '../web/api.ts'
import { fileEpisodio, percheNo, puoInVlc, unFile } from '../web/guarda.ts'

const serie = { titolo: 'Prova', tipo: 'anime' as const, formato: 'TV', episodi: 12, anno: 2020, copertina: null }
const film = { ...serie, tipo: 'film' as const, formato: 'MOVIE', episodi: 1 }

test('episodio in due posti: nel browser si apre la copia sul NAS, in VLC la prima', () => {
  const scheda = { file: [{ id: 1, luogo: 'locale', episodio: 5, nome: 'a.mp4' }, { id: 2, luogo: 'archivio', episodio: 5, nome: 'a.avi' }, { id: 3, luogo: 'archivio', episodio: 5, nome: 'a.mkv' }],
    sulNas: [{ numero: 5, fino: 5, web: true, file: 3 }] } as unknown as DatiScheda
  assert.deepEqual(fileEpisodio(scheda, 5), { id: 1, luogo: 'locale', nas: 3, web: true })
  assert.equal(fileEpisodio(scheda, 6), null)
  assert.deepEqual(fileEpisodio({ ...scheda, file: scheda.file.slice(0, 1), sulNas: [] }, 5), { id: 1, luogo: 'locale', nas: null, web: false })
})

test('si dice perché il browser non basta', () => {
  assert.equal(percheNo(serie, { id: 1, luogo: 'archivio', nas: 1, web: true }, 5), null)
  assert.equal(percheNo(serie, { id: 1, luogo: 'archivio', nas: 1 }, 5), null)
  assert.match(percheNo(serie, { id: 1, luogo: 'locale', nas: null }, 5)!, /^L'episodio 5 è solo sul PC di casa/)
  assert.match(percheNo(film, unFile({ id: 1, luogo: 'archivio', nome: 'x.AVI' }), 1)!, /^Il film è in un formato/)
})

test('VLC: da telefono e portatile solo i file del NAS', () => {
  const pc = unFile({ id: 1, luogo: 'locale', nome: 'x.mp4' })
  assert.deepEqual([puoInVlc(pc, 'vlc'), puoInVlc(pc, null), puoInVlc(pc, 'qui')], [true, true, false])
  assert.equal(puoInVlc(unFile({ id: 1, luogo: 'archivio', nome: 'x.mp4' }), 'qui'), true)
})

import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { leggiLista } from '../server/lista.ts'
import { casa } from './aiuti-ospiti.ts'

function prepara(t: TestContext) {
  const c = casa(t)
  c.titolo(1, 'Alfa', { file: ['a mkv 1', 'a avi 2', 'a mkv 3'] })
  c.titolo(2, 'Beta', { tipo: 'film', formato: 'MOVIE', episodi: 1, file: ['a mkv 1'] })
  c.titolo(3, 'Gamma', { file: ['l mkv 1'] })
  type Chi = typeof c.giulia
  const lista = async (chi: Chi) => (await chi('GET', '/ospite/lista')).dati.titoli as { id: number; titolo: string; disponibile: boolean; web: boolean; mia: Record<string, unknown> }[]
  const mia = async (chi: Chi, id = 1) => (await lista(chi)).find((x) => x.id === id)?.mia
  const sua = async (chi: Chi, id = 1) => { const m = await mia(chi, id); return m && [m.stato, m.episodio, m.voto, m.note] }
  return { ...c, lista, mia, sua }
}

test('un ospite aggiunge alla sua lista un titolo del catalogo', async (t) => {
  const { giulia, lista } = prepara(t)
  assert.deepEqual(await lista(giulia), [])
  const r = await giulia('POST', '/ospite/lista', { id: 1 })
  assert.equal(r.codice, 200)
  const [x] = await lista(giulia)
  assert.deepEqual([x.titolo, x.disponibile, x.web], ['Alfa', true, true])
  assert.deepEqual(x.mia, { stato: 'da_guardare', episodio: 0, voto: null, note: '', iniziata_il: null, finita_il: null, vista_il: null, ripresa: null, prossimo: { episodio: 1, fino: 1, web: true, avviso: null } })
  assert.deepEqual((await giulia('GET', '/ospite/titoli/1')).dati.mia, x.mia)
})

test('un titolo fuori dal catalogo non si aggiunge', async (t) => {
  const { giulia, lista } = prepara(t)
  assert.deepEqual([(await giulia('POST', '/ospite/lista', { id: 3 })).codice, (await giulia('POST', '/ospite/lista', { id: 999 })).codice], [404, 404])
  assert.deepEqual(await lista(giulia), [])
})

test('due ospiti hanno liste, voti e note separati', async (t) => {
  const { giulia, marco, sua } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  assert.equal(await sua(marco), undefined)
  assert.equal((await marco('PATCH', '/ospite/lista/1', { voto: 1 })).codice, 404)
  await marco('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { stato: 'in_corso', episodio: 2, voto: 9, note: 'di Giulia' })
  await marco('PATCH', '/ospite/lista/1', { voto: 4 })
  assert.deepEqual([await sua(giulia), await sua(marco)], [['in_corso', 2, 9, 'di Giulia'], ['da_guardare', 0, 4, '']])
  assert.doesNotMatch((await marco('GET', '/ospite/lista')).testo, /Giulia|segreta/)
  assert.doesNotMatch((await marco('GET', '/ospite/titoli/1')).testo, /Giulia|segreta/)
})

test('la lista di un ospite non tocca quella dell\'amministratore', async (t) => {
  const { giulia, admin, db } = prepara(t)
  const prima = JSON.stringify([leggiLista(db), (await admin('GET', '/statistiche')).dati])
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { episodio: 3, voto: 10, note: 'privata' })
  assert.equal(JSON.stringify([leggiLista(db), (await admin('GET', '/statistiche')).dati]), prima)
  assert.doesNotMatch((await admin('GET', '/lista')).testo + (await admin('GET', '/anime/1')).testo, /privata/)
})

test('stati ed episodi seguono le stesse regole della lista dell\'amministratore', async (t) => {
  const { giulia, sua, mia } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  const dopo = async (m: object) => { const { codice } = await giulia('PATCH', '/ospite/lista/1', m); return codice === 200 ? (await sua(giulia))!.slice(0, 2) : codice }
  assert.deepEqual(await dopo({ episodio: 1 }), ['in_corso', 1])
  assert.equal((await mia(giulia))!.finita_il, null)
  assert.deepEqual(await dopo({ episodio: 3 }), ['completato', 3])
  assert.equal(typeof (await mia(giulia))!.finita_il, 'number')
  assert.equal((await mia(giulia))!.prossimo, null)
  assert.deepEqual(await dopo({ episodio: 2 }), ['in_corso', 2])
  assert.deepEqual(await dopo({ stato: 'completato' }), ['completato', 3])
  assert.equal(await dopo({ episodio: 4 }), 400)
  assert.deepEqual([await dopo({ voto: 0 }), await dopo({ voto: 11 }), await dopo({ stato: 'altro' }), await dopo({ note: 'x'.repeat(5001) })], [400, 400, 400, 400])
})

test('il voto si toglie e le note si svuotano', async (t) => {
  const { giulia, sua } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 2 })
  await giulia('PATCH', '/ospite/lista/2', { voto: 8, note: 'bello' })
  await giulia('PATCH', '/ospite/lista/2', { voto: null, note: '' })
  assert.deepEqual(await sua(giulia, 2), ['da_guardare', 0, null, ''])
})

test('annullare rimette stato, episodio e date di prima', async (t) => {
  const { giulia, mia, db } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  const { stato, episodio, iniziata_il, finita_il, vista_il } = (await mia(giulia))!
  await giulia('PATCH', '/ospite/lista/1', { episodio: 2 })
  const diario = () => db.prepare('SELECT da, a, origine FROM ospite_visto').all().map((r) => ({ ...r }))
  assert.deepEqual(diario(), [{ da: 1, a: 2, origine: 'sua' }])
  assert.equal((await giulia('PUT', '/ospite/lista/1/posizione', { stato, episodio, iniziata_il, finita_il, vista_il })).codice, 200)
  const m = (await mia(giulia))!
  assert.deepEqual([m.stato, m.episodio, m.iniziata_il, m.vista_il], ['da_guardare', 0, null, null])
  assert.deepEqual(diario(), [])
})

test('un titolo sparito dal NAS resta nella lista con voto e note', async (t) => {
  const { giulia, lista, db } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { episodio: 1, voto: 9, note: 'resta' })
  db.exec("DELETE FROM file WHERE nome = 'Alfa'")
  const [x] = await lista(giulia)
  assert.deepEqual([x.disponibile, x.web, x.mia.episodio, x.mia.voto, x.mia.note, x.mia.prossimo], [false, false, 1, 9, 'resta', null])
  const s = (await giulia('GET', '/ospite/titoli/1')).dati
  assert.deepEqual([s.disponibile, s.presenti, s.mia.note], [false, [], 'resta'])
  assert.equal((await giulia('PATCH', '/ospite/lista/1', { voto: 7 })).codice, 200)
})

test('un titolo nascosto dopo averlo aggiunto non ha più episodi da guardare', async (t) => {
  const { giulia, admin, lista } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await admin('PUT', '/anime/1/visibile', { visibile: false })
  const [x] = await lista(giulia)
  assert.deepEqual([x.disponibile, x.mia.prossimo], [false, null])
})

test('chi toglie un titolo dalla lista lo ritrova com\'era se lo aggiunge di nuovo', async (t) => {
  const { giulia, lista, sua } = prepara(t)
  await giulia('POST', '/ospite/lista', { id: 1 })
  await giulia('PATCH', '/ospite/lista/1', { episodio: 1, voto: 9 })
  assert.equal((await giulia('DELETE', '/ospite/lista/1')).codice, 200)
  assert.deepEqual(await lista(giulia), [])
  assert.equal((await giulia('GET', '/ospite/titoli/1')).dati.mia, null)
  assert.equal((await giulia('PATCH', '/ospite/lista/1', { voto: 2 })).codice, 404)
  await giulia('POST', '/ospite/lista', { id: 1 })
  assert.deepEqual(await sua(giulia), ['in_corso', 1, 9, ''])
})

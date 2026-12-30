import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIBERI, attivi, leggiDove, ordina, passa, scriviDove, type Cercabile, type Filtri } from '../web/filtri.ts'

const t = (o: Partial<Cercabile> = {}): Cercabile => ({ titolo: 'Perché no?', romaji: 'Naze', inglese: 'Why Not', tipo: 'anime', generi: ['Azione'], lingue: ['ita'], web: true, anno: 2020, ...o })
const con = (f: Partial<Filtri>) => ({ ...LIBERI, ...f })

test('si cerca in italiano, inglese e romaji, senza badare ad accenti, maiuscole e spazi attorno', () => {
  for (const q of ['perche', 'PERCHÉ', ' naze ', 'why n']) assert.ok(passa(t(), con({ q })), q)
  assert.ok(!passa(t(), con({ q: 'altro' })))
  assert.ok(passa(t({ romaji: null, inglese: null }), con({ q: '   ' })))
})

test('i filtri si sommano', () => {
  assert.ok(passa(t(), con({ tipo: 'anime', genere: 'Azione', lingua: 'ita', soloWeb: true })))
  for (const f of [{ tipo: 'film' }, { genere: 'Commedia' }, { lingua: 'sub' }] as Partial<Filtri>[]) assert.ok(!passa(t(), con(f)), JSON.stringify(f))
  assert.ok(!passa(t({ web: false }), con({ soloWeb: true })))
  assert.ok(!passa(t({ lingue: undefined }), con({ lingua: 'ita' })))
})

test('ordini: come arrivano, titolo con i numeri giusti, anno e voto con i mancanti in fondo', () => {
  const l = [{ ...t({ titolo: 'Zeta 10', anno: null }), voto: null }, { ...t({ titolo: 'Zeta 2', anno: 2001 }), voto: 6 }, { ...t({ titolo: 'Alfa', anno: 2010 }), voto: 9 }]
  const nomi = (o: Filtri['ordine']) => ordina(l, o, (x) => x.voto).map((x) => x.titolo)
  assert.deepEqual(nomi(''), ['Zeta 10', 'Zeta 2', 'Alfa'])
  assert.deepEqual(nomi('titolo'), ['Alfa', 'Zeta 2', 'Zeta 10'])
  assert.deepEqual(nomi('anno'), ['Alfa', 'Zeta 2', 'Zeta 10'])
  assert.deepEqual(nomi('voto'), ['Alfa', 'Zeta 2', 'Zeta 10'])
  assert.equal(l[0].titolo, 'Zeta 10', 'l\'elenco di partenza non cambia')
})

test('pagina, titolo aperto, filtri e stato fanno andata e ritorno nell\'indirizzo', () => {
  for (const d of [
    { pagina: 'home', titolo: null, filtri: LIBERI, stato: null },
    { pagina: 'catalogo', titolo: 12, filtri: con({ q: 'a&b=c #1? è/ü', tipo: 'film', genere: 'Sci-Fi & altro', lingua: 'ita', ordine: 'anno', soloWeb: true }), stato: null },
    { pagina: 'lista', titolo: null, filtri: con({ q: 'x', ordine: 'voto' }), stato: 'da_guardare' },
  ] as const) assert.deepEqual(leggiDove(scriviDove(d)), d)
  assert.equal(scriviDove({ pagina: 'catalogo', titolo: null, filtri: LIBERI, stato: null }), '#/catalogo')
})

test('un indirizzo scritto a mano o vecchio non rompe nulla', () => {
  assert.deepEqual(leggiDove('#/catalogo/12'), { pagina: 'catalogo', titolo: 12, filtri: LIBERI, stato: null })
  for (const h of ['', '#', '#/', '#/boh', '#/boh?q=x', '#admin']) assert.deepEqual(leggiDove(h), { pagina: 'home', titolo: null, filtri: LIBERI, stato: null }, h)
  assert.deepEqual(leggiDove('#/catalogo/abc?tipo=boh&lingua=boh&ordine=voto&stato=boh&q=%E0%A4%A&__proto__=1').filtri, con({ q: leggiDove('#/catalogo?q=%E0%A4%A').filtri.q }))
  assert.deepEqual(leggiDove('#/lista?stato=boh&soloWeb=1'), { pagina: 'lista', titolo: null, filtri: LIBERI, stato: null })
  assert.equal(leggiDove(`#/catalogo?q=${'x'.repeat(5000)}`).filtri.q.length, 100)
})

test('le etichette dicono i filtri attivi; testo e ordine hanno già il loro posto', () => {
  assert.deepEqual(attivi(con({ q: 'x', ordine: 'anno' })), [])
  assert.deepEqual(attivi(con({ tipo: 'film', genere: 'Azione', lingua: 'ita', soloWeb: true })), [['tipo', 'Film'], ['genere', 'Azione'], ['lingua', 'Italiano'], ['soloWeb', 'Nel browser']])
})

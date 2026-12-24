import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriAccesso } from '../server/accesso.ts'
import { creaApp } from '../server/app.ts'
import { apriDb } from '../server/db.ts'
import { casa } from './aiuti-ospiti.ts'

const MKV = join(import.meta.dirname, 'campioni', 'campione.mkv')

test('un errore imprevisto non racconta agli ospiti com\'è fatto il NAS', async (t) => {
  const { db, titolo, admin, giulia } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  t.mock.method(console, 'error', () => {})
  db.exec('DROP TABLE ospite_visione')
  const r = await giulia('GET', '/ospite/lista')
  assert.equal(r.codice, 500)
  assert.doesNotMatch(r.testo, /ospite_visione|table/)
  db.exec('DROP TABLE catalogo_nascosto')
  assert.match((await admin('GET', '/come-ospite/catalogo')).testo, /catalogo_nascosto/)
})

test('chi ha aperto un altro video non legge più i sottotitoli del primo', async (t) => {
  const { cartella, titolo, giulia } = casa(t)
  titolo(1, 'Alfa', { file: ['a mkv 1'] })
  copyFileSync(MKV, join(cartella, 'Alfa riservato 1.mkv'))
  const apri = async () => (await giulia('POST', '/ospite/titoli/1/apri', { episodio: 1 })).dati.url.replace('/api', '').replace(/video\.mkv$/, 'sottotitoli/0')
  const primo = await apri(), secondo = await apri()
  assert.deepEqual([(await giulia('GET', primo)).codice, (await giulia('GET', secondo)).codice], [409, 200])
})

test('da fuori, chi cambia indirizzo a ogni prova viene rallentato; da casa si entra sempre', async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), 'alm-'))
  t.after(() => rmSync(cartella, { recursive: true }))
  const accesso = apriAccesso(join(cartella, 'accesso.json'))
  const app = creaApp(apriDb(':memory:'), { dist: 'niente', hostAmmessi: ['nas'], hostHttps: 'casa.example', proxy: '10.0.0.2', radici: { locale: '', archivio: '' }, accesso })
  const casaMia = (password: string) => app.inject({ method: 'POST', url: '/api/accesso', payload: { password, codice: accesso.codice }, headers: { host: 'nas' } })
  const fuori = (n: number, password: string) => app.inject({ method: 'POST', url: '/api/accesso', remoteAddress: '10.0.0.2', payload: { password }, headers: { host: 'casa.example', 'x-forwarded-proto': 'https', 'x-forwarded-for': `1.1.1.${n}` } })
  assert.equal((await casaMia('una frase lunga')).statusCode, 200)
  const esiti = await Promise.all(Array.from({ length: 40 }, (_, n) => fuori(n, 'sbagliata')))
  assert.deepEqual([esiti.filter((r) => r.statusCode === 403).length, esiti.filter((r) => r.statusCode === 429).length], [30, 10])
  assert.equal((await fuori(99, 'una frase lunga')).statusCode, 429)
  assert.equal((await casaMia('una frase lunga')).statusCode, 200)
})

test('la pagina accetta script solo da sé stessa e non si fa indicizzare', async (t) => {
  const { app } = casa(t)
  const h = (await app.inject({ url: '/', headers: { host: 'nas' } })).headers
  assert.match(String(h['content-security-policy']), /script-src 'self'(;|$)/)
  assert.match(String(h['content-security-policy']), /frame-ancestors 'none'/)
  assert.equal(h['x-robots-tag'], 'noindex, nofollow')
  // Uno script scritto dentro la pagina verrebbe bloccato.
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, '..', 'web', 'index.html'), 'utf8'), /<script(?![^>]*\bsrc=)/)
})

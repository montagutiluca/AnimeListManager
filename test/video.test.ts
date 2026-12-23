import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriAccesso } from '../server/accesso.ts'
import { creaApp } from '../server/app.ts'
import { apriDb } from '../server/db.ts'
import { discoDiretto } from '../server/disco.ts'
import { creaVisione } from '../server/lista.ts'
import { parte } from '../server/video.ts'

test('video: parti richieste', () => {
  assert.deepEqual(['bytes=0-', 'bytes=2-4', 'bytes=2-99', 'bytes=-3', 'bytes=-99'].map((r) => parte(r, 10)), [{ da: 0, a: 9 }, { da: 2, a: 4 }, { da: 2, a: 9 }, { da: 7, a: 9 }, { da: 0, a: 9 }])
  assert.deepEqual([undefined, 'bytes=-', 'bytes=0-1,3-4', 'righe=0-1'].map((r) => parte(r, 10)), [undefined, undefined, undefined, undefined])
  assert.deepEqual(['bytes=10-', 'bytes=5-2', 'bytes=-0'].map((r) => parte(r, 10)), [null, null, null])
})

test('video: il collegamento vale per un file solo, senza password ma non senza gettone', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'alm-v-'))
  t.after(() => rmSync(base, { recursive: true }))
  mkdirSync(join(base, 'Alfa'))
  writeFileSync(join(base, 'Alfa', `Alfa - 01 - 100% #è ${'titolo molto lungo '.repeat(8)}.mp4`), '0123456789')
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1, 1, 'Alfa', 2, 0)").run()
  const accesso = apriAccesso(join(base, 'accesso.json'))
  const vero = discoDiretto({ locale: join(base, 'niente'), archivio: base })
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['nas'], disco: { ...vero, diretto: (l, p) => (l === 'archivio' ? vero.diretto(l, p) : null) }, accesso, cerca: async () => [] })
  let cookie = ''
  const chiama = (method: 'GET' | 'POST' | 'HEAD' | 'PUT', url: string, o: { corpo?: object; cookie?: string; range?: string } = {}) =>
    app.inject({ method, url, payload: o.corpo, headers: { host: 'nas', cookie: o.cookie ?? cookie, ...(o.range && { range: o.range }) } })
  cookie = String((await chiama('POST', '/api/accesso', { corpo: { password: 'frase di prova lunga', codice: accesso.codice } })).headers['set-cookie']).split(';')[0]
  const { gruppi } = (await chiama('POST', '/api/archivio/scansiona')).json()
  await chiama('PUT', '/api/archivio/abbinamenti', { corpo: { scelte: [{ gruppo: gruppi[0].id, animeId: 1 }] } })
  const visione = creaVisione(db, 1, { stato: 'in_corso' })
  const voce = async () => (await chiama('GET', '/api/lista')).json().visioni[0]
  const { nas } = (await voce()).prossimo
  assert.equal((await chiama('POST', `/api/file/${nas}/collegamento`, { cookie: 'x=1' })).statusCode, 401)
  const { url } = (await chiama('POST', `/api/file/${nas}/collegamento`)).json()
  const senza = { cookie: 'x=1' }
  const r = await chiama('GET', url, senza)
  assert.deepEqual([r.statusCode, r.body, r.headers['content-type'], r.headers['content-length']], [200, '0123456789', 'video/mp4', '10'])
  const p = await chiama('GET', url, { ...senza, range: 'bytes=3-5' })
  assert.deepEqual([p.statusCode, p.body, p.headers['content-range']], [206, '345', 'bytes 3-5/10'])
  assert.deepEqual([(await chiama('GET', url, { ...senza, range: 'bytes=50-' })).statusCode], [416])
  const h = await chiama('HEAD', url, senza)
  assert.deepEqual([h.statusCode, h.body, h.headers['content-length']], [200, '', '10'])
  assert.equal((await chiama('GET', `/api/video/${'a'.repeat(32)}/x.mp4`, senza)).statusCode, 404)
  // Convertito mentre lo si guarda: lo stesso collegamento porta al file nuovo.
  const [vecchio] = readdirSync(join(base, 'Alfa'))
  renameSync(join(base, 'Alfa', vecchio), join(base, 'Alfa', vecchio.replace(/mp4$/, 'mkv')))
  const k = await chiama('GET', url, senza)
  assert.deepEqual([k.statusCode, k.headers['content-type'], k.body.length], [200, 'video/x-matroska', 10])
  assert.equal((await chiama('GET', url.replace('/api/video/', '/api/file/'), senza)).statusCode, 404)
  // Un file che sta solo sul PC.
  const pc = Number(db.prepare("INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, visto_il) VALUES ('locale','b.mp4','x','b','',1,0,1,0)").run().lastInsertRowid)
  assert.match((await chiama('POST', `/api/file/${pc}/collegamento`)).json().errore, /solo sul PC/)

  const manda = async (secondi: number) => (await chiama('POST', `/api/visioni/${visione}/video`, { corpo: { episodio: 1, secondi, durata: 100 } })).json().visto
  assert.equal(await manda(40), false)
  assert.deepEqual((await voce()).ripresa, { secondi: 40, durata: 100 })
  assert.equal(await manda(92), true)
  assert.equal((await voce()).episodio, 1)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { apriAccesso } from '../server/accesso.ts'
import { creaPonte } from '../server/ponte.ts'
import { discoDiretto } from '../server/disco.ts'
import { creaVisione } from '../server/lista.ts'
import type { Segui } from '../server/vlc.ts'
import { collega, creaSegnala, esegui, Scollegato } from '../aiutante/collegamento.ts'

const finche = async (fn: () => unknown) => {
  for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 25)) }
  assert.fail('tempo scaduto')
}

test('aiutante: il NAS legge, apre e rinomina i file del PC', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'alm-'))
  const video = join(base, 'pc'), nas = join(base, 'nas')
  mkdirSync(join(video, 'Alfa'), { recursive: true })
  mkdirSync(nas)
  for (const n of [1, 2]) writeFileSync(join(video, 'Alfa', `Alfa_Ep_0${n}_SUB_ITA.mp4`), `file ${n}`)
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, aggiornato_il) VALUES (1, 1, 'Alfa', 2, 0)").run()
  const ponte = creaPonte(join(base, 'aiutante.json'))
  const accesso = apriAccesso(join(base, 'accesso.json'))
  const app = creaApp(db, { dist: join(import.meta.dirname, '..', 'web'), hostAmmessi: ['127.0.0.1'], disco: ponte.disco(nas), ponte, accesso, cerca: async () => [] })
  const indirizzo = await app.listen({ port: 0, host: '127.0.0.1' })
  const fine = new AbortController()
  t.after(async () => { fine.abort(); await app.close(); rmSync(base, { recursive: true }) })

  let cookie = ''
  const chiama = async (metodo: string, url: string, corpo?: unknown, testata: Record<string, string> = { cookie }) => {
    const r = await fetch(`${indirizzo}/api${url}`, { method: metodo, headers: { ...testata, ...(corpo !== undefined && { 'content-type': 'application/json' }) }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { codice: r.status, dati: await r.json() as any, cookie: r.headers.get('set-cookie') }
  }
  // Il codice lo crea solo chi è entrato; senza gettone non si ascoltano comandi.
  assert.equal((await chiama('POST', '/aiutante/codice')).codice, 401)
  assert.equal((await chiama('GET', '/aiutante')).codice, 401)
  assert.equal((await chiama('GET', '/aiutante/comandi')).codice, 401)
  assert.equal((await chiama('PUT', '/aiutante/elenco', { file: [] })).codice, 401)
  cookie = (await chiama('POST', '/accesso', { password: 'frase di prova lunga', codice: accesso.codice })).cookie!.split(';')[0]
  assert.equal((await chiama('POST', '/aiutante/collega', { codice: '', nome: 'PC' })).codice, 403, 'nessun codice creato')
  const { codice } = (await chiama('POST', '/aiutante/codice')).dati
  assert.equal((await chiama('POST', '/aiutante/collega', { codice: 'sbagliato', nome: 'PC' })).codice, 403)
  const { gettone } = (await chiama('POST', '/aiutante/collega', { codice, nome: 'PC' }, {})).dati
  assert.ok(!readFileSync(join(base, 'aiutante.json'), 'utf8').includes(gettone))
  assert.equal((await chiama('POST', '/aiutante/collega', { codice, nome: 'PC' }, {})).codice, 403, 'il codice vale una volta')
  // Il gettone dell'aiutante non apre il resto dell'app.
  assert.equal((await chiama('GET', '/lista', undefined, { authorization: `Bearer ${gettone}` })).codice, 401)

  const prima = (await chiama('POST', '/archivio/scansiona')).dati
  assert.equal(prima.radici.find((r: any) => r.luogo === 'locale').errore, 'PC spento o aiutante chiuso')

  const aperti: string[][] = []
  const diretto = discoDiretto({ locale: video, archivio: nas }, (p, a) => aperti.push([p, ...a]))
  const seguiti: (Segui | undefined)[] = []
  const disco = { ...diretto, apri: async (...a: Parameters<typeof diretto.apri>) => a[2] === 'video' ? seguiti.push(a[3]) > 0 && Boolean(a[3]) : diretto.apri(...a) }
  const avvisi: string[][] = []
  const lavoro = collega({ indirizzo, gettone, disco, fine: fine.signal, avvisa: async (a, b) => { avvisi.push([a, b]) } })
  lavoro.catch(() => {})
  await finche(() => (db.prepare("SELECT count(*) AS n FROM file WHERE luogo = 'locale'").get() as { n: number }).n === 2)
  assert.deepEqual((await chiama('GET', '/aiutante')).dati, { serve: true, nome: 'PC', collegato: true })
  const dopo = (await chiama('POST', '/archivio/scansiona')).dati
  assert.equal(dopo.radici.find((r: any) => r.luogo === 'locale').errore, null)

  const gruppo = (db.prepare('SELECT DISTINCT gruppo FROM file').get() as { gruppo: string }).gruppo
  await chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo, animeId: 1 }] })
  const { id } = db.prepare('SELECT id FROM file WHERE episodio = 1').get() as { id: number }
  assert.equal((await chiama('POST', `/file/${id}/apri`, { come: 'cartella' })).codice, 200)
  assert.deepEqual(aperti, [['explorer.exe', `/select,"${join(video, 'Alfa', 'Alfa_Ep_01_SUB_ITA.mp4')}"`]])

  // Il video aperto in VLC: posizione, ripresa e visto automatico.
  const visione = creaVisione(db, 1, { stato: 'in_corso' })
  const voce = async () => { const d = (await chiama('GET', '/lista')).dati; return { ...d.visioni[0], automatico: d.automatico } }
  const segnala = creaSegnala({ indirizzo, gettone, fine: fine.signal })
  assert.equal((await chiama('POST', `/file/${id}/apri`, { come: 'video' })).dati.seguito, false)
  assert.equal((await chiama('POST', `/file/${id}/apri`, { come: 'video', visione, episodio: 1 })).dati.seguito, true)
  await segnala({ visione, episodio: 1, secondi: 600, durata: 1400 })
  assert.deepEqual((await voce()).ripresa, { secondi: 600, durata: 1400 })
  await chiama('POST', `/file/${id}/apri`, { come: 'video', visione, episodio: 1 })
  assert.deepEqual(seguiti, [undefined, { visione, episodio: 1, inizio: 0 }, { visione, episodio: 1, inizio: 595 }])
  await segnala({ visione, episodio: 1, secondi: 1300, durata: 1400 })
  const dopoVideo = await voce()
  assert.deepEqual([dopoVideo.episodio, dopoVideo.ripresa, dopoVideo.automatico.episodio, dopoVideo.automatico.prima.episodio], [1, null, 1, 0])
  assert.equal((await chiama('POST', '/aiutante/posizione', { visione, episodio: 2, secondi: 1, durata: 2 })).codice, 401, 'serve il gettone del PC')
  assert.equal((await chiama('PUT', `/visioni/${visione}/posizione`, dopoVideo.automatico.prima)).codice, 200)
  assert.equal((await voce()).episodio, 0)

  const fatto = await chiama('POST', '/anime/1/rinomina', { file: [{ id, nome: 'Alfa - 01' }] })
  assert.equal(fatto.codice, 200)
  assert.equal(readFileSync(join(video, 'Alfa', 'Alfa - 01.mp4'), 'utf8'), 'file 1')
  const lotto = (db.prepare('SELECT max(lotto) AS l FROM rinomina').get() as { l: number }).l
  assert.equal((await chiama('POST', `/rinomina/${lotto}/annulla`)).codice, 200)
  assert.ok(existsSync(join(video, 'Alfa', 'Alfa_Ep_01_SUB_ITA.mp4')))

  await ponte.avvisa('Alfa', 'È uscito l\'episodio 3')
  assert.deepEqual(avvisi, [['Alfa', 'È uscito l\'episodio 3']])

  // Un errore del PC arriva con il suo messaggio.
  rmSync(join(video, 'Alfa', 'Alfa_Ep_01_SUB_ITA.mp4'))
  const manca = await chiama('POST', `/file/${id}/apri`, { come: 'cartella' })
  assert.equal(manca.codice, 404)
  assert.match(manca.dati.errore, /non c'è più/)

  // Scollegando dall'app, il PC smette subito.
  await chiama('DELETE', '/aiutante')
  await assert.rejects(lavoro, Scollegato)
  assert.equal((await chiama('POST', `/file/${id}/apri`, { come: 'cartella' })).codice, 503)
})

test('aiutante: rifiuta ciò che esce dalle cartelle dei video', async () => {
  const mai = () => { throw new Error('non doveva arrivare qui') }
  const disco = { percorsi: { locale: 'x', archivio: 'y' }, leggi: mai, cartella: mai, sposta: mai, apri: mai }
  const no = (c: object) => assert.rejects(esegui(disco as any, { id: 1, luogo: 'locale', ...c } as any), (e: Error) => !/non doveva/.test(e.message))
  for (const percorso of ['../a.mp4', 'b/../../a.mp4', 'C:\\a.mp4', 'C:a.mp4', '\\\\server\\x\\a.mp4', '/a.mp4', '', 'a.mp4" /x "b.mp4']) {
    await no({ tipo: 'apri', percorso, come: 'video' })
    await no({ tipo: 'cartella', percorso })
    await no({ tipo: 'sposta', percorso: 'a.mp4', a: percorso })
  }
  await no({ tipo: 'apri', percorso: 'a.exe', come: 'video' })
  await no({ tipo: 'sposta', percorso: 'a.mp4', a: 'a.exe' })
  await no({ tipo: 'sposta', percorso: 'a/a.mp4', a: 'b/a.mp4' })
  await no({ tipo: 'apri', luogo: 'altro', percorso: 'a.mp4' })
  await no({ tipo: 'cancella', percorso: 'a.mp4' })
  const impronta = '0'.repeat(64)
  await no({ tipo: 'copia', percorso: 'a.mp4', verso: 'locale', a: 'b.mp4' })
  await no({ tipo: 'copia', percorso: 'a.mp4', verso: 'archivio', a: '../b.mp4' })
  await no({ tipo: 'copia', percorso: 'a.mp4', verso: 'archivio', a: 'b.exe' })
  await no({ tipo: 'copia', percorso: 'a.exe', verso: 'archivio', a: 'a.exe' })
  await no({ tipo: 'concludi', luogo: 'archivio', percorso: 'a.mp4', impronta })
  await no({ tipo: 'concludi', percorso: 'a.mp4', impronta: 'x' })
  await no({ tipo: 'cestina', luogo: 'archivio', percorso: 'a.mp4', byte: 1, modificato: 1 })
  await no({ tipo: 'cestina', percorso: 'a.mp4' })
  await no({ tipo: 'elimina', luogo: 'archivio', percorso: 'a.mp4', impronta })
})

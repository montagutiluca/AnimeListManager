import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { creaArchiviazione } from '../server/archiviazione.ts'
import { creaPonte } from '../server/ponte.ts'
import { creaVisione, modificaVisione } from '../server/lista.ts'
import { discoDiretto, type Disco } from '../server/disco.ts'
import { creaRiproduzione } from '../server/riproduzione.ts'
import { collega } from '../aiutante/collegamento.ts'
import { ErroreDati } from '../server/errori.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-s-'))
after(() => rmSync(base, { recursive: true, force: true }))
let n = 0

async function prepara(pc: string[], nas: string[], o: { titolo?: string; episodi?: number; formato?: string; conPonte?: boolean } = {}) {
  const qui = join(base, String(++n))
  const radici = { locale: join(qui, 'pc'), archivio: join(qui, 'nas') }, cestino = join(qui, 'cestino')
  for (const c of [radici.locale, radici.archivio, cestino]) mkdirSync(c, { recursive: true })
  const scrivi = (r: string, f: string, t = `contenuto di ${f}`) => { mkdirSync(dirname(join(r, f)), { recursive: true }); writeFileSync(join(r, f), t) }
  pc.forEach((f) => scrivi(radici.locale, f))
  nas.forEach((f) => scrivi(radici.archivio, f))
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO anime (id, anilist_id, titolo, episodi, formato, aggiornato_il) VALUES (1, 1, ?, ?, ?, 0)").run(o.titolo ?? 'Alfa', o.episodi ?? 12, o.formato ?? 'TV')
  db.prepare("INSERT INTO episodio (anime_id, numero, titolo) VALUES (1, 1, 'Inizio'), (1, 2, 'Chi: \"io\"?')").run()
  db.prepare("INSERT INTO episodio (anime_id, numero, titolo, titolo_en) VALUES (1, 3, 'Not translated', 1)").run()
  const visione = creaVisione(db, 1, { stato: 'in_corso' })
  const vero = discoDiretto(radici, () => {}, undefined, async (f) => renameSync(f, join(cestino, basename(f))))
  const fine = new AbortController()
  const ponte = o.conPonte ? creaPonte(join(qui, 'aiutante.json')) : undefined
  const guasti: Partial<Disco> = {}
  const disco: Disco = { ...(ponte ? ponte.disco(radici.archivio) : vero) }
  for (const k of ['copia', 'concludi', 'cestina', 'elimina'] as const) { const f = disco[k] as any; (disco as any)[k] = (...a: unknown[]) => ((guasti[k] as any) ?? f)(...a) }
  const spostamenti = creaArchiviazione(db, disco, { pausa: 0 })
  const riproduzione = creaRiproduzione(db, (v, e) => spostamenti.dopoVisto(v, e))
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost', '127.0.0.1'], disco, ponte, riproduzione, archiviazione: spostamenti, cerca: async () => [] })
  const chiama = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, ...r.json() }
  }
  if (ponte) {
    const indirizzo = await app.listen({ port: 0, host: '127.0.0.1' })
    const { codice } = (await app.inject({ method: 'POST', url: '/api/aiutante/codice', headers: { host: 'localhost' } })).json()
    const { gettone } = await chiama('POST', '/aiutante/collega', { codice, nome: 'PC' })
    collega({ indirizzo, gettone, disco: vero, fine: fine.signal }).catch(() => {})
    for (let i = 0; i < 100 && !ponte.collegato(); i++) await new Promise((r) => setTimeout(r, 20))
  }
  after(async () => { fine.abort(); await app.close() })
  const a = await chiama('POST', '/archivio/scansiona')
  await chiama('PUT', '/archivio/abbinamenti', { scelte: a.gruppi.filter((g: { nome: string }) => g.nome !== 'Altro').map((g: { id: string }) => ({ gruppo: g.id, animeId: 1 })) })
  const elenco = (r: string) => (readdirSync(r, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name).slice(r.length + 1).replaceAll('\\', '/')).sort()
  const visto = (episodio: number) => riproduzione.registra({ visione, episodio, secondi: 95, durata: 100 })
  const righe = async () => (await chiama('GET', '/anime/1')).archivia.righe
  const file = async () => (await chiama('GET', '/anime/1')).file.map((f: { luogo: string; episodio: number }) => `${f.luogo} ${f.episodio}`)
  return { db, radici, cestino, visione, chiama, scrivi, spostamenti, visto, righe, file, guasti, pc: () => elenco(radici.locale), nas: () => elenco(radici.archivio), buttati: () => elenco(cestino) }
}
const scelta = { cartella: 'A-D/Alfa', serie: '', etichette: false, auto: true, sposta: false }
const PC = ['Alfa/Alfa_Ep_01_SUB_ITA.mp4', 'Alfa/Alfa_Ep_01_SUB_ITA.it.srt', 'Alfa/Alfa_Ep_02_SUB_ITA.mp4', 'Alfa/Alfa_Ep_03_SUB_ITA.mp4']

for (const conPonte of [false, true]) test(`spostamento: visto in VLC, spostato con i sottotitoli e annullato${conPonte ? ' (tramite aiutante)' : ''}`, async () => {
  const t = await prepara(PC, ['A-D/Altro/Altro - 01.mp4'], { conPonte })
  const p = await t.chiama('GET', '/anime/1/archivia')
  assert.deepEqual([p.cartella.replaceAll('\\', '/'), p.confermata, p.esiste], ['A-D/Alfa', false, false])
  assert.deepEqual(p.file.map((f: any) => [f.nuovo, f.visto, f.blocco]), [['Alfa - 01 - Inizio.mp4', false, null], ["Alfa - 02 - Chi - 'io'.mp4", false, null], ['Alfa - 03.mp4', false, null]])
  // Senza conferma della cartella non si sposta niente.
  t.visto(1); await t.spostamenti.lavora()
  assert.deepEqual(t.pc(), [...PC].sort())
  modificaVisione(t.db, t.visione, { episodio: 0 })
  assert.equal((await t.chiama('PUT', '/anime/1/archivia', scelta)).messi, 0)
  t.visto(1); await t.spostamenti.lavora()
  assert.deepEqual(t.nas(), ['A-D/Alfa/Alfa - 01 - Inizio.it.srt', 'A-D/Alfa/Alfa - 01 - Inizio.mp4', 'A-D/Altro/Altro - 01.mp4'])
  assert.equal(readFileSync(join(t.radici.archivio, 'A-D/Alfa/Alfa - 01 - Inizio.mp4'), 'utf8'), `contenuto di ${PC[0]}`)
  assert.deepEqual(t.pc(), PC.slice(2))
  assert.deepEqual(t.buttati(), ['Alfa_Ep_01_SUB_ITA.it.srt', 'Alfa_Ep_01_SUB_ITA.mp4'])
  assert.deepEqual((await t.file()).sort(), ['archivio 1', 'locale 2', 'locale 3'])
  await t.chiama('POST', '/archivio/scansiona')
  assert.deepEqual((await t.file()).sort(), ['archivio 1', 'locale 2', 'locale 3'], 'collegato anche dopo una nuova lettura')
  const { spostato } = await t.chiama('GET', '/lista')
  assert.deepEqual([spostato.episodio, spostato.titolo], [1, 'Alfa'])
  await t.chiama('POST', `/spostamenti/${spostato.id}/annulla`); await t.spostamenti.lavora()
  assert.deepEqual(t.pc(), [...PC].sort())
  assert.equal(readFileSync(join(t.radici.locale, PC[0]), 'utf8'), `contenuto di ${PC[0]}`)
  assert.deepEqual(t.nas(), ['A-D/Altro/Altro - 01.mp4'])
  assert.deepEqual((await t.file()).sort(), ['locale 1', 'locale 2', 'locale 3'])
  assert.equal((await t.chiama('POST', `/spostamenti/${spostato.id}/annulla`)).codice, 409)
})

test('spostamento: mai sopra un file esistente, e la riga si ferma', async () => {
  const t = await prepara(PC, [])
  await t.chiama('PUT', '/anime/1/archivia', scelta)
  t.scrivi(t.radici.archivio, 'A-D/Alfa/Alfa - 01 - Inizio.mp4', 'tutt\'altro')
  t.visto(1); await t.spostamenti.lavora()
  assert.equal(readFileSync(join(t.radici.archivio, 'A-D/Alfa/Alfa - 01 - Inizio.mp4'), 'utf8'), 'tutt\'altro')
  assert.deepEqual([t.pc(), t.buttati()], [[...PC].sort(), []])
  const [r] = await t.righe()
  assert.equal(r.fermo, true)
  assert.match(r.errore, /Esiste già un file diverso/)
  await t.chiama('POST', `/spostamenti/${r.id}/lascia`)
  assert.deepEqual(await t.righe(), [])
  // Lo stesso episodio con un altro nome.
  await t.chiama('POST', '/archivio/scansiona')
  const { gruppi } = await t.chiama('GET', '/archivio')
  await t.chiama('PUT', '/archivio/abbinamenti', { scelte: gruppi.filter((g: any) => g.luogo === 'archivio').map((g: any) => ({ gruppo: g.id, animeId: 1 })) })
  const p = await t.chiama('GET', `/anime/1/archivia?serie=Beta`)
  assert.match(p.file[0].blocco, /c'è già questo episodio/)
})

test('spostamento: copia rovinata, PC spento e video aperto non toccano l\'originale', async () => {
  const t = await prepara(PC.slice(2), [])
  await t.chiama('PUT', '/anime/1/archivia', scelta)
  modificaVisione(t.db, t.visione, { episodio: 1 })
  const subito = () => t.db.prepare('UPDATE spostamento SET dal = 0').run()
  const casi: [Partial<Disco>, RegExp][] = [
    [{ copia: async () => { throw new ErroreDati('spento', 503) } }, /accesi e collegati/],
    [{ copia: async () => { throw new ErroreDati('aperto', 423) } }, /ancora aperto/],
    [{ copia: async () => { throw new Error('Comando sconosciuto') } }, /npm run aiutante/],
    [{ copia: async () => ({ impronta: 'f'.repeat(64), byte: 1, modificato: 1 }) }, /non è arrivata/],
  ]
  t.visto(2)
  for (const [g, atteso] of casi) {
    Object.assign(t.guasti, g); subito(); await t.spostamenti.lavora()
    const [r] = await t.righe()
    assert.match(r.errore, atteso); assert.equal(r.fermo, false)
    assert.deepEqual([t.pc(), t.nas(), t.buttati()], [PC.slice(2), [], []])
    delete t.guasti.copia
  }
  // Contenuto diverso da quello letto: la copia provvisoria sparisce.
  const vero = discoDiretto(t.radici)
  t.guasti.copia = async (...a) => ({ ...await vero.copia(...a), impronta: 'f'.repeat(64) })
  subito(); await t.spostamenti.lavora()
  assert.match((await t.righe())[0].errore, /non è identica/)
  assert.deepEqual([t.pc(), t.nas()], [PC.slice(2), []])
  delete t.guasti.copia
  // Interrotto dopo la copia: riprende dal Cestino senza copiare di nuovo.
  t.guasti.cestina = async () => { throw new ErroreDati('aperto', 423) }
  subito(); await t.spostamenti.lavora()
  assert.equal((await t.righe())[0].fase, 'cestino')
  assert.equal(t.pc().length, 2)
  delete t.guasti.cestina
  t.guasti.copia = async () => assert.fail('non deve ricopiare')
  subito(); await t.spostamenti.lavora()
  assert.equal((await t.righe())[0].fase, 'fatto')
  assert.deepEqual(t.pc(), PC.slice(3))
})

test('spostamento: avanzamento annullato, altre visioni in corso, episodi già visti', async () => {
  const t = await prepara(PC, [])
  await t.chiama('PUT', '/anime/1/archivia', scelta)
  t.visto(1)
  modificaVisione(t.db, t.visione, { episodio: 0 })
  await t.spostamenti.lavora()
  assert.deepEqual([await t.righe(), t.nas()], [[], []])
  // Annullato mentre la copia è in corso.
  const vero = discoDiretto(t.radici)
  t.guasti.copia = async (...a) => { const c = await vero.copia(...a); modificaVisione(t.db, t.visione, { episodio: 0 }); return c }
  t.visto(1); await t.spostamenti.lavora()
  assert.deepEqual([t.nas(), t.pc().length], [[], 4])
  delete t.guasti.copia
  t.db.prepare('UPDATE spostamento SET dal = 0').run(); await t.spostamenti.lavora()
  assert.deepEqual(await t.righe(), [])
  const altra = creaVisione(t.db, 1, { stato: 'in_corso', rewatch: true })
  t.visto(1); await t.spostamenti.lavora()
  assert.match((await t.righe())[0].errore, /tutte le visioni/)
  assert.deepEqual(t.nas(), [])
  // A mano: solo gli episodi visti da tutti.
  modificaVisione(t.db, t.visione, { episodio: 2 }); modificaVisione(t.db, altra, { episodio: 2 })
  assert.equal((await t.chiama('PUT', '/anime/1/archivia', { ...scelta, auto: false, sposta: true, serie: 'Alfa: la serie' })).messi, 2)
  await t.spostamenti.lavora()
  assert.deepEqual(t.nas(), ['A-D/Alfa/Alfa - la serie - 01 - Inizio.it.srt', 'A-D/Alfa/Alfa - la serie - 01 - Inizio.mp4', "A-D/Alfa/Alfa - la serie - 02 - Chi - 'io'.mp4"])
  assert.deepEqual(t.pc(), PC.slice(3))
  assert.equal((await t.chiama('GET', '/lista')).spostato, null, 'nessun messaggio per quelli spostati a mano')
  t.visto(3); await t.spostamenti.lavora()
  assert.equal(t.pc().length, 1, 'automatico spento')
})

test('spostamento: stile della cartella esistente, cartelle non valide, film', async () => {
  const t = await prepara(['Alfa_Ep_03_SUB_ITA.mp4'], ['A-D/Alfa/Alfa Serie - 1x001 - Uno.mp4', 'A-D/Alfa/Alfa Serie - 1x002 - Due.mp4'])
  modificaVisione(t.db, t.visione, { episodio: 3 })
  const p = await t.chiama('GET', '/anime/1/archivia?etichette=true')
  assert.deepEqual([p.cartella.replaceAll('\\', '/'), p.esiste, p.file[0].nuovo], ['A-D/Alfa', true, 'Alfa Serie - 1x003 [SUB ITA].mp4'])
  for (const cartella of ['..', 'A-D/../x', 'C:/x', 'A-D/.nascosta', 'A-D/x?', 'A-D/x.', '/']) assert.equal((await t.chiama('PUT', '/anime/1/archivia', { ...scelta, cartella })).codice, 400, cartella)
  await t.chiama('PUT', '/anime/1/archivia', { ...scelta, cartella: 'a-d\\ALFA', sposta: true }); await t.spostamenti.lavora()
  assert.ok(t.nas().includes('A-D/Alfa/Alfa Serie - 1x003.mp4'), 'usa il nome esatto della cartella esistente')
  assert.deepEqual((await t.file()).sort(), ['archivio 1', 'archivio 2', 'archivio 3'])
  const f = await prepara(['Il film.mp4'], [], { titolo: 'Il film 2: ritorno', episodi: 1, formato: 'MOVIE' })
  modificaVisione(f.db, f.visione, { episodio: 1, stato: 'completato' })
  await f.chiama('PUT', '/anime/1/archivia', { ...scelta, cartella: 'I-M/Il film', sposta: true }); await f.spostamenti.lavora()
  assert.deepEqual(f.nas(), ['I-M/Il film/Il film 2 - ritorno.mp4'])
  assert.deepEqual(await f.file(), ['archivio 1'])
  assert.ok(!existsSync(join(f.radici.locale, 'Il film.mp4')))
})

test('spostamento: un file aperto in un altro programma non si copia e non si cestina', { skip: process.platform !== 'win32' }, async () => {
  const t = await prepara(PC.slice(3), [])
  const vero = discoDiretto(t.radici, () => {}, undefined, async () => assert.fail('non deve finire nel Cestino'))
  const h = await open(join(t.radici.locale, PC[3]))
  await assert.rejects(vero.copia('locale', PC[3], 'archivio', 'x.mp4'), { codice: 423 })
  await h.close()
  const c = await vero.copia('locale', PC[3], 'archivio', 'x.mp4')
  const h2 = await open(join(t.radici.locale, PC[3]))
  await assert.rejects(vero.cestina(PC[3], c), { codice: 423 })
  await h2.close()
  t.scrivi(t.radici.locale, PC[3], 'cambiato')
  await assert.rejects(vero.cestina(PC[3], c), { codice: 409 })
})

test('spostamento: su richiesta anche gli episodi non ancora visti', async () => {
  const t = await prepara(PC, [])
  const manda = (nonVisti?: boolean) => t.chiama('PUT', '/anime/1/archivia', { ...scelta, auto: false, sposta: true, ...(nonVisti !== undefined && { nonVisti }) })
  assert.equal((await manda()).messi, 0)
  assert.equal((await manda(false)).messi, 0)
  const totale = (await t.chiama('GET', '/anime/1/archivia')).file.length
  assert.ok(totale > 0)
  assert.equal((await manda(true)).messi, totale)
  await t.spostamenti.lavora()
  assert.ok((await t.righe()).every((r: { fase: string }) => r.fase === 'fatto'))
  assert.equal(t.pc().filter((f: string) => f.endsWith('.mp4')).length, 0)
  assert.equal((t.db.prepare('SELECT episodio FROM visione WHERE id = ?').get(t.visione) as { episodio: number }).episodio, 0, 'restano da vedere')
})

test('file con più episodi: visto una volta li segna tutti, e si sposta intero', async () => {
  const t = await prepara(['Alfa/Alfa - 01-02 - Inizio & Fine.mp4', 'Alfa/Alfa - 03.mp4'], ['A-D/Altro/Altro - 01.mp4'], { episodi: 3 })
  const p = await t.chiama('GET', '/anime/1/archivia')
  assert.deepEqual(p.file.map((f: any) => [f.episodio, f.nuovo, f.blocco]), [[1, 'Alfa - 01-02 - Inizio & Fine.mp4', null], [3, 'Alfa - 03.mp4', null]])
  await t.chiama('PUT', '/anime/1/archivia', scelta)
  t.visto(1); await t.spostamenti.lavora()
  assert.equal((t.db.prepare('SELECT episodio FROM visione').get() as { episodio: number }).episodio, 2)
  assert.deepEqual([t.nas()[0], t.pc()], ['A-D/Alfa/Alfa - 01-02 - Inizio & Fine.mp4', ['Alfa/Alfa - 03.mp4']])
  assert.deepEqual((await t.file()).sort(), ['archivio 1', 'archivio 2', 'locale 3'])
  await t.chiama('POST', '/archivio/scansiona')
  assert.deepEqual((await t.file()).sort(), ['archivio 1', 'archivio 2', 'locale 3'])
})

test('spostamenti: elenco unico di tutte le serie, con quello in corso e quelli finiti da poco', async () => {
  const t = await prepara(PC, [])
  const tutti = async () => (await t.chiama('GET', '/spostamenti')).righe
  assert.deepEqual(await tutti(), [])
  t.db.prepare("INSERT INTO anime (id, anilist_id, titolo, aggiornato_il) VALUES (2, 2, 'Beta', 0)").run()
  const ins = t.db.prepare('INSERT INTO spostamento (anime_id, episodio, fase, dal, errore, fermo, fatto_il) VALUES (?,?,?,?,?,?,?)')
  ins.run(2, 5, 'attesa', 0, 'Il file non c\'è più', 1, null)
  ins.run(2, 4, 'fatto', 0, null, 0, Date.now() - 13 * 3_600_000)
  ins.run(2, 3, 'annullato', 0, null, 0, null)
  modificaVisione(t.db, t.visione, { episodio: 2 })
  const vero = discoDiretto(t.radici)
  let durante: any[] = []
  t.guasti.copia = async (...a) => { if (!durante.length) durante = await tutti(); return vero.copia(...a) }
  await t.chiama('PUT', '/anime/1/archivia', { ...scelta, auto: false, sposta: true })
  await t.spostamenti.lavora()
  const breve = (r: any) => [r.animeId, r.titolo, r.episodio, r.fase, r.inCorso, r.fermo]
  assert.deepEqual(durante.map(breve), [[2, 'Beta', 5, 'attesa', false, true], [1, 'Alfa', 1, 'attesa', true, false], [1, 'Alfa', 2, 'attesa', false, false]])
  assert.deepEqual((await tutti()).map(breve), [[2, 'Beta', 5, 'attesa', false, true], [1, 'Alfa', 1, 'fatto', false, false], [1, 'Alfa', 2, 'fatto', false, false]])
})

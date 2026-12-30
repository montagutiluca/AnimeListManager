import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apriDb } from '../server/db.ts'
import { creaApp } from '../server/app.ts'
import { salvaMedia, type Media } from '../server/anilist.ts'
import { creaVisione } from '../server/lista.ts'
import { intervalli } from '../server/archivio.ts'
import { aggiornaSerie } from '../server/serie.ts'
import { dividiTitolo, leggiPercorso } from '../server/nomi.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-'))
after(() => rmSync(base, { recursive: true, force: true }))

const media = (id: number, romaji: string, episodes: number | null, extra: Partial<Media> = {}): Media => ({
  id, idMal: id, title: { romaji, english: null }, format: 'TV', status: 'FINISHED', episodes, seasonYear: 2020, season: null,
  coverImage: null, description: null, genres: [], nextAiringEpisode: null, relations: null, ...extra,
})
const seguito = (id: number): Partial<Media> => ({
  relations: { edges: [{ relationType: 'SEQUEL', node: { id, type: 'ANIME', format: 'TV', seasonYear: 2021, title: { romaji: 'x' } } }] },
})
const serie = (nome: string, n: number, da = 1) => Array.from({ length: n }, (_, i) => nome.replace('#', String(da + i).padStart(2, '0')))

let n = 0
async function prepara(file: { locale?: string[]; archivio?: string[] }, schede: Media[]) {
  const radici = { locale: join(base, `l${++n}`), archivio: join(base, `a${n}`) }
  for (const l of ['locale', 'archivio'] as const) {
    mkdirSync(radici[l], { recursive: true })
    for (const f of file[l] ?? []) { mkdirSync(dirname(join(radici[l], f)), { recursive: true }); writeFileSync(join(radici[l], f), '') }
  }
  const db = apriDb(':memory:')
  const id = schede.map((m) => { const a = salvaMedia(db, m); return { anime: a, visione: creaVisione(db, a, { stato: 'in_corso' }) } })
  const aperti: string[][] = []
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici, cerca: async () => [], avvia: (p, a) => aperti.push([p, ...a]) })
  const chiama = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, ...r.json() }
  }
  const voce = async (i: number) => (await chiama('GET', '/lista')).visioni.find((v: { id: number }) => v.id === id[i].visione)
  const conferma = async (g: { id: string; parti: { animeId: number }[] }) =>
    chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId: g.parti[0].animeId }] })
  return { radici, id, aperti, chiama, voce, conferma, gruppi: (await chiama('POST', '/archivio/scansiona')).gruppi }
}

test('nomi: serie, stagione ed episodio dai formati reali', () => {
  const casi: [string, string, number, number | null][] = [
    ['LasTame2_Ep_03_SUB_ITA.mp4', 'LasTame', 2, 3],
    ['Hazbin Hotel S2E1 - Il nuovo Pentious.mp4', 'Hazbin Hotel', 2, 1],
    ['A-D\\Another\\Another - 01 - Schizzo preliminare.mp4', 'Another', 1, 1],
    ['A-D\\Ao no Exorcist\\Serie 02\\Ao no Exorcist - 2x02 - Strani compagni.mp4', 'Ao no Exorcist', 2, 2],
    ['A-D\\Boku No Hero Academia\\Stagione 02\\Boku No Hero Academia - 01 - Titolo.mp4', 'Boku No Hero Academia', 2, 1],
    ['N-Q\\Overlord\\Stagione 02\\Overlord II - Ep 10 - Preludio.mp4', 'Overlord', 2, 10],
    ['E-H\\Full Metal Panic\\Serie 01\\02 - Voglio proteggerti.avi', 'Full Metal Panic', 1, 2],
    ['E-H\\GTO\\GTO Great Teacher Onizuka - Lesson 02.avi', 'GTO Great Teacher Onizuka', 1, 2],
    ['N-Q\\OnePiece\\x\\One Piece Ep.629 HD (sub ita).mp4', 'One Piece', 1, 629],
    ['N-Q\\Plunderer\\Plunderer - 14 - 7 minuti e 12 secondi.mp4', 'Plunderer', 1, 14],
    ['I-M\\Kaiju No. 8\\Kaiju No. 8 - 1x02 - Il kaiju.mp4', 'Kaiju No. 8', 1, 2],
    ['Alberto Angela racconta Giulio Cesare.mp4', 'Alberto Angela racconta Giulio Cesare', 1, null],
  ]
  for (const [percorso, nome, stagione, episodio] of casi) {
    const l = leggiPercorso(percorso)
    assert.deepEqual([l?.nome, l?.stagione, l?.episodio], [nome, stagione, episodio], percorso)
  }
  assert.equal(leggiPercorso('D-Gray Man\\Thumbs.db'), null)
})

test('titoli: stagione e parte', () => {
  assert.deepEqual(dividiTitolo('Re:Zero 2nd Season Part 2'), { base: 'Re:Zero', stagione: 2, parte: 2 })
  assert.deepEqual(dividiTitolo('Kaiju No. 8'), { base: 'Kaiju No. 8', stagione: 1, parte: 1 })
  assert.deepEqual(dividiTitolo('86'), { base: '86', stagione: 1, parte: 1 })
  assert.equal(intervalli([1, 2, 3, 5]), '1-3, 5')
})

test('nulla è abbinato senza conferma; dopo, Guarda apre il prossimo episodio', async () => {
  const p = await prepara({ locale: serie('Alfa Beta_Ep_#_SUB_ITA.mp4', 3) }, [media(1, 'Alfa Beta', 12)])
  assert.equal(p.gruppi[0].stato, 'proposto')
  assert.equal(p.gruppi[0].sicuro, true)
  assert.equal((await p.voce(0)).prossimo, null)
  await p.conferma(p.gruppi[0])
  const v = await p.voce(0)
  assert.deepEqual(v.luoghi, ['locale'])
  assert.equal((await p.chiama('POST', `/file/${v.prossimo.id}/apri`, { come: 'cartella' })).codice, 200)
  assert.deepEqual(p.aperti, [['explorer.exe', `/select,"${join(p.radici.locale, 'Alfa Beta_Ep_01_SUB_ITA.mp4')}"`]])

  // Un episodio scaricato dopo si aggiunge da solo.
  writeFileSync(join(p.radici.locale, 'Alfa Beta_Ep_04_SUB_ITA.mp4'), '')
  await p.chiama('POST', '/archivio/scansiona')
  assert.equal((await p.chiama('GET', `/anime/${p.id[0].anime}`)).luoghi[0].episodi, '1-4')
})

test('numerazione unica divisa tra due stagioni di AniList', async () => {
  const p = await prepara({ archivio: serie('A-D\\Gamma\\Gamma - # - Titolo.mp4', 24) }, [media(1, 'Gamma', 12, seguito(2)), media(2, 'Gamma 2nd Season', 12)])
  assert.deepEqual(p.gruppi[0].parti.map((x: { da: number; a: number }) => [x.da, x.a]), [[0, 12], [13, 24]])
  await p.conferma(p.gruppi[0])
  const seconda = await p.chiama('GET', `/anime/${p.id[1].anime}`)
  assert.equal(seconda.luoghi[0].episodi, '1-12')
  assert.match(seconda.file[0].nome, /Gamma - 13/)
})

test('un episodio di troppo non finisce nella stagione seguente', async () => {
  const p = await prepara({ locale: serie('Delta_Ep_#.mp4', 13) }, [media(1, 'Delta', 12, seguito(2)), media(2, 'Delta 2', 12)])
  assert.equal(p.gruppi[0].parti.length, 1)
  assert.equal(p.gruppi[0].avanzi, 1)
  assert.equal(p.gruppi[0].sicuro, false)
})

test('ignora, ripristina e cartella non raggiungibile', async () => {
  const p = await prepara({ locale: ['Documentario.mp4'], archivio: serie('Alfa - #.mp4', 2) }, [media(1, 'Alfa', 12)])
  const doc = p.gruppi.find((g: { nome: string }) => g.nome === 'Documentario')
  assert.equal(doc.stato, 'senza')
  const dopo = await p.chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: doc.id, animeId: null }] })
  assert.equal(dopo.gruppi.find((g: { id: string }) => g.id === doc.id).stato, 'ignorato')
  await p.chiama('POST', '/archivio/annulla', { gruppo: doc.id })

  // NAS spento: l'elenco già letto resta, con l'errore indicato.
  rmSync(p.radici.archivio, { recursive: true })
  const spento = await p.chiama('POST', '/archivio/scansiona')
  assert.equal(spento.radici.find((r: { luogo: string }) => r.luogo === 'archivio').errore, 'ENOENT')
  assert.equal(spento.gruppi.length, 2)
  await p.conferma(spento.gruppi.find((g: { nome: string }) => g.nome === 'Alfa'))
  const r = await p.chiama('POST', `/file/${(await p.voce(0)).prossimo.id}/apri`, { come: 'video' })
  assert.equal(r.codice, 404)
  assert.match(r.errore, /non è raggiungibile/)
  assert.equal(p.aperti.length, 0)
})

test('siti: l\'indirizzo si corregge a mano e vale per la ricerca', async () => {
  const p = await prepara({}, [media(1, 'Alfa', 12)])
  const cerca = async () => (await p.chiama('GET', `/anime/${p.id[0].anime}`)).siti.find((s: { id: string }) => s.id === 'animeworld').cerca
  assert.match(await cerca(), /^https:\/\/www\.animeworld\.ac\//)
  // Va bene il nome da solo oppure un indirizzo copiato dal browser.
  for (const [testo, atteso] of [['www.animeworld.so', 'www.animeworld.so'], ['https://animeworld.tv/play/x?a=1', 'animeworld.tv']]) {
    const r = await p.chiama('PUT', '/siti/animeworld', { indirizzo: testo })
    assert.equal(r.siti.find((s: { id: string }) => s.id === 'animeworld').dominio, atteso)
    assert.ok((await cerca()).startsWith(`https://${atteso}/`))
  }
  for (const cattivo of ['javascript:alert(1)', 'animeworld.ac.esempio.com', 'https://animeunity.cv', 'ciao', '', 'https://utente:segreto@']) {
    assert.equal((await p.chiama('PUT', '/siti/animeworld', { indirizzo: cattivo })).codice, 400, cattivo)
  }
  assert.equal((await p.chiama('PUT', '/siti/altro', { indirizzo: 'www.altro.it' })).codice, 400)
  assert.ok((await cerca()).startsWith('https://animeworld.tv/'))
})

test('abbinamento: le stagioni aggiunte dopo prendono gli episodi rimasti fuori', async () => {
  const schede = [media(1, 'Fairy Tail', 12, seguito(2)), media(2, 'Fairy Tail (2014)', 12, seguito(3)), media(3, 'Fairy Tail Final Series', 12)]
  const radici = { locale: join(base, 'ft-l'), archivio: join(base, 'ft-a') }
  for (const r of Object.values(radici)) mkdirSync(r, { recursive: true })
  for (const f of serie('Fairy Tail - #.mp4', 36)) writeFileSync(join(radici.locale, f), '')
  const db = apriDb(':memory:')
  const id = [schede[0], schede[2]].map((m) => { const a = salvaMedia(db, m); creaVisione(db, a, { stato: 'in_corso' }); return a })
  await aggiornaSerie(db, async (_c, ids) => schede.filter((m) => ids.includes(m.id)))
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici, cerca: async (_c, ids) => schede.filter((m) => ids.includes(m.id)), avvia: () => {} })
  const chiama = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    (await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })).json()
  const file = async (a: number) => (await chiama('GET', `/anime/${a}`)).file.map((f: { nome: string; episodio: number }) => `${f.nome.slice(13, 15)}=${f.episodio}`)
  const [g] = (await chiama('POST', '/archivio/scansiona')).gruppi
  const [c] = (await chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId: id[0] }] })).gruppi
  assert.deepEqual([c.avanzi, c.mancanti], [12, [{ da: 13, a: 24, anilistId: 2, titolo: 'Romaji' }].map((m) => ({ ...m, titolo: 'Fairy Tail (2014)' }))])
  // La stagione mancante non sposta le altre: la terza parte comunque dal file 25.
  assert.deepEqual((await file(id[1])).slice(0, 2), ['25=1', '26=2'])
  const { animeId } = await chiama('POST', '/anime', { anilistId: 2, stato: 'da_guardare' })
  assert.deepEqual([(await file(id[0])).length, (await file(animeId))[0], (await file(animeId)).at(-1), (await file(id[1]))[0]], [12, '13=1', '24=12', '25=1'])
  const [dopo] = (await chiama('GET', '/archivio')).gruppi
  assert.deepEqual([dopo.avanzi, dopo.mancanti, dopo.parti.length], [0, [], 3])
})

test('abbinamento: una serie che non copre tutti i file non si completa e non suggerisce stagioni', async () => {
  const schede = [media(1, 'Bleach: Guerra', 12, seguito(2)), media(2, 'Bleach: Separazione', 12, seguito(3)), media(3, 'Bleach: Conflitto', 12)]
  const radici = { locale: join(base, 'bl-l'), archivio: join(base, 'bl-a') }
  for (const r of Object.values(radici)) mkdirSync(r, { recursive: true })
  for (const f of serie('Bleach - #.mp4', 99)) writeFileSync(join(radici.locale, f), '')
  const db = apriDb(':memory:')
  const uno = salvaMedia(db, schede[0])
  creaVisione(db, uno, { stato: 'in_corso' })
  await aggiornaSerie(db, async (_c, ids) => schede.filter((m) => ids.includes(m.id)))
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], radici, cerca: async (_c, ids) => schede.filter((m) => ids.includes(m.id)), avvia: () => {} })
  const chiama = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    (await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })).json()
  const [g] = (await chiama('POST', '/archivio/scansiona')).gruppi
  await chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId: uno }] })
  const { animeId } = await chiama('POST', '/anime', { anilistId: 2, stato: 'da_guardare' })
  assert.deepEqual((await chiama('GET', `/anime/${animeId}`)).file, [])
  const [dopo] = (await chiama('GET', '/archivio')).gruppi
  assert.deepEqual([dopo.avanzi, dopo.mancanti], [87, []])
})

test('scheda: una voce per sottocartella ed episodi mancanti, contando tutti i luoghi', async () => {
  const p = await prepara({
    archivio: ['A-D/Alpha/01 - Inizio/Alpha - 01.mp4', 'A-D/Alpha/01 - Inizio/Alpha - 02.mp4', 'A-D/Alpha/Altro/HD/Alpha - 04.mp4', 'A-D/Alpha/Altro/HD/Alpha - 08.mp4'],
    locale: ['Alpha/Alpha - 05.mp4'],
  }, [media(1, 'Alpha', 12)])
  for (const g of p.gruppi) await p.conferma(g)
  const { luoghi } = await p.chiama('GET', `/anime/${p.id[0].anime}`)
  const nas = luoghi.find((l: { luogo: string }) => l.luogo === 'archivio')
  assert.deepEqual([nas.episodi, nas.assenti, nas.mancano], ['1-8', '3, 6-7, 9-12', [3, 6, 7, 9, 10, 11, 12]], 'la serie è finita: mancano anche gli ultimi')
  assert.deepEqual(nas.cartelle.map((c: { nome: string; dentro: string; episodi: string }) => [c.nome, c.dentro, c.episodi]), [['01 - Inizio', '', '1-2'], ['HD', 'Altro', '4, 8']])
  const casa = luoghi.find((l: { luogo: string }) => l.luogo === 'locale')
  assert.deepEqual([casa.episodi, casa.assenti, casa.cartelle], ['5', '', []])
  const g = (await p.chiama('GET', '/archivio')).gruppi.find((g: { luogo: string }) => g.luogo === 'archivio')
  assert.deepEqual([g.episodi, g.assenti], ['1-8', '3, 6-7'])
  assert.equal((await p.chiama('POST', `/file/${nas.cartelle[1].primo}/apri`, { come: 'cartella' })).codice, 200)
  assert.match(p.aperti[0][1], /Altro.HD.Alpha - 04/)
})

test('file singoli: un OAV nella cartella della stagione si collega senza toccare gli altri', async () => {
  const p = await prepara({ archivio: [
    ...serie('A-D/Alpha/Stagione 01/Alpha - #.mp4', 12), 'A-D/Alpha/Stagione 01/Alpha - OAV 01 - Il Grande Salvataggio.mp4',
    'A-D/Alpha/Stagione 02/Alpha - OAV 02 - Altro.mp4', ...serie('A-D/Alpha/Stagione 02/Alpha - #.mp4', 3, 0),
  ] }, [media(1, 'Alpha', 12), media(2, 'Alpha: Il Grande Salvataggio', 1, { format: 'OVA' }), media(3, 'Alpha 2', 2), media(4, 'Alpha Movie', 1, { format: 'MOVIE' })])
  const file = async (i: number) => (await p.chiama('GET', `/anime/${p.id[i].anime}`)).file.map((f: { nome: string; episodio: number }) => `${f.nome}=${f.episodio}`)
  const due = p.gruppi.find((g: { stagione: number; extra: boolean }) => g.stagione === 2 && !g.extra)
  await p.conferma(due)
  assert.equal((await file(2)).length, 3)
  const { speciali } = await p.chiama('GET', '/archivio')
  assert.deepEqual(speciali.map((s: { animeId: number; nome: string }) => [s.animeId, s.nome]), [[p.id[1].anime, 'Alpha - OAV 01 - Il Grande Salvataggio.mp4']])
  const cerca = async (q: string) => (await p.chiama('GET', `/file?q=${encodeURIComponent(q)}`)).file
  const [oav] = await cerca('salvataggio grande')
  assert.equal(oav.collegato, null)
  assert.equal((await p.chiama('PUT', `/file/${oav.id}/anime`, { animeId: p.id[1].anime, episodio: 2 })).codice, 400)
  assert.equal((await p.chiama('PUT', `/file/${oav.id}/anime`, { animeId: p.id[1].anime, episodio: null })).episodio, 1)
  assert.deepEqual(await file(1), ['Alpha - OAV 01 - Il Grande Salvataggio.mp4=1'])
  // L'episodio 00 della seconda stagione è in realtà il film.
  const zero = (await cerca('stagione 02 00'))[0]
  assert.equal(zero.collegato.animeId, p.id[2].anime)
  await p.chiama('PUT', `/file/${zero.id}/anime`, { animeId: p.id[3].anime, episodio: null })
  assert.deepEqual([(await file(2)).length, await file(3)], [2, ['Alpha - 00.mp4=1']])
  // I collegamenti resistono alla scansione e si tolgono uno per uno.
  const dopo = await p.chiama('POST', '/archivio/scansiona')
  assert.deepEqual([dopo.speciali, (await file(1)).length, (await file(3)).length], [[], 1, 1])
  await p.chiama('PUT', `/file/${zero.id}/anime`, { animeId: null, episodio: null })
  assert.deepEqual([(await file(2)).length, (await file(3)).length], [3, 0])
  // Rinominato a mano, resta collegato.
  const r = await p.chiama('GET', `/anime/${p.id[1].anime}/rinomina?etichette=false`)
  assert.match(r.righe[0].blocco, /a mano/)
  assert.equal((await p.chiama('POST', `/anime/${p.id[1].anime}/rinomina`, { file: [{ id: oav.id, nome: 'Alpha - OAV 01 - Nuovo nome' }] })).fatti, 1)
  assert.deepEqual(await file(1), ['Alpha - OAV 01 - Nuovo nome.mp4=1'])
})

test('file singoli: l\'episodio arrivato dopo prosegue la numerazione di quello già collegato da solo', async () => {
  const p = await prepara({ archivio: ['A-D/Alpha/OAV/07 - Altro.mp4', 'A-D/Alpha/OAV/08 - Il Libro (parte 1).mp4'] },
    [media(1, 'Alpha: Il Libro', 2, { format: 'OVA' }), media(2, 'Alpha OVA', 1, { format: 'OVA' })])
  for (const [q, i] of [['altro', 1], ['libro', 0]] as const) {
    const [f] = (await p.chiama('GET', `/file?q=${q}`)).file
    assert.equal((await p.chiama('PUT', `/file/${f.id}/anime`, { animeId: p.id[i].anime, episodio: null })).episodio, 1)
  }
  writeFileSync(join(p.radici.archivio, 'A-D/Alpha/OAV/09 - Il Libro (parte 2).mp4'), '')
  const [g] = (await p.chiama('POST', '/archivio/scansiona')).gruppi
  assert.equal(g.episodi, '9')
  await p.chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId: p.id[0].anime }] })
  const s = await p.chiama('GET', `/anime/${p.id[0].anime}`)
  assert.deepEqual(s.file.map((f: { nome: string; episodio: number }) => `${f.nome}=${f.episodio}`), ['08 - Il Libro (parte 1).mp4=1', '09 - Il Libro (parte 2).mp4=2'])
  assert.deepEqual([s.luoghi[0].mancano, s.versioni], [[], []])
  assert.equal((await p.voce(0)).mancano, null)
})

test('numerazione unica: i file 13-25 sono la seconda parte, non di nuovo la prima', async () => {
  const lega = (prima: number | null, dopo: number | null): Partial<Media> => ({ relations: { edges: [
    ...(prima ? [{ relationType: 'PREQUEL', node: { id: prima, type: 'ANIME', format: 'TV', seasonYear: 2020, title: { romaji: 'x' } } }] : []),
    ...(dopo ? [{ relationType: 'SEQUEL', node: { id: dopo, type: 'ANIME', format: 'TV', seasonYear: 2021, title: { romaji: 'x' } } }] : []),
  ] } })
  const schede = [media(1, 'Spia', 12, lega(null, 2)), media(2, 'Spia Part 2', 13, lega(1, 3)), media(3, 'Spia Season 2', 12, lega(2, null))]
  const parti = (g: { parti: { titolo: string; da: number; scarto: number }[] }) => g.parti.map((x) => [x.titolo, x.da, x.scarto])
  const p = await prepara({ archivio: serie('R-Z/Spia/Spia - #.mp4', 12), locale: serie('Spia Part 2/Spia_Ep_#_SUB_ITA.mp4', 13, 13) }, schede)
  const g = p.gruppi.find((x: { luogo: string }) => x.luogo === 'locale')
  assert.deepEqual(parti(g), [['Spia Part 2', 13, 12]])
  const episodi = async () => (await p.chiama('GET', `/anime/${p.id[1].anime}`)).file.map((f: { episodio: number }) => f.episodio)
  // Confermando la proposta, oppure scegliendo a mano la prima o la seconda parte.
  for (const i of [1, 0]) {
    await p.chiama('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId: p.id[i].anime }] })
    assert.deepEqual(await episodi(), Array.from({ length: 13 }, (_, k) => k + 1))
  }
  assert.equal((await p.voce(1)).mancano, null)
  // Manca il primo file: gli altri restano al loro posto. E oltre la seconda parte si passa alla stagione dopo.
  const q = await prepara({ locale: serie('Spia Part 2/Spia_Ep_#.mp4', 24, 14) }, schede)
  assert.deepEqual(parti(q.gruppi[0]), [['Spia Part 2', 13, 12], ['Spia Season 2', 26, 25]])
  // Se la parte precedente non è nota, i file numerati di seguito sono della voce scelta, non di quella dopo.
  const r = await prepara({ locale: serie('Spia/Spia_Ep_#.mp4', 12, 13) }, [media(5, 'Spia', 12, lega(99, 6)), media(6, 'Spia Season 2', 12, lega(5, null))])
  assert.deepEqual(parti(r.gruppi[0]), [['Spia', 13, 12]])
})

test('file convertiti: cambia solo l\'estensione, id e collegamento restano', async () => {
  const p = await prepara({ archivio: ['Zeta/Zeta - 01.mp4', 'Zeta/Zeta - 02.mp4', 'Altro/Strano - 07.mp4'] }, [media(1, 'Zeta', 3)])
  await p.conferma(p.gruppi[0].nome === 'Zeta' ? p.gruppi[0] : p.gruppi[1])
  const converti = (f: string, tipo = '.mkv') => renameSync(join(p.radici.archivio, f), join(p.radici.archivio, f.replace(/\.[^.]+$/, tipo)))
  // Il terzo episodio è collegato da solo.
  const strano = async () => (await p.chiama('GET', '/file?q=strano')).file[0]
  const { id: solo } = await strano()
  assert.equal((await p.chiama('PUT', `/file/${solo}/anime`, { animeId: p.id[0].anime, episodio: 3 })).codice, 200)

  // Senza rileggere le cartelle: si apre il file nuovo.
  const { id } = (await p.voce(0)).prossimo
  converti('Zeta/Zeta - 01.mp4')
  assert.equal((await p.chiama('POST', `/file/${id}/apri`, { come: 'cartella' })).codice, 200)
  assert.match(p.aperti[0].join(' '), /Zeta - 01\.mkv/)
  assert.equal((await p.voce(0)).prossimo.id, id)

  // Rileggendo: stesso id.
  converti('Zeta/Zeta - 01.mkv', '.avi')
  converti('Zeta/Zeta - 02.mp4')
  converti('Altro/Strano - 07.mp4')
  await p.chiama('POST', '/archivio/scansiona')
  assert.equal((await p.voce(0)).prossimo.id, id)
  const dopo = await strano()
  assert.deepEqual([dopo.id, dopo.nome, dopo.collegato?.animeId, dopo.collegato?.episodio], [solo, 'Strano - 07.mkv', p.id[0].anime, 3])

  // Con due candidati non si indovina.
  converti('Zeta/Zeta - 01.avi', '.mkv')
  writeFileSync(join(p.radici.archivio, 'Zeta/Zeta - 01.mp4'), '')
  assert.equal((await p.chiama('POST', `/file/${id}/apri`, { come: 'cartella' })).codice, 404)
})

test('file con più episodi: un file solo per tutti, senza falsi mancanti', async () => {
  const leggi = (f: string) => { const l = leggiPercorso(f)!; return [l.episodio, l.fino] }
  assert.deepEqual(leggi('Z/Zeta - 65-66 - Uno & Due.mp4'), [65, 66])
  assert.deepEqual(leggi('Z/Zeta - 87-88-89 - Tre.mp4'), [87, 89])
  assert.deepEqual(leggi('Z/Zeta - 6x099+100 - Due.mp4'), [99, 100])
  assert.deepEqual(leggi('Z/Zeta - 1x02 - 3-400.mp4'), [2, 2])
  assert.deepEqual(leggi('Z/Zeta - Movie 02 - 3D Bonds.mp4'), [2, 2])
  assert.deepEqual(leggi('Z/Zeta - 05-07 - Salto.mp4'), [5, 5])
  const p = await prepara({ archivio: ['Zeta/Zeta - 01.mp4', 'Zeta/Zeta - 02-03 - Due & Tre.mp4', 'Zeta/Zeta - 05.mp4'] }, [media(1, 'Zeta', 6)])
  await p.conferma(p.gruppi[0])
  assert.deepEqual([p.gruppi[0].episodi, p.gruppi[0].assenti], ['1-5', '4'])
  const s = await p.chiama('GET', `/anime/${p.id[0].anime}`)
  assert.deepEqual(s.file.map((f: { episodio: number; da: number; fino: number }) => [f.episodio, f.da, f.fino]), [[1, 1, 1], [2, 2, 3], [3, 2, 3], [5, 5, 5]])
  assert.equal(s.file[1].id, s.file[2].id)
  assert.deepEqual((await p.voce(0)).mancano, { luogo: 'archivio', quanti: 2, episodi: '4, 6' })
})

test('avviso episodi mancanti: solo per le serie finite', async () => {
  const p = await prepara({ locale: [...serie('Eta/Eta - #.mp4', 3), ...serie('Iota/Iota - #.mp4', 3), ...serie('Teta/Teta - #.mp4', 3)] },
    [media(1, 'Eta', 4), media(2, 'Iota', 4, { status: 'RELEASING' }), media(3, 'Teta', 3)])
  for (const g of p.gruppi) await p.conferma(g)
  assert.deepEqual([(await p.voce(0)).mancano, (await p.voce(1)).mancano, (await p.voce(2)).mancano], [{ luogo: 'locale', quanti: 1, episodi: '4' }, null, null])
})

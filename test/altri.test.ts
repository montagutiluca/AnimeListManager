import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { creaAltri, elencoOpere, scegli, type Candidato } from '../server/altri.ts'
import { salvaMedia, type Media } from '../server/anilist.ts'
import { creaApp } from '../server/app.ts'
import { ritrova } from '../server/archivio.ts'
import { apriDb } from '../server/db.ts'
import { discoDiretto, leggiAltre } from '../server/disco.ts'
import { creaVisione } from '../server/lista.ts'
import { leggiVideo } from '../server/nomiVideo.ts'
import { ricalcola } from '../server/altri.ts'
import { sigla, elencaEpisodi, inFila } from '../server/stagioniVideo.ts'

const base = mkdtempSync(join(tmpdir(), 'alm-altri-'))
after(() => rmSync(base, { recursive: true, force: true }))

const c = (id: number, titolo: string, x: Partial<Candidato> = {}): Candidato => ({
  tipo: 'movie', id, titolo, originale: null, anno: 2000, copertina: null, trama: null, voti: 500, animazione: false, documentario: false, giapponese: false, ...x,
})

/** TMDB in memoria. `richieste` serve a controllare che cosa esce dall'app. */
function tmdbFinto(film: Record<number, any>, serie: Record<number, any>) {
  const richieste: string[] = []
  const chiedi = async (percorso: string, _lingua: string, altro: Record<string, string> = {}) => {
    richieste.push(`${percorso} ${altro.query ?? ''}`.trim())
    const [, a, b] = percorso.split('/')
    const archivio = (percorso.includes('movie') ? film : serie) as Record<string, any>
    if (a === 'search') {
      const q = altro.query.toLowerCase()
      return { results: Object.entries(archivio).filter(([, x]) => (x.title ?? x.name).toLowerCase().includes(q)).map(([id, x]) => ({ id: Number(id), vote_count: 500, genre_ids: [], ...x })) }
    }
    const x = archivio[b]
    if (!x) return null
    const stagioni = Object.fromEntries((altro.append_to_response ?? '').split(',').filter(Boolean).map((s) => [s, {
      episodes: Array.from({ length: x.quanti[Number(s.split('/')[1]) - 1] }, (_, i) => ({ episode_number: i + 1, name: `${s} n. ${i + 1}`, overview: 'Trama', air_date: '2001-01-01' })),
    }]))
    return { status: x.quanti ? 'Ended' : 'Released', genres: [{ name: 'Dramma' }], seasons: (x.quanti ?? []).map((_: number, i: number) => ({ season_number: i + 1 })), ...x, ...stagioni }
  }
  return { chiedi, richieste }
}

let giro = 0
function prepara(file: string[], tmdb = tmdbFinto({}, {})) {
  const radice = join(base, String(++giro))
  const radici = { locale: join(radice, 'pc'), archivio: join(radice, 'Cartoni') }
  const metti = (f: string) => { const x = join(radice, f); mkdirSync(dirname(x), { recursive: true }); writeFileSync(x, 'video') }
  for (const l of ['pc', 'Cartoni', 'Film', 'Telefilm']) mkdirSync(join(radice, l), { recursive: true })
  file.forEach(metti)
  const db = apriDb(':memory:')
  db.prepare("INSERT INTO impostazione (chiave, valore) VALUES ('tmdb', 'prova')").run()
  const disco = discoDiretto(radici, () => {}, undefined, undefined, { Film: join(radice, 'Film'), Telefilm: join(radice, 'Telefilm') })
  const altri = creaAltri(db, { chiedi: () => tmdb.chiedi, mappa: async () => new Map([[523, { tipo: 'movie' as const, id: 8, stagione: null }]]),
    cerca: async (_, ids) => ids.map((id) => media(id, 'Tonari no Totoro', 1)) })
  const app = creaApp(db, { dist: 'inesistente', hostAmmessi: ['localhost'], disco, altri, cerca: async () => [] })
  const chiama = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api${url}`, payload, headers: { host: 'localhost' } })
    return { codice: r.statusCode, corpo: r.json() }
  }
  return { db, disco, altri, chiama, radice, metti }
}
const media = (id: number, romaji: string, episodes: number): Media => ({
  id, idMal: id, title: { romaji, english: null }, format: 'MOVIE', status: 'FINISHED', episodes, seasonYear: 1988, season: null,
  coverImage: null, description: null, genres: [], nextAiringEpisode: null, relations: null,
})
const stagione = (cartella: string, n: number, quanti: number, da = 1) => Array.from({ length: quanti }, (_, i) => `Telefilm/${cartella}/Serie 0${n}/${cartella} - ${n}x${String(da + i).padStart(2, '0')} - Titolo.mkv`)

test('legge serie, film e video personali dal percorso', () => {
  const v = (p: string) => { const x = leggiVideo(p, { private: ['Film/Zio'] })!; return [x.titolo, x.serie, x.stagione, x.episodio, x.fino, x.genere] }
  assert.deepEqual(v('Telefilm/A-D/Lost/Serie 02/Lost - 2x05 - Titolo.avi'), ['Lost', true, 2, 5, 5, null])
  assert.deepEqual(v('Telefilm/A-D/Lost/Serie 02/Lost - 2x05-06 - Titolo.avi'), ['Lost', true, 2, 5, 6, null])
  assert.deepEqual(v('Telefilm/E-H/Fantasmi/Serie 5/Fantasmi - 5.14 Coincidenze.avi'), ['Fantasmi', true, 5, 14, 14, null])
  assert.deepEqual(v('Film/Azione/Blade Runner 2049.mkv').slice(0, 2), ['Blade Runner 2049', false])
  assert.deepEqual(v('Film/Teatro/Comico/Lo spettacolo.mkv').at(-1), 'spettacolo')
  assert.deepEqual(v('Film/Amatoriali/Gita al mare.mp4'), ['Gita al mare', false, 1, null, null, 'amatoriale'])
  assert.deepEqual(v('Film/Zio/Il matrimonio.mp4').at(-1), 'amatoriale')
  assert.equal(leggiVideo('Telefilm/Lost/Serie 1/disco.ISO')?.serie, true)
  assert.equal(leggiVideo('Film/leggimi.txt'), null)
})

test('uno speciale "(S1)" sta prima dell\'episodio e non ne prende il posto', async () => {
  const v = (f: string) => { const x = leggiVideo(`Telefilm/A-D/Rotta/Stagione 02/${f}.mp4`)!; return [x.stagione, x.episodio, x.fino, x.speciale] }
  assert.deepEqual(v('Rotta - 2x03 (S1) - Il faro'), [2, 2, 2, true])
  assert.deepEqual(v('Rotta - 2x03 (s12) - Il faro'), [2, 2, 2, true])
  assert.deepEqual(v('Rotta - 2x01 (S1) - Il faro'), [2, 0, 0, true])
  // Il resto non cambia: numeri tra parentesi nel titolo ed episodi normali.
  assert.deepEqual(v('Rotta - 2x03 - Il faro (S1)'), [2, 3, 3, false])
  assert.deepEqual(v('Rotta - 2x03 (1) - Il faro'), [2, 3, 3, false])

  const tmdb = tmdbFinto({}, { 7: { name: 'Lost', original_name: 'Lost', first_air_date: '2004-01-01', overview: '', quanti: [2, 3] } })
  const { db, altri, chiama } = prepara([...stagione('Lost', 1, 2), ...stagione('Lost', 2, 2),
    ...['2x01 (S1) - Prologo', '2x02 (S2) - Seconda', '2x02 (S1) - Prima', '2x03 (S1) - Il ponte'].map((n) => `Telefilm/Lost/Serie 02/Lost - ${n}.mkv`)], tmdb)
  await chiama('POST', '/altri/scansiona')
  await altri.cerca()
  await chiama('POST', '/altri/conferma', { scelte: [{ chiave: elencoOpere(db)[0].chiave, come: 'tmdb', tmdb: { tipo: 'tv', id: 7 } }] })
  await altri.aggiorna()
  const [x] = (await chiama('GET', '/lista')).corpo.visioni
  // Il 2x03 non c'è: lo speciale che lo precede non lo sostituisce.
  assert.deepEqual([x.anime.episodi, x.mancano.episodi], [5, '2x03'])
  const s = (await chiama('GET', `/anime/${x.anime_id}`)).corpo
  assert.deepEqual(s.file.map((f: { episodio: number; nome: string }) => [f.episodio, f.nome.slice(7, 11)]), [[1, '1x01'], [2, '1x02'], [3, '2x01'], [4, '2x02']])
  assert.deepEqual(s.versioni, [])
  assert.deepEqual(s.riepiloghi.map((r: { episodio: number; stagione: number; nome: string }) => [r.episodio, r.stagione, r.nome.slice(19, -4)]), [[2, 2, 'Prologo'], [3, 2, 'Prima'], [3, 2, 'Seconda'], [4, 2, 'Il ponte']])
})

test('sicuro solo se il titolo coincide e non ci sono omonimi altrettanto noti', () => {
  const v = (titolo: string, x = {}) => ({ titolo, altri: [], deboli: [], anno: null, ...x })
  assert.equal(scegli(v('Aladdin'), [c(1, 'Aladdin', { voti: 9000 }), c(2, 'Aladdin', { voti: 8000 })]).sicuro, false)
  assert.equal(scegli(v('Hook'), [c(1, 'Hook', { voti: 9000 }), c(2, 'Hook', { voti: 3 })]).sicuro, true)
  // Il numero del seguito conta, anche scritto in numeri romani.
  assert.equal(scegli(v('Shrek 3'), [c(1, 'Shrek', { voti: 20000 }), c(3, 'Shrek 3 terzo', { voti: 100 })]).scelto?.id, 3)
  assert.equal(scegli(v('Il dono - Parte I'), [c(2, 'Il dono - Parte 2'), c(1, 'Il dono - Parte 1')]).scelto?.id, 1)
  assert.equal(scegli(v('Fantasia'), [c(1, 'Fantasia 2000')]).sicuro, false)
  assert.equal(scegli(v('Hook'), [c(1, 'Tutt\'altro')]).scelto, null)
  // Un film che deve ancora uscire non può essere già tra i file.
  assert.equal(scegli(v('Hook'), [c(1, 'Hook', { anno: 2999 })]).scelto, null)
})

test('numeri di seguito tra le stagioni', () => {
  const s = inFila([{ numero: 2, episodi: 3 }, { numero: 1, episodi: 2 }, { numero: 3, episodi: 2 }])
  assert.deepEqual([1, 2, 3, 5, 6, 9].map((n) => sigla(s, n)), ['1x01', '1x02', '2x01', '2x03', '3x01', '9'])
  assert.equal(elencaEpisodi(s, [2, 3, 5, 6, 7]), '1x02, 2x01, 2x03, stagione 3')
  assert.deepEqual(leggiAltre('Film=/film, Telefilm=/telefilm,rotto,@x=/y'), { Film: '/film', Telefilm: '/telefilm' })
})

test('serie: dalla cartella alla scheda, con le stagioni e gli episodi mancanti', async () => {
  const tmdb = tmdbFinto({}, { 7: { name: 'Lost', original_name: 'Lost', first_air_date: '2004-01-01', overview: 'Un\'isola.', quanti: [3, 4, 2] } })
  const { db, altri, chiama, metti } = prepara([...stagione('Lost', 1, 3), ...stagione('Lost', 2, 2), 'Telefilm/Lost/Speciali/Lost - 0x01 - Dietro le quinte.mkv', 'Telefilm/Lost/Serie 03/Lost - Serie 03.iso'], tmdb)
  await chiama('POST', '/altri/scansiona')
  assert.deepEqual(elencoOpere(db).map((o) => [o.titolo, o.serie, o.quanti, o.dischi, o.stato]), [['Lost', true, 7, 1, 'nuova']])
  await altri.cerca()
  const [o] = elencoOpere(db)
  assert.deepEqual([o.stato, o.tipo, o.scelto?.id], ['sicura', 'telefilm', 7])
  assert.equal((await chiama('POST', '/altri/conferma', { scelte: [{ chiave: o.chiave, come: 'tmdb', tmdb: { tipo: 'tv', id: 7 } }] })).codice, 200)
  await altri.aggiorna()
  const lista = async () => (await chiama('GET', '/lista')).corpo.visioni
  let [v] = await lista()
  assert.deepEqual([v.anime.titolo, v.anime.tipo, v.stato, v.anime.episodi], ['Lost', 'telefilm', 'da_guardare', 9])
  assert.ok(v.anime.anilistId < 0)
  // La terza stagione sta su disco: c'è, anche se non si apre.
  assert.deepEqual(v.mancano, { luogo: 'archivio', quanti: 2, episodi: '2x03-2x04' })
  const scheda = (await chiama('GET', `/anime/${v.anime_id}`)).corpo
  assert.equal(scheda.sinossi, 'Un\'isola.')
  assert.equal(scheda.episodi[3].titolo, 'season/2 n. 1')
  assert.deepEqual(scheda.file.map((f: { episodio: number }) => f.episodio).sort(), [1, 2, 3, 4, 5])
  assert.equal(scheda.riepiloghi.length, 1)
  assert.deepEqual(scheda.dischi, [{ stagione: 3, nome: 'Lost - Serie 03.iso' }])
  assert.equal(scheda.soloLettura, true)
  // Un episodio nuovo si collega da solo.
  metti('Telefilm/Lost/Serie 02/Lost - 2x03 - Titolo.mkv')
  await chiama('POST', '/altri/scansiona')
  ;[v] = await lista()
  assert.equal(v.mancano.episodi, '2x04')
  // Se la prima stagione si allunga, ciò che è stato visto resta sullo stesso episodio.
  await chiama('PATCH', `/visioni/${v.id}`, { episodio: 5 })
  await chiama('PATCH', `/altri/${v.anime_id}`, { stagioni: [{ numero: 1, episodi: 10 }], titolo: 'Perduti', anno: 2005 })
  ;[v] = await lista()
  assert.deepEqual([v.episodio, v.anime.titolo, v.anime.anno, v.anime.stagioni[1].primo], [12, 'Perduti', 2005, 11])
  // Eliminata la scheda, i file tornano da abbinare.
  await chiama('DELETE', `/visioni/${v.id}`)
  assert.equal(elencoOpere(db).length, 1)
})

test('una cartella sola numerata di seguito si distribuisce sulle stagioni', async () => {
  const tmdb = tmdbFinto({}, { 5: { name: 'Eroi', quanti: [5, 5, 5] } })
  const { db, altri, chiama } = prepara(Array.from({ length: 12 }, (_, i) => `Cartoni/Eroi/Eroi - ${String(i + 1).padStart(2, '0')}.mp4`), tmdb)
  await chiama('POST', '/archivio/scansiona')
  assert.equal(elencoOpere(db).length, 0)
  const gruppo = (await chiama('GET', '/archivio')).corpo.gruppi[0].id
  assert.equal((await chiama('POST', '/altri/gruppi', { gruppi: [gruppo], si: true })).corpo.gruppi.length, 0)
  await altri.cerca()
  await altri.conferma([{ chiave: elencoOpere(db)[0].chiave, come: 'tmdb', tmdb: { tipo: 'tv', id: 5 } }])
  await altri.aggiorna()
  const [v] = (await chiama('GET', '/lista')).corpo.visioni
  assert.deepEqual([v.anime.episodi, v.mancano.episodi], [15, '3x03-3x05'])
})

test('film: versioni nella stessa scheda, anime tra gli anime, personali mai cercati', async () => {
  const tmdb = tmdbFinto({ 1: { title: 'Hook', release_date: '1991-01-01' }, 8: { title: 'Totoro', original_language: 'ja', genre_ids: [16] } }, {})
  const { db, altri, chiama } = prepara(['Film/Azione/Hook 720p.mkv', 'Film/Azione/Hook Full HD.mkv', 'Film/Animazione/Totoro.mkv', 'Film/Amatoriali/Gita segreta.mp4'], tmdb)
  await chiama('POST', '/altri/scansiona')
  await altri.cerca()
  assert.equal(tmdb.richieste.some((r) => /gita/i.test(r)), false)
  // Nemmeno se li si indica a mano.
  await altri.cerca(elencoOpere(db).filter((o) => o.privata).map((o) => o.chiave))
  assert.equal(tmdb.richieste.some((r) => /gita/i.test(r)), false)
  const o = Object.fromEntries(elencoOpere(db).map((x) => [x.titolo, x]))
  assert.deepEqual([o.Hook.quanti, o['Gita segreta'].tipo, o.Totoro.anime], [2, 'amatoriale', { animeId: null, anilistId: 523, titolo: 'Totoro' }])
  const { corpo } = await chiama('POST', '/altri/conferma', { scelte: [
    { chiave: o.Hook.chiave, come: 'tmdb', tmdb: { tipo: 'movie', id: 1 } }, { chiave: o.Totoro.chiave, come: 'anime', anilistId: 523 }, { chiave: o['Gita segreta'].chiave, come: 'mano' },
  ] })
  assert.equal(corpo.schede.length, 3)
  await altri.aggiorna()
  const { visioni } = (await chiama('GET', '/lista')).corpo
  const tipi = Object.fromEntries(visioni.map((v: any) => [v.anime.titolo, v.anime.tipo]))
  assert.deepEqual(tipi, { Hook: 'film', 'Tonari no Totoro': 'anime', 'Gita segreta': 'amatoriale' })
  const hook = visioni.find((v: any) => v.anime.titolo === 'Hook')
  assert.equal((await chiama('GET', `/anime/${hook.anime_id}`)).corpo.versioni.length, 2)
  // Le statistiche degli anime non cambiano.
  const { prima } = (await chiama('PATCH', '/visioni', { visioni: [hook.id], stato: 'completato' })).corpo
  assert.equal((await chiama('GET', '/statistiche')).corpo.periodi[0].finiti, 0)
  assert.equal((await chiama('GET', '/statistiche?altri=true')).corpo.periodi[0].finiti, 1)
  await chiama('PUT', '/visioni/posizioni', { visioni: prima })
  assert.equal((await chiama('GET', '/lista')).corpo.visioni.find((v: any) => v.id === hook.id).stato, 'da_guardare')
})

test('film e telefilm convertiti: cambia solo l\'estensione, id e collegamento restano', async () => {
  const tmdb = tmdbFinto({ 1: { title: 'Hook', release_date: '1991-01-01' } }, { 7: { name: 'Lost', quanti: [2] } })
  const vecchi = ['Film/Azione/Hook 720p.avi', 'Film/Azione/Hook Full HD.wmv', 'Telefilm/Lost/Serie 01/Lost - 1x01 - Uno.avi', 'Telefilm/Lost/Serie 01/Lost - 1x02 - Due.avi']
  const { db, altri, disco, chiama, radice, metti } = prepara(vecchi, tmdb)
  await chiama('POST', '/altri/scansiona')
  await altri.cerca()
  const o = Object.fromEntries(elencoOpere(db).map((x) => [x.titolo, x]))
  await chiama('POST', '/altri/conferma', { scelte: [
    { chiave: o.Hook.chiave, come: 'tmdb', tmdb: { tipo: 'movie', id: 1 } }, { chiave: o.Lost.chiave, come: 'tmdb', tmdb: { tipo: 'tv', id: 7 } },
  ] })
  await altri.aggiorna()
  const converti = (f: string, tipo: string) => renameSync(join(radice, f), join(radice, f.replace(/\.[^.]+$/, tipo)))
  const file = () => (db.prepare(`SELECT f.id, f.percorso, COALESCE(s.anime_id, b.anime_id) AS anime FROM file f LEFT JOIN file_singolo s ON s.luogo = f.luogo AND s.percorso = f.percorso
    LEFT JOIN abbinamento b ON b.gruppo = f.gruppo ORDER BY f.id`).all() as { id: number; percorso: string; anime: number | null }[]).map((f) => ({ ...f }))
  const prima = file()
  assert.ok(prima.length === 4 && prima.every((f) => f.anime))

  // Senza rileggere le cartelle: si trova il file nuovo.
  converti(vecchi[0], '.mkv')
  const hook = prima.find((f) => f.percorso.includes('720p'))!
  assert.match(await ritrova(db, disco, 'archivio', hook.percorso) ?? '', /^@Film.Azione.Hook 720p\.mkv$/)
  assert.deepEqual(file().map((f) => [f.id, f.anime]), prima.map((f) => [f.id, f.anime]))

  // Rileggendo: stessi id, stesse schede, niente da abbinare di nuovo.
  for (const f of vecchi.slice(1)) converti(f, '.mkv')
  await chiama('POST', '/altri/scansiona')
  assert.deepEqual(file(), prima.map((f) => ({ ...f, percorso: f.percorso.replace(/\.(avi|wmv)$/, '.mkv') })))
  assert.equal(elencoOpere(db).length, 0)
  assert.equal((db.prepare('SELECT count(*) AS n FROM file_singolo').get() as { n: number }).n, 2)

  // Con due candidati non si indovina.
  rmSync(join(radice, 'Film/Azione/Hook 720p.mkv'))
  for (const t of ['mp4', 'avi']) metti(`Film/Azione/Hook 720p.${t}`)
  assert.equal(await ritrova(db, disco, 'archivio', file().find((f) => f.id === hook.id)!.percorso), null)
})

test('le cartelle aggiuntive sono in sola lettura', async () => {
  const { db, disco, chiama, radice } = prepara(['Film/Azione/Hook.mkv'])
  await chiama('POST', '/altri/scansiona')
  const f = join('@Film', 'Azione', 'Hook.mkv')
  const no = /sola lettura/
  await assert.rejects(disco.sposta('archivio', f, join('@Film', 'Azione', 'Altro.mkv')), no)
  await assert.rejects(disco.copia('archivio', f, 'locale', 'Hook.mkv'), no)
  await assert.rejects(disco.elimina(f, 'x'), no)
  await assert.rejects(disco.cestina(f, {} as never), no)
  await assert.rejects(disco.concludi('archivio', f, 'x'), no)
  assert.ok(existsSync(join(radice, 'Film/Azione/Hook.mkv')))
  // Se la cartella sparisce restano i file già noti.
  rmSync(join(radice, 'Film'), { recursive: true })
  const { corpo } = await chiama('POST', '/altri/scansiona')
  assert.ok(corpo.radici.find((r: any) => r.nome === 'Film').errore)
  assert.equal(corpo.opere.length, 1)
  assert.equal((db.prepare("SELECT count(*) AS n FROM file WHERE percorso LIKE '@%'").get() as { n: number }).n, 1)
})

test('ricalcola non tocca gli anime', () => {
  const db = apriDb(':memory:')
  const id = salvaMedia(db, { ...media(1, 'Uno', 12), format: 'TV' })
  creaVisione(db, id, { stato: 'in_corso' })
  ricalcola(db, id)
  assert.equal((db.prepare('SELECT episodi FROM anime WHERE id = ?').get(id) as { episodi: number }).episodi, 12)
})

test('cartoni nelle cartelle degli anime: rinomina e spostamento tengono conto delle stagioni', async () => {
  const tmdb = tmdbFinto({}, { 5: { name: 'Drago', quanti: [3, 3] } })
  const nas = [1, 2, 3].map((n) => `Cartoni/A-D/Drago/Serie 01/Drago - 1x0${n} - Uno.mkv`)
  const { db, altri, chiama } = prepara([...nas, 'pc/Drago S2/Drago_S2_Ep_01.mkv', 'pc/Drago S2/Drago_S2_Ep_02.mkv'], tmdb)
  await chiama('POST', '/archivio/scansiona')
  const { gruppi } = (await chiama('GET', '/archivio')).corpo
  await chiama('POST', '/altri/gruppi', { gruppi: gruppi.map((g: { id: string }) => g.id), si: true })
  await altri.cerca()
  assert.deepEqual(elencoOpere(db).map((o) => [o.titolo, o.quanti]), [['Drago', 5]])
  await altri.conferma([{ chiave: elencoOpere(db)[0].chiave, come: 'tmdb', tmdb: { tipo: 'tv', id: 5 } }])
  await altri.aggiorna()
  const [v] = (await chiama('GET', '/lista')).corpo.visioni
  assert.deepEqual(v.luoghi.sort(), ['archivio', 'locale'])
  const r = await chiama('GET', `/anime/${v.anime_id}/archivia`)
  assert.deepEqual([r.corpo.cartella ?? r.corpo.scelta?.cartella, r.corpo.file?.map((f: { nuovo: string }) => f.nuovo)], [join('A-D', 'Drago'),
    [join('Serie 02', 'Drago - 2x01 - season-2 n. 1.mkv'), join('Serie 02', 'Drago - 2x02 - season-2 n. 2.mkv')]])
  const n = await chiama('GET', `/anime/${v.anime_id}/rinomina`)
  const righe = n.corpo.righe.filter((f: { luogo: string }) => f.luogo === 'locale')
  assert.deepEqual(righe.map((f: { nuovo: string; blocco: string | null }) => [f.nuovo, f.blocco]), [['Drago - 2x01 - season-2 n. 1', null], ['Drago - 2x02 - season-2 n. 2', null]])
  // Rinominati restano collegati allo stesso episodio, anche dopo una nuova lettura.
  await chiama('POST', `/anime/${v.anime_id}/rinomina`, { file: righe.map((f: { id: number; nuovo: string }) => ({ id: f.id, nome: f.nuovo })) })
  await chiama('POST', '/archivio/scansiona')
  const dopo = (await chiama('GET', `/anime/${v.anime_id}`)).corpo.file.filter((f: { luogo: string }) => f.luogo === 'locale')
  assert.deepEqual(dopo.map((f: { episodio: number }) => f.episodio), [4, 5])
})

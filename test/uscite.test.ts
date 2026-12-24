import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apriDb } from '../server/db.ts'
import { leggiLista } from '../server/lista.ts'
import { conUscite, creaUscite, daAvvisare, leggiAggiornati, leggiFeed, type Scarica } from '../server/uscite.ts'

const ORA = 3_600_000
const data = (ore: number) => new Date(Date.now() - ore * ORA).toUTCString()
const aw = (nome: string, slug: string, n: string, ore: number, dub = false) => `<item><title><![CDATA[${nome} Ep. ${n}]]></title><link>https://www.animeworld.ac/play/${slug}.AbC/x${n}</link><pubDate>${data(ore)}</pubDate><episode:number>${n}</episode:number><anime:name>${nome}</anime:name><anime:dub>${dub}</anime:dub></item>`
const as = (nome: string, slug: string, n: string, ore: number) => `<item><title>${nome} - Episodio ${n}</title><link>https://www.animesaturn.net/episode/${slug}/ep-${n}</link><pubDate>${data(ore)}</pubDate><category>${nome}</category></item>`
const agg = (nome: string, slug: string, n: string, dub = false) => `<div class="item"><a href="/play/${slug}.AbC/z${n}" class="poster"><img alt="${nome}" />${dub ? '<div class="dub">DUB</div>' : ''}<div class="ep"> Ep ${n} </div></a></div>`
const rss = (...x: string[]) => `<?xml version="1.0"?><rss xmlns:anime="a" xmlns:episode="b" version="2.0"><channel><title>x</title>${x.join('')}</channel></rss>`

function prepara(righe: { id: number; visto: number; episodi: number | null; stato?: string; uscita?: string; lingua?: string }[]) {
  const db = apriDb(':memory:')
  for (const r of righe) {
    db.prepare("INSERT INTO anime (id, anilist_id, mal_id, titolo, episodi, stato_uscita, aggiornato_il) VALUES (?,?,?,?,?,?,0)").run(r.id, r.id * 10, r.id * 100, `Serie ${r.id}`, r.episodi, r.uscita ?? 'RELEASING')
    db.prepare('INSERT INTO visione (anime_id, stato, episodio, lingua, creata_il) VALUES (?,?,?,?,0)').run(r.id, r.stato ?? 'in_corso', r.visto, r.lingua ?? null)
  }
  return db
}
const nuovi = (db: ReturnType<typeof apriDb>) => Object.fromEntries(conUscite(db, leggiLista(db)).map((v) => [v.anime_id, v.nuovo && `${v.nuovo.episodio}${v.nuovo.dub ? ' ita' : ''} ${v.nuovo.siti.map((s) => s.nome).join('+')}`]))

test('feed: numeri doppi, intermedi e voci rovinate', () => {
  const v = leggiFeed('animeworld', rss(aw('A', 'a', '11-12', 1), aw('B', 'b', '9.5', 1), aw('C (ITA)', 'c', '3', 1), '<item><title>x</title><link>javascript:alert(1)</link></item>'))
  assert.deepEqual(v.map((x) => [x.serie, x.episodio, x.dub]), [['/play/a.AbC', 12, false], ['/play/c.AbC', 3, true]])
  assert.deepEqual(leggiFeed('animesaturn', rss(as('A &amp; B', 'a-b-Xy1', '4', 1))).map((x) => [x.serie, x.pagina, x.episodio]), [['/anime/a-b-Xy1', '/episode/a-b-Xy1/ep-4', 4]])
  assert.throws(() => leggiFeed('animeworld', '<html><body>In vendita</body></html>'))
})

test('uscite: abbinamento per ID, un avviso solo, sub e doppiato distinti', async () => {
  const db = prepara([
    { id: 1, visto: 4, episodi: 12 }, { id: 2, visto: 4, episodi: 12, lingua: 'ita' }, { id: 3, visto: 5, episodi: 12 },
    { id: 4, visto: 1, episodi: 12, uscita: 'FINISHED' }, { id: 5, visto: 11, episodi: 12, uscita: 'FINISHED' },
    { id: 6, visto: 0, episodi: 12, stato: 'da_guardare' }, { id: 7, visto: 1, episodi: 12 }, { id: 8, visto: 1, episodi: 12 },
  ])
  const pagine: Record<string, string> = {
    '/play/uno.AbC': 'anilist.co/anime/10', '/anime/uno-Z': 'anilist.co/anime/10', '/play/due.AbC': 'anilist.co/anime/20', '/play/due-ita.AbC': 'anilist.co/anime/20',
    '/play/tre.AbC': 'myanimelist.net/anime/300', '/play/quattro.AbC': 'anilist.co/anime/40', '/play/cinque.AbC': 'anilist.co/anime/50',
    '/play/sei.AbC': 'anilist.co/anime/60', '/play/sette.AbC': 'anilist.co/anime/70', '/play/otto.AbC': 'anilist.co/anime/80', '/play/estranea.AbC': 'anilist.co/anime/999',
  }
  const chieste: string[] = []
  const scarica: Scarica = async (url) => {
    const u = new URL(url)
    if (u.hostname === 'animeunity.cv') return { url, testo: '{"data":[]}' }
    if (u.pathname === '/updated') return { url, testo: agg('Uno', 'uno', '5') }
    chieste.push(u.pathname)
    if (u.pathname !== '/rss/episodes') return { testo: `<a href="https://${pagine[u.pathname]}/x">`, url }
    return { url, testo: u.hostname.includes('world')
      ? rss(aw('Uno', 'uno', '5', 3), aw('Due', 'due', '6', 3), aw('Due (ITA)', 'due-ita', '5', 3, true), aw('Tre', 'tre', '5', 3), aw('Quattro', 'quattro', '3', 1),
        aw('Cinque', 'cinque', '12', 1), aw('Sei', 'sei', '2', 1), aw('Sette', 'sette', '3', 24 * 8), aw('Otto', 'otto', '14', 1), aw('Estranea', 'estranea', '1', 1))
      : rss(as('Uno', 'uno-Z', '5', 2)) }
  }
  const u = creaUscite(db, { scarica, pausa: 0 })
  await u.aggiorna()
  assert.deepEqual(nuovi(db), {
    1: '5 AnimeWorld+AnimeSaturn', 2: '5 ita AnimeWorld',
    3: null, // già visto
    4: null, // vecchio episodio ricaricato
    5: '12 AnimeWorld', // finale
    6: null, 7: null, // non seguita; più di 7 giorni
    8: null, // numerazione di un'altra stagione
  })
  assert.equal(conUscite(db, leggiLista(db))[0].anime.usciti, 5)
  assert.deepEqual(u.stato().map((s) => s.errore), [null, null, null])

  const avviso = daAvvisare(db, conUscite(db, leggiLista(db)))!
  assert.equal(avviso.titolo, '3 nuovi episodi')
  assert.ok(daAvvisare(db, conUscite(db, leggiLista(db))), 'finché non è arrivato resta in attesa')
  avviso.fatto()
  assert.equal(daAvvisare(db, conUscite(db, leggiLista(db))), null)

  // Le pagine delle serie si leggono una volta sola.
  chieste.length = 0
  await u.aggiorna()
  assert.deepEqual(chieste, ['/rss/episodes', '/rss/episodes'])
})

test('uscite: un sito guasto non ferma l\'altro, e il cambio di dominio si segue solo se è lo stesso sito', async () => {
  const db = prepara([{ id: 1, visto: 4, episodi: 12 }])
  let host = 'www.animesaturn.xyz'
  const u = creaUscite(db, { pausa: 0, scarica: async (url) => {
    if (url.includes('animeworld')) throw new Error('risposta 503')
    if (url.includes('animeunity')) return { url, testo: '{"data":[]}' }
    if (!url.endsWith('/rss/episodes')) return { url, testo: 'https://anilist.co/anime/10' }
    return { url: `https://${host}/rss/episodes`, testo: rss(as('Uno', 'uno-Z', '5', 2)) }
  } })
  await u.aggiorna()
  assert.deepEqual(u.stato().map((s) => s.errore), ['risposta 503', null, null])
  assert.equal(conUscite(db, leggiLista(db))[0].nuovo!.siti[0].url, 'https://www.animesaturn.xyz/episode/uno-Z/ep-5')
  host = 'dominio-in-vendita.example'
  await u.aggiorna()
  assert.equal(conUscite(db, leggiLista(db))[0].nuovo!.siti[0].url, 'https://www.animesaturn.xyz/episode/uno-Z/ep-5')
})

test('AnimeUnity: elenco JSON, sub e doppiato con la stessa pagina', async () => {
  const ep = (id: number, language: string, number: string, serie: number, slug: string, altro = {}) => ({ id, language, is_hidden: false, episode: { number, anime: { id: serie, slug, title: slug } }, ...altro })
  const testo = JSON.stringify({ data: [
    ep(901, 'jpn', '7', 1, 'uno'), ep(900, 'ita', '5', 1, 'uno'), ep(899, 'jpn', '9.5', 1, 'uno'),
    ep(898, 'eng', '8', 1, 'uno'), ep(897, 'jpn', '8', 1, 'uno', { is_hidden: true }), ep(896, 'jpn', '8', 1, '../x'), null,
  ] })
  assert.deepEqual(leggiFeed('animeunity', testo).map((x) => [x.serie, x.pagina, x.episodio, x.dub]),
    [['/anime/1-uno', '/anime/1-uno/901', 7, false], ['/anime/1-uno?lingua=ita', '/anime/1-uno/900', 5, true]])
  assert.throws(() => leggiFeed('animeunity', '<html>In vendita</html>'), /non è leggibile/)
  assert.throws(() => leggiFeed('animeunity', '{}'), /non è leggibile/)

  const db = prepara([{ id: 1, visto: 4, episodi: 12 }])
  const scarica: Scarica = async (url) => {
    const u = new URL(url)
    if (u.hostname !== 'animeunity.cv') return { url, testo: rss() }
    return { url, testo: u.pathname.startsWith('/api/') ? testo : '<a href="https://anilist.co/anime/10">' }
  }
  await creaUscite(db, { scarica, pausa: 0 }).aggiorna()
  assert.deepEqual(nuovi(db), { 1: '7 AnimeUnity' })
  db.prepare("UPDATE visione SET lingua = 'ita'").run()
  assert.deepEqual(nuovi(db), { 1: '5 ita AnimeUnity' })
  // Con tutte e due vale la prima che esce: qui la sottotitolata è più avanti.
  db.prepare("UPDATE visione SET lingua = 'sub,ita'").run()
  assert.deepEqual(nuovi(db), { 1: '7 AnimeUnity' })
  // L'inglese non ha un sito: si segue la sottotitolata, come quando la lingua non è indicata.
  db.prepare("UPDATE visione SET lingua = 'eng'").run()
  assert.deepEqual(nuovi(db), { 1: '7 AnimeUnity' })
})

test('con due lingue, se una versione è vecchia si avvisa per l\'altra', async () => {
  const db = prepara([{ id: 1, visto: 4, episodi: 12, uscita: 'FINISHED', lingua: 'sub,ita' }])
  const scarica: Scarica = async (url) => {
    const u = new URL(url)
    if (u.hostname === 'animeunity.cv') return { url, testo: '{"data":[]}' }
    if (u.pathname === '/rss/episodes') return { url, testo: u.hostname.includes('world') ? rss(aw('Uno', 'uno', '6', 1), aw('Uno (ITA)', 'uno-ita', '5', 2, true)) : rss() }
    return { url, testo: 'https://anilist.co/anime/10' }
  }
  await creaUscite(db, { scarica, pausa: 0 }).aggiorna()
  assert.deepEqual(nuovi(db), { 1: '5 ita AnimeWorld' })
})

test('AnimeWorld: gli episodi usciti dal feed si recuperano, e AnimeWorld viene prima degli altri siti', async () => {
  assert.deepEqual(leggiAggiornati(agg('Uno (ITA)', 'uno-ita', '12', true) + agg('Due', 'due', '9.5') + '<div class="item">rotto</div>', 5),
    [{ serie: '/play/uno-ita.AbC', pagina: '/play/uno-ita.AbC/z12', episodio: 12, nome: 'Uno (ITA)', dub: true, uscito: 5 }])

  const db = prepara([{ id: 1, visto: 11, episodi: 12, lingua: 'ita' }])
  let guasta = true, feed = rss(aw('Nove', 'nove', '1', 2), aw('Nove', 'nove', '2', 1))
  let pagine = 0
  const u = creaUscite(db, { pausa: 0, scarica: async (url) => {
    const x = new URL(url)
    if (x.hostname === 'animeunity.cv') return { url, testo: '{"data":[]}' }
    if (x.pathname === '/updated') { pagine++; if (guasta) throw new Error('risposta 500'); return { url, testo: agg('Uno (ITA)', 'uno-ita', '12', true) } }
    if (x.pathname === '/rss/episodes') return { url, testo: x.hostname.includes('saturn') ? rss(as('Uno (ITA)', 'uno-ita-Z', '12', 30)) : feed }
    return { url, testo: x.pathname.includes('uno') ? 'https://anilist.co/anime/10' : 'https://anilist.co/anime/999' }
  } })
  await u.aggiorna()
  assert.deepEqual(nuovi(db), { 1: '12 ita AnimeSaturn' })
  assert.deepEqual(u.stato().map((s) => s.errore), [null, null, null], 'il feed vale anche se il recupero non riesce')
  guasta = false
  await u.aggiorna()
  assert.deepEqual(nuovi(db), { 1: '12 ita AnimeWorld+AnimeSaturn' })
  assert.ok(Date.now() - conUscite(db, leggiLista(db))[0].nuovo!.uscito_il > 29 * ORA, 'la data è quella vera, da AnimeSaturn')
  pagine = 0
  await u.aggiorna()
  assert.equal(pagine, 0)
  feed = rss(aw('Dieci', 'dieci', '1', 1)) // il feed è scorso del tutto
  await u.aggiorna()
  assert.equal(pagine, 3)
})

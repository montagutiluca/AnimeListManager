import { basename, dirname } from 'node:path'
import { TIPI } from './ammessi.ts'
import { cercaPerId, salvaMedia, testoSemplice, type CercaPerId } from './anilist.ts'
import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { creaVisione } from './lista.ts'
import { canonico, impronta, somiglianza, type Impronta } from './nomi.ts'
import { DISCO, leggiVideo, type Video } from './nomiVideo.ts'
import { inFila, leggiStagioni, stagioneDi } from './stagioniVideo.ts'
import { impostaTitolo } from './titoli.ts'
import { creaChiedi, impostaSinossi, leggiChiave, scaricaMappa, type Chiedi, type Mappa } from './tmdb.ts'

/*
 * Altri video: film, telefilm, cartoni, spettacoli, documentari e video personali.
 * Stanno nella stessa tabella degli anime, con un tipo diverso e un anilist_id negativo: visione, voto, amici e lettore sono gli stessi.
 * I dati vengono da TMDB, ma niente entra nella lista senza la conferma dell'utente.
 */

export { TIPI }
export type Tipo = (typeof TIPI)[number]
const DI_SERIE: Tipo[] = ['telefilm', 'cartone', 'documentario', 'spettacolo']

/** Cartelle con video personali, oltre a quelle che si chiamano "Amatoriali": mai cercate su internet. */
const PRIVATE = (process.env.ALM_PRIVATE ?? '').split(',').map((p) => p.trim()).filter(Boolean)
/** "@Film/…" -> lettura del nome; i file delle cartelle degli anime non hanno una cartella principale nel percorso. */
export const leggi = (percorso: string): Video | null => (percorso.startsWith('@') ? leggiVideo(percorso.slice(1), { private: PRIVATE }) : leggiVideo(`Serie/${percorso}`))
/** Nelle cartelle degli anime il nome della serie è già stato letto dal file: una cartella "Avatar" può contenerne due diverse. */
function leggiFile(f: { percorso: string; nome: string; stagione: number }): Video | null {
  const v = leggi(f.percorso)
  if (!v?.serie || f.percorso.startsWith('@')) return v
  // "Nome_S2_Ep_01": il numero è già la stagione, la S che resta non fa parte del nome.
  const titolo = f.nome.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(f.stagione > 1 ? /\s+S$/ : /$^/, '')
  return { ...v, chiave: `s|${canonico(titolo)}`, titolo, altri: [], deboli: [v.titolo, ...v.altri].filter((t) => canonico(t) !== canonico(titolo)) }
}

// ---------- Opere trovate nelle cartelle ----------

interface FileOpera { luogo: 'locale' | 'archivio'; percorso: string; nome: string; gruppo: string; episodio: number | null; stagione: number }
export interface Candidato {
  tipo: 'tv' | 'movie'; id: number; titolo: string; originale: string | null; anno: number | null; copertina: string | null; trama: string | null
  voti: number; animazione: boolean; documentario: boolean
  /** Animazione giapponese: va tra gli anime. */
  giapponese: boolean
}
interface Esito { scelto: Candidato | null; sicuro: boolean; candidati: Candidato[]; anime?: { animeId: number | null; anilistId: number | null; titolo: string } | null }

/** File non ancora collegati, raccolti per opera: una serie intera o un film con tutte le sue versioni. */
function leggiOpere(db: DB) {
  const file = db.prepare(`SELECT f.luogo, f.percorso, f.nome, f.gruppo, f.episodio, f.stagione FROM file f
    WHERE (substr(f.percorso, 1, 1) = '@' OR f.gruppo IN (SELECT gruppo FROM gruppo_video))
      AND NOT EXISTS (SELECT 1 FROM abbinamento b WHERE b.gruppo = f.gruppo)
      AND NOT EXISTS (SELECT 1 FROM file_singolo s WHERE s.luogo = f.luogo AND s.percorso = f.percorso)
    ORDER BY f.percorso`).all() as unknown as FileOpera[]
  const opere = new Map<string, { video: Video; file: FileOpera[] }>()
  for (const f of file) {
    const video = leggiFile(f)
    if (!video) continue
    const o = opere.get(video.chiave)
    if (o) o.file.push(f)
    else opere.set(video.chiave, { video, file: [f] })
  }
  return opere
}

const tipoDi = (v: Video, c: Candidato | null): Tipo => {
  if (v.genere === 'amatoriale') return 'amatoriale'
  // Nelle cartelle di teatro e comici ci sono anche film veri: li distingue quanta gente li ha votati.
  if (v.genere === 'spettacolo' && !(c && c.voti >= 150)) return 'spettacolo'
  if (c?.documentario) return 'documentario'
  if (c?.tipo === 'movie' || !v.serie) return 'film'
  return c?.animazione ? 'cartone' : 'telefilm'
}

export function elencoOpere(db: DB) {
  const note = new Map((db.prepare('SELECT chiave, stato, dati FROM opera').all() as { chiave: string; stato: 'cercata' | 'dopo' | 'ignorata'; dati: string }[])
    .map((r) => [r.chiave, { stato: r.stato, ...JSON.parse(r.dati) as Partial<Esito> }]))
  const schede = new Map((db.prepare("SELECT t.tipo || t.tmdb_id AS k, a.id FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo <> 'anime' AND t.tmdb_id IS NOT NULL").all() as { k: string; id: number }[]).map((r) => [r.k, r.id]))
  return [...leggiOpere(db)].map(([chiave, { video: v, file }]) => {
    const n = note.get(chiave)
    const privata = v.genere === 'amatoriale'
    const c = n?.scelto ?? null
    const stagioni = [...new Set(file.map((f) => f.stagione))].sort((a, b) => a - b)
    return {
      chiave, titolo: v.titolo, anno: v.anno, serie: v.serie, privata, quanti: file.length, stagioni: v.serie ? stagioni : [],
      dischi: file.filter((f) => DISCO.test(f.percorso)).length,
      luoghi: [...new Set(file.map((f) => f.luogo))],
      dove: [...new Set(file.map((f) => dirname(f.percorso).replace(/^@/, '').split(/[\\/]/).slice(0, 3).join(' › ')))].slice(0, 3), esempio: basename(file[0].percorso),
      stato: n?.stato === 'dopo' || n?.stato === 'ignorata' ? n.stato : privata ? 'senza' as const : !n ? 'nuova' as const : c ? (n.sicuro ? 'sicura' as const : 'dubbia' as const) : 'senza' as const,
      tipo: tipoDi(v, c), scelto: c, candidati: n?.candidati ?? [], anime: n?.anime ?? null,
      /** Già tra gli altri video: i file diventano un'altra versione. */
      scheda: c ? schede.get(c.tipo + c.id) ?? null : null,
    }
  }).sort((a, b) => a.titolo.localeCompare(b.titolo, 'it', { numeric: true }))
}

/** Cartelle principali di ogni scheda, per il filtro: "Film › Animazione". */
export function cartelleAltri(db: DB) {
  const m = new Map<number, string[]>()
  for (const r of db.prepare(`SELECT DISTINCT a.id, f.luogo, f.percorso FROM file f
    LEFT JOIN file_singolo s ON s.luogo = f.luogo AND s.percorso = f.percorso LEFT JOIN abbinamento b ON b.gruppo = f.gruppo AND s.anime_id IS NULL
    JOIN anime a ON a.id = COALESCE(s.anime_id, b.anime_id) WHERE a.tipo <> 'anime'`).all() as { id: number; luogo: string; percorso: string }[]) {
    const p = r.percorso.split(/[\\/]/)
    const nome = r.percorso.startsWith('@') ? [p[0].slice(1), p.length > 2 ? p[1] : ''].filter(Boolean).join(' › ') : r.luogo === 'locale' ? 'Cartella del PC' : 'Cartella degli anime'
    const l = m.get(r.id) ?? []
    if (!l.includes(nome)) m.set(r.id, [...l, nome])
  }
  return m
}

// ---------- Ricerca ----------

const annoDi = (d: string | null | undefined) => Number(d?.slice(0, 4)) || null
const immagine = (p: string | null | undefined) => (p ? `https://image.tmdb.org/t/p/w342${p}` : null)
const candidato = (r: any, tipo: 'tv' | 'movie'): Candidato => {
  const generi: number[] = r.genre_ids ?? []
  return {
    tipo, id: r.id, titolo: r.title ?? r.name ?? '', originale: r.original_title ?? r.original_name ?? null, anno: annoDi(r.release_date ?? r.first_air_date),
    copertina: immagine(r.poster_path), trama: r.overview?.trim().slice(0, 400) || null, voti: r.vote_count ?? 0,
    animazione: generi.includes(16), documentario: generi.includes(99), giapponese: generi.includes(16) && r.original_language === 'ja',
  }
}

/** "Parte II" -> "Parte 2": i numeri romani si confrontano come cifre. */
const ROMANI: Record<string, string> = { II: '2', III: '3', IV: '4', VI: '6', VII: '7', VIII: '8', IX: '9' }
const cifre = (t: string) => t.replace(/\b(II|III|IV|VI|VII|VIII|IX)\b/g, (r) => ROMANI[r]).replace(/\b(part[ei]?|episodio)\s+I\b/gi, '$1 1').replace(/\b(part[ei]?|episodio)\s+V\b/gi, '$1 5')
/** Numero del seguito: "Shrek 3" non è "Shrek". */
const numeri = (t: string) => new Set([...cifre(t).matchAll(/(?<![\d.])([1-9]|[12]\d{3})(?![\d.º°])/g)].map((m) => m[1]))
const parole = (t: string) => cifre(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 1)

/** Sceglie tra i risultati: sicuro solo se il titolo è identico e nessun altro con lo stesso titolo è altrettanto noto. */
export function scegli(v: Pick<Video, 'titolo' | 'altri' | 'deboli' | 'anno'>, trovati: Candidato[]): Esito {
  const forti = [v.titolo, ...v.altri].map((t) => impronta(cifre(t)))
  const deboli = v.deboli.map((t) => impronta(cifre(t)))
  const miei = numeri(v.titolo)
  const mie = parole(v.titolo)
  const simile = (nomi: Impronta[], c: Candidato) => Math.max(0, ...nomi.flatMap((n) => [c.titolo, c.originale ?? ''].map((t) => somiglianza(n, impronta(cifre(t))))))
  // I film annunciati per gli anni a venire non possono essere già tra i file.
  const usciti = trovati.filter((c) => !c.anno || c.anno <= new Date().getFullYear())
  const voti = [...new Map(usciti.map((c) => [c.tipo + c.id, c])).values()].map((c) => {
    let voto = Math.max(simile(forti, c), simile(deboli, c) * 0.75)
    // Tutte le parole del file stanno nel titolo più lungo: "Rogue One" in "Rogue One: A Star Wars Story".
    const sue = parole(c.titolo)
    if (mie.length > 1 && mie.every((p) => sue.includes(p))) voto = Math.max(voto, 0.7 + 0.2 * mie.length / sue.length)
    const suoi = numeri(c.titolo)
    if ([...miei].some((n) => !suoi.has(n)) || (!/\s[-–]\s/.test(v.titolo) && [...suoi].some((n) => !miei.has(n)))) voto -= 0.3
    const lontano = v.anno !== null && c.anno !== null && Math.abs(v.anno - c.anno) > 1
    if (lontano) voto -= 0.3
    return { c, voto }
  }).sort((a, b) => Number(b.voto >= 0.95) - Number(a.voto >= 0.95) || (a.voto >= 0.95 ? b.c.voti - a.c.voti : b.voto + Math.min(b.c.voti, 1000) / 5000 - a.voto - Math.min(a.c.voti, 1000) / 5000))
  const [primo, secondo] = voti
  const uguali = voti.filter((x) => x.voto >= 0.95)
  // Un titolo corto con pochissimi voti è spesso un omonimo.
  const noto = primo && (primo.c.voti >= 10 || mie.length >= 4)
  return {
    scelto: primo && primo.voto >= 0.6 ? primo.c : null,
    sicuro: Boolean(noto) && uguali.length > 0 && (uguali.length === 1 || primo.c.voti >= Math.max(20, secondo.c.voti * 5)),
    candidati: voti.slice(0, 8).map((x) => x.c),
  }
}

export type Altri = ReturnType<typeof creaAltri>
export interface Scelta {
  chiave: string
  /** tmdb: scheda con quei dati; mano: scheda col nome del file; anime: tra gli anime; scheda: aggiunge i file a una scheda che c'è già. */
  come: 'tmdb' | 'mano' | 'anime' | 'scheda'
  tipo?: Tipo; tmdb?: { tipo: 'tv' | 'movie'; id: number }; titolo?: string; animeId?: number; anilistId?: number
}

export function creaAltri(db: DB, o: { cerca?: CercaPerId; mappa?: Mappa; chiedi?: (chiave: string) => Chiedi } = {}) {
  const cerca = o.cerca ?? cercaPerId
  const mappa = o.mappa ?? scaricaMappa
  const avanzamento = { cosa: null as 'ricerca' | 'dati' | null, fatti: 0, totale: 0, errore: null as string | null }

  const api = (): Chiedi => {
    const chiave = leggiChiave(db)
    if (!chiave) throw new ErroreDati('Prima aggiungi la chiave TMDB da Impostazioni')
    return (o.chiedi ?? creaChiedi)(chiave)
  }
  let coda: Promise<void> = Promise.resolve()
  /** Un lavoro alla volta, quattro richieste insieme. L'errore resta scritto finché non si riprova. */
  function lavora<T>(cosa: 'ricerca' | 'dati', elenco: () => T[], fn: (x: T, chiedi: Chiedi) => Promise<void>) {
    coda = coda.then(async () => {
      try {
        const voci = elenco()
        if (!voci.length) return
        const chiedi = api()
        Object.assign(avanzamento, { cosa, fatti: 0, totale: voci.length, errore: null })
        const resto = [...voci]
        await Promise.all(Array.from({ length: 4 }, async () => {
          for (let x = resto.shift(); x !== undefined; x = resto.shift()) { await fn(x, chiedi); avanzamento.fatti++ }
        }).map((p) => p.catch((e) => { resto.length = 0; throw e })))
      } catch (e) {
        avanzamento.errore = (e as Error).message
        console.error('Altri video:', avanzamento.errore)
      } finally { avanzamento.cosa = null }
    })
    return coda
  }

  async function trova(testo: string, tipo: 'tv' | 'movie', chiedi: Chiedi, anno?: number | null): Promise<Candidato[]> {
    const r = await chiedi(`/search/${tipo}`, 'it-IT', { query: testo, ...(anno && { [tipo === 'movie' ? 'year' : 'first_air_date_year']: String(anno) }) })
    return (r?.results ?? []).map((x: any) => candidato(x, tipo))
  }

  /** L'anime corrispondente, se è già nella lista oppure se si sa quale sia su AniList. */
  async function comeAnime(c: Pick<Candidato, 'tipo' | 'id' | 'titolo'>): Promise<Esito['anime']> {
    const suo = db.prepare("SELECT a.id FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo = 'anime' AND t.tipo = ? AND t.tmdb_id = ? ORDER BY a.id LIMIT 1").get(c.tipo, c.id) as { id: number } | undefined
    if (suo) return { animeId: suo.id, anilistId: null, titolo: c.titolo }
    const ids = await (memoria ??= mappa().catch((e) => { memoria = null; throw e }))
    const anilistId = [...ids].find(([, x]) => x.tipo === c.tipo && x.id === c.id)?.[0] ?? null
    const mio = anilistId === null ? undefined : db.prepare('SELECT id FROM anime WHERE anilist_id = ?').get(anilistId) as { id: number } | undefined
    return { animeId: mio?.id ?? null, anilistId, titolo: c.titolo }
  }
  let memoria: ReturnType<Mappa> | null = null

  async function cercaOpera({ chiave, video }: { chiave: string; video: Video }, chiedi: Chiedi) {
    const tipo = video.serie ? 'tv' : 'movie'
    const trovati: Candidato[] = []
    let e: Esito = { scelto: null, sicuro: false, candidati: [] }
    // Per gli spettacoli un pezzo del nome ("Seven") porterebbe a tutt'altro.
    const nomi = [...new Set([video.titolo, ...video.altri, ...(video.genere === 'spettacolo' ? [] : video.deboli)])].slice(0, 5)
    for (const n of nomi) {
      trovati.push(...await trova(n.slice(0, 120), tipo, chiedi, n === video.titolo ? video.anno : null))
      e = scegli(video, trovati)
      if (e.sicuro) break
    }
    if (e.scelto?.giapponese) {
      try { e.anime = await comeAnime(e.scelto) } catch { e.anime = { animeId: null, anilistId: null, titolo: e.scelto.titolo } }
    }
    db.prepare(`INSERT INTO opera (chiave, stato, dati, il) VALUES (?,'cercata',?,?)
      ON CONFLICT(chiave) DO UPDATE SET dati=excluded.dati, il=excluded.il`).run(chiave, JSON.stringify(e), Date.now())
  }

  // ---------- Dati della scheda ----------

  interface Scelte { anno?: number | null; copertina?: string | null; generi?: string[] }
  const scelteDi = (id: number) => JSON.parse((db.prepare('SELECT scelte FROM anime WHERE id = ?').get(id) as { scelte: string } | undefined)?.scelte ?? '{}') as Scelte

  async function scaricaDati(id: number, chiedi: Chiedi) {
    const t = db.prepare("SELECT t.tipo, t.tmdb_id FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.id = ? AND a.tipo <> 'anime' AND t.tmdb_id IS NOT NULL").get(id) as { tipo: 'tv' | 'movie'; tmdb_id: number } | undefined
    if (!t) return
    const url = `/${t.tipo}/${t.tmdb_id}`
    const d = await chiedi(url, 'it-IT')
    if (!d) return void db.prepare('UPDATE tmdb SET scaricato_il = ? WHERE anime_id = ?').run(Date.now(), id)
    let trama = d.overview?.trim() || null
    const oggi = new Date().toISOString().slice(0, 10)
    const numeri: number[] = (d.seasons ?? []).map((s: any) => s.season_number).filter((n: number) => n > 0)
    const uscita = (e: any) => !e.air_date || e.air_date <= oggi
    const stagioni: { numero: number; episodi: any[] }[] = []
    // TMDB aggiunge fino a 20 stagioni alla stessa risposta.
    for (let i = 0; i < numeri.length; i += 20) {
      const blocco = numeri.slice(i, i + 20)
      const altro = { append_to_response: blocco.map((n) => `season/${n}`).join(',') }
      const it = await chiedi(url, 'it-IT', altro)
      const eps = (r: any, n: number): any[] => r?.[`season/${n}`]?.episodes ?? []
      const vuoto = (e: any) => !e.overview?.trim() || /^(episodio|episode)\s*\d+$/i.test(e.name ?? '')
      const en = blocco.some((n) => eps(it, n).some(vuoto)) ? await chiedi(url, 'en-US', altro) : null
      for (const n of blocco) {
        const inglesi = new Map(eps(en, n).map((e) => [e.episode_number, e]))
        stagioni.push({ numero: n, episodi: eps(it, n).filter(uscita).map((e) => {
          const x = inglesi.get(e.episode_number)
          const nome = e.name && !/^(episodio|episode)\s*\d+$/i.test(e.name) ? e.name : null
          const altroNome = x?.name && !/^episode\s*\d+$/i.test(x.name) ? x.name : null
          return { titolo: nome ?? altroNome, titoloEn: nome ? 0 : 1, trama: e.overview?.trim() || x?.overview?.trim() || null, inglese: !e.overview?.trim() && x?.overview?.trim() ? 1 : 0, data: e.air_date || null }
        }) })
      }
    }
    if (!trama) trama = (await chiedi(url, 'en-US'))?.overview?.trim() || null
    const s = scelteDi(id)
    const finita = t.tipo === 'movie' ? (d.status === 'Released' || !d.status) : /^(ended|canceled)$/i.test(d.status ?? '')
    transazione(db, () => {
      if (!db.prepare('SELECT 1 FROM anime WHERE id = ?').get(id)) return
      db.prepare(`UPDATE anime SET titolo=?, titolo_inglese=?, stato_uscita=?, anno=?, copertina=?, generi=?, durata=COALESCE(?, durata), inizio=?, fine=?, aggiornato_il=? WHERE id=?`)
        .run(d.title ?? d.name, d.original_title ?? d.original_name ?? null, finita ? 'FINISHED' : 'RELEASING', s.anno !== undefined ? s.anno : annoDi(d.release_date ?? d.first_air_date),
          s.copertina !== undefined ? s.copertina : immagine(d.poster_path), JSON.stringify((d.genres ?? []).map((g: any) => g.name)), d.runtime || d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || null,
          d.release_date || d.first_air_date || null, d.last_air_date || null, Date.now(), id)
      db.prepare('UPDATE tmdb SET sinossi=?, completo=1, scaricato_il=? WHERE anime_id=?').run(testoSemplice(trama), Date.now(), id)
      if (t.tipo === 'movie') return
      const metti = db.prepare('INSERT INTO stagione_video (anime_id, numero, episodi, tmdb) VALUES (?,?,0,?) ON CONFLICT(anime_id, numero) DO UPDATE SET tmdb=excluded.tmdb')
      for (const x of stagioni) if (x.episodi.length) metti.run(id, x.numero, x.episodi.length)
      ricalcola(db, id)
      db.prepare('DELETE FROM episodio WHERE anime_id = ?').run(id)
      const ins = db.prepare('INSERT INTO episodio (anime_id, numero, titolo, trama, inglese, data, titolo_en) VALUES (?,?,?,?,?,?,?)')
      for (const f of leggiStagioni(db, id).get(id) ?? []) {
        const sua = stagioni.find((x) => x.numero === f.numero)?.episodi ?? []
        for (let i = 0; i < f.episodi; i++) { const e = sua[i]; ins.run(id, f.primo + i, e?.titolo ?? null, e?.trama ?? null, e?.inglese ?? 0, e?.data ?? null, e?.titoloEn ?? 0) }
      }
    })
  }

  const daScaricare = () => (db.prepare(`SELECT a.id FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo <> 'anime' AND t.tmdb_id IS NOT NULL
    AND (t.scaricato_il = 0 OR (COALESCE(a.stato_uscita, '') <> 'FINISHED' AND t.scaricato_il < ?)) ORDER BY a.id`).all(Date.now() - 3 * 86_400_000) as { id: number }[]).map((r) => r.id)
  const aggiorna = () => lavora('dati', daScaricare, scaricaDati)

  function nuovaScheda(d: { tipo: Tipo; titolo: string; serie: boolean; anno?: number | null; copertina?: string | null; trama?: string | null; tmdb?: { tipo: 'tv' | 'movie'; id: number } | null }): number {
    const { n } = db.prepare('SELECT MIN(0, COALESCE(MIN(anilist_id), 0)) - 1 AS n FROM anime').get() as { n: number }
    const { id } = db.prepare(`INSERT INTO anime (anilist_id, titolo, formato, stato_uscita, episodi, anno, copertina, aggiornato_il, tipo) VALUES (?,?,?,'FINISHED',?,?,?,?,?) RETURNING id`)
      .get(n, d.titolo, d.serie ? 'TV' : 'MOVIE', d.serie ? null : 1, d.anno ?? null, d.copertina ?? null, Date.now(), d.tipo) as { id: number }
    db.prepare('INSERT INTO tmdb (anime_id, tipo, tmdb_id, manuale, mappato_il, sinossi) VALUES (?,?,?,1,?,?)').run(id, d.tmdb?.tipo ?? null, d.tmdb?.id ?? null, Date.now(), d.trama ?? null)
    return id
  }
  const schedaTmdb = (t: { tipo: string; id: number }) => (db.prepare("SELECT a.id FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo <> 'anime' AND t.tipo = ? AND t.tmdb_id = ?").get(t.tipo, t.id) as { id: number } | undefined)?.id

  async function conferma(scelte: Scelta[]) {
    // Un anime scelto tra i risultati di TMDB: si cerca quale sia su AniList.
    scelte = await Promise.all(scelte.map(async (s) => {
      if (s.come !== 'anime' || s.animeId || s.anilistId || !s.tmdb) return s
      const a = await comeAnime({ ...s.tmdb, titolo: s.titolo ?? '' })
      return { ...s, animeId: a?.animeId ?? undefined, anilistId: a?.anilistId ?? undefined }
    }))
    const nuovi = [...new Set(scelte.filter((s) => s.come === 'anime' && !s.animeId && s.anilistId).map((s) => s.anilistId!))]
    const media = new Map((nuovi.length ? await cerca('id_in', nuovi) : []).map((m) => [m.id, m]))
    // Un candidato scelto a mano può non essere tra quelli salvati: i suoi dati si chiedono adesso.
    const schede = new Map<string, any>()
    for (const s of scelte) {
      if (s.come !== 'tmdb' || !s.tmdb) continue
      const k = s.tmdb.tipo + s.tmdb.id
      const noti = JSON.parse((db.prepare('SELECT dati FROM opera WHERE chiave = ?').get(s.chiave) as { dati: string } | undefined)?.dati ?? '{}') as Partial<Esito>
      const c = noti.candidati?.find((x) => x.tipo + x.id === k)
      if (c) schede.set(k, c)
      else if (!schede.has(k)) {
        const d = await api()(`/${s.tmdb.tipo}/${s.tmdb.id}`, 'it-IT')
        if (!d) throw new ErroreDati('Questa scheda non c\'è più su TMDB', 404)
        schede.set(k, candidato(d, s.tmdb.tipo))
      }
    }
    const opere = leggiOpere(db)
    const fatte: number[] = []
    transazione(db, () => {
      for (const s of scelte) {
        const op = opere.get(s.chiave)
        if (!op) throw new ErroreDati('Questi file non ci sono più, oppure sono già collegati: rileggi le cartelle', 404)
        let id: number | undefined
        if (s.come === 'anime') {
          id = s.animeId ?? (s.anilistId && media.has(s.anilistId) ? salvaMedia(db, media.get(s.anilistId)!) : undefined)
          if (!id) throw new ErroreDati(`${op.video.titolo}: l'anime non si trova su AniList`, 404)
          if (op.video.serie) throw new ErroreDati(`${op.video.titolo}: le serie anime si collegano dal pulsante File`)
        } else if (s.come === 'scheda') id = s.animeId
        else if (s.come === 'tmdb' && s.tmdb) {
          const c = schede.get(s.tmdb.tipo + s.tmdb.id) as Candidato
          if (op.video.serie !== (c.tipo === 'tv')) throw new ErroreDati(`${op.video.titolo}: ${op.video.serie ? 'è una serie, scegli una serie' : 'è un film, scegli un film'}`)
          id = schedaTmdb(s.tmdb) ?? nuovaScheda({ tipo: s.tipo ?? tipoDi(op.video, c), titolo: c.titolo, serie: c.tipo === 'tv', anno: c.anno, copertina: c.copertina, trama: c.trama, tmdb: s.tmdb })
        } else id = nuovaScheda({ tipo: s.tipo ?? tipoDi(op.video, null), titolo: s.titolo?.trim() || op.video.titolo, serie: op.video.serie, anno: op.video.anno })
        const a = id === undefined ? undefined : db.prepare('SELECT tipo, formato FROM anime WHERE id = ?').get(id) as { tipo: string; formato: string } | undefined
        if (!a) throw new ErroreDati('Scheda non trovata', 404)
        if (a.tipo !== 'anime' && (a.formato === 'TV') !== op.video.serie) throw new ErroreDati(`${op.video.titolo}: un film e una serie non possono stare nella stessa scheda`)
        if (!db.prepare('SELECT 1 FROM visione WHERE anime_id = ?').get(id!)) creaVisione(db, id!, { stato: 'da_guardare' })
        collegaFile(id!, op)
        db.prepare('DELETE FROM opera WHERE chiave = ?').run(s.chiave)
        fatte.push(id!)
      }
    })
    void aggiorna()
    return { schede: [...new Set(fatte)] }
  }

  function collegaFile(id: number, op: { video: Video; file: FileOpera[] }) {
    if (!op.video.serie) {
      const ins = db.prepare('INSERT OR REPLACE INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,1)')
      for (const f of op.file) ins.run(f.luogo, f.percorso, id)
      return
    }
    const ins = db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,1,1,?,0)')
    for (const g of new Set(op.file.map((f) => f.gruppo))) ins.run(g, id)
    ricalcola(db, id)
  }

  return {
    stato: () => ({ ...avanzamento, chiave: leggiChiave(db) !== null }),
    aggiorna,
    /** Cerca le opere mai cercate, oppure solo quelle indicate. I video personali restano fuori sempre. */
    cerca(chiavi?: string[]) {
      return lavora('ricerca', () => {
        const fatte = new Set(chiavi ? [] : (db.prepare('SELECT chiave FROM opera').all() as { chiave: string }[]).map((r) => r.chiave))
        return [...leggiOpere(db)].filter(([k, { video }]) => video.genere !== 'amatoriale' && !fatte.has(k) && (!chiavi || chiavi.includes(k))).map(([chiave, { video }]) => ({ chiave, video }))
      }, cercaOpera)
    },
    async cercaTesto(testo: string, tipo: 'tv' | 'movie') { return (await trova(testo, tipo, api())).slice(0, 20) },
    conferma,
    segna(chiavi: string[], come: 'dopo' | 'ignorata' | 'cercata') {
      const ins = db.prepare(`INSERT INTO opera (chiave, stato, il) VALUES (?,?,?) ON CONFLICT(chiave) DO UPDATE SET stato=excluded.stato`)
      transazione(db, () => {
        for (const c of chiavi) {
          if (come === 'cercata' && (db.prepare('SELECT dati FROM opera WHERE chiave = ?').get(c) as { dati: string } | undefined)?.dati === '{}') db.prepare('DELETE FROM opera WHERE chiave = ?').run(c)
          else ins.run(c, come, Date.now())
        }
      })
    },
    /** Scheda senza file: da TMDB o scritta a mano. */
    async crea(d: { tipo: Tipo; titolo?: string; serie?: boolean; tmdb?: { tipo: 'tv' | 'movie'; id: number }; stato: Parameters<typeof creaVisione>[2]['stato'] }) {
      const gia = d.tmdb && schedaTmdb(d.tmdb)
      if (gia) {
        if (db.prepare('SELECT 1 FROM visione WHERE anime_id = ?').get(gia)) throw new ErroreDati('È già tra gli altri video', 409)
        // Tolta dalla lista, ma conservata perché la segue un ospite.
        return { id: creaVisione(db, gia, { stato: d.stato }), animeId: gia }
      }
      const c = d.tmdb ? await api()(`/${d.tmdb.tipo}/${d.tmdb.id}`, 'it-IT') : null
      if (d.tmdb && !c) throw new ErroreDati('Questa scheda non c\'è più su TMDB', 404)
      const x = c ? candidato(c, d.tmdb!.tipo) : null
      const titolo = x?.titolo ?? d.titolo?.trim()
      if (!titolo) throw new ErroreDati('Scrivi il titolo')
      const r = transazione(db, () => nuovaScheda({ tipo: d.tipo, titolo, serie: x ? x.tipo === 'tv' : Boolean(d.serie) && DI_SERIE.includes(d.tipo), anno: x?.anno, copertina: x?.copertina, trama: x?.trama, tmdb: d.tmdb }))
      const id = creaVisione(db, r, { stato: d.stato })
      if (d.tmdb) await Promise.race([aggiorna(), new Promise((ok) => setTimeout(ok, 4000))])
      return { id, animeId: r }
    },
    /** Correzioni a mano: valgono più di TMDB e restano anche dopo gli aggiornamenti. */
    modifica(id: number, m: { tipo?: Tipo; titolo?: string; anno?: number | null; copertina?: string | null; sinossi?: string; stagioni?: { numero: number; episodi: number | null }[] }) {
      const a = db.prepare("SELECT formato FROM anime WHERE id = ? AND tipo <> 'anime'").get(id) as { formato: string } | undefined
      if (!a) throw new ErroreDati('Scheda non trovata', 404)
      if (m.copertina && URL.parse(m.copertina)?.protocol !== 'https:') throw new ErroreDati('La copertina deve essere un indirizzo https')
      transazione(db, () => {
        if (m.tipo) db.prepare('UPDATE anime SET tipo = ? WHERE id = ?').run(m.tipo, id)
        if (m.titolo !== undefined) impostaTitolo(db, id, m.titolo)
        if (m.sinossi !== undefined) impostaSinossi(db, id, m.sinossi)
        const s = scelteDi(id)
        if (m.anno !== undefined) s.anno = m.anno
        if (m.copertina !== undefined) s.copertina = m.copertina
        db.prepare('UPDATE anime SET scelte = ?, anno = ?, copertina = ? WHERE id = ?').run(JSON.stringify(s), ...((): [number | null, string | null] => {
          const ora = db.prepare('SELECT anno, copertina FROM anime WHERE id = ?').get(id) as { anno: number | null; copertina: string | null }
          return [s.anno !== undefined ? s.anno : ora.anno, s.copertina !== undefined ? s.copertina : ora.copertina]
        })(), id)
        if (m.stagioni && a.formato === 'TV') {
          const ins = db.prepare('INSERT INTO stagione_video (anime_id, numero, episodi, scelti) VALUES (?,?,0,?) ON CONFLICT(anime_id, numero) DO UPDATE SET scelti=excluded.scelti')
          for (const x of m.stagioni) ins.run(id, x.numero, x.episodi)
          ricalcola(db, id)
        }
      })
    },
    /** Cambia la scheda TMDB collegata; null la toglie e lascia i dati com'erano. */
    async collegaTmdb(id: number, url: string) {
      const a = db.prepare("SELECT formato FROM anime WHERE id = ? AND tipo <> 'anime'").get(id) as { formato: string } | undefined
      if (!a) throw new ErroreDati('Scheda non trovata', 404)
      const u = URL.parse(url.trim())
      const m = u && /^(www\.)?themoviedb\.org$/.test(u.hostname) ? /^\/(tv|movie)\/(\d+)/.exec(u.pathname) : null
      if (!m) throw new ErroreDati('Incolla il link della pagina su themoviedb.org, per esempio https://www.themoviedb.org/movie/129')
      if ((m[1] === 'tv') !== (a.formato === 'TV')) throw new ErroreDati(a.formato === 'TV' ? 'Questa è una serie: serve il link di una serie' : 'Questo è un film: serve il link di un film')
      const altra = schedaTmdb({ tipo: m[1], id: Number(m[2]) })
      if (altra && altra !== id) throw new ErroreDati('C\'è già un\'altra scheda con questi dati', 409)
      transazione(db, () => {
        db.prepare('UPDATE tmdb SET tipo=?, tmdb_id=?, manuale=1, scaricato_il=0 WHERE anime_id=?').run(m[1], Number(m[2]), id)
        db.prepare('UPDATE stagione_video SET tmdb = NULL WHERE anime_id = ?').run(id)
      })
      await scaricaDati(id, api())
    },
    /** I file tornano da abbinare; la scheda resta. */
    scollega(id: number) {
      transazione(db, () => {
        const gruppi = (db.prepare('SELECT DISTINCT gruppo FROM abbinamento WHERE anime_id = ?').all(id) as { gruppo: string }[]).map((r) => r.gruppo)
        const singoli = (db.prepare('SELECT f.gruppo FROM file_singolo s JOIN file f ON f.luogo = s.luogo AND f.percorso = s.percorso WHERE s.anime_id = ?').all(id) as { gruppo: string }[]).map((r) => r.gruppo)
        for (const g of [...gruppi, ...singoli]) if (!g.startsWith('archivio|@')) db.prepare('INSERT OR IGNORE INTO gruppo_video VALUES (?)').run(g)
        db.prepare('DELETE FROM abbinamento WHERE anime_id = ?').run(id)
        db.prepare('DELETE FROM file_singolo WHERE anime_id = ?').run(id)
      })
    },
    /** Sposta tra gli altri video gruppi trovati nelle cartelle degli anime, o li riporta indietro. */
    gruppi(gruppi: string[], si: boolean) {
      transazione(db, () => {
        for (const g of gruppi) {
          if (!db.prepare('SELECT 1 FROM file WHERE gruppo = ?').get(g)) throw new ErroreDati('Questi file non ci sono più: ripeti la scansione', 404)
          if (si) { db.prepare('INSERT OR IGNORE INTO gruppo_video VALUES (?)').run(g); db.prepare('DELETE FROM abbinamento WHERE gruppo = ? AND anime_id IS NULL').run(g) }
          else db.prepare('DELETE FROM gruppo_video WHERE gruppo = ?').run(g)
        }
      })
    },
  }
}

// ---------- Stagioni ----------

/**
 * Rimette in ordine una serie dopo una scansione, un aggiornamento da TMDB o una correzione: quanti episodi ha ogni stagione,
 * a quale numero comincia, e di conseguenza a quale episodio corrisponde ogni file. Se i numeri si spostano, si sposta anche ciò che è già stato visto.
 */
export function ricalcola(db: DB, id: number) {
  const a = db.prepare("SELECT formato, episodi FROM anime WHERE id = ? AND tipo <> 'anime'").get(id) as { formato: string; episodi: number | null } | undefined
  if (a?.formato !== 'TV') return
  // Speciali e prologhi non contano come episodi.
  db.prepare('UPDATE file SET riepilogo = 1 WHERE riepilogo = 0 AND (stagione = 0 OR episodio = 0 OR extra = 1) AND gruppo IN (SELECT gruppo FROM abbinamento WHERE anime_id = ?)').run(id)
  const gruppi = db.prepare(`SELECT f.gruppo, f.stagione, MIN(f.episodio) AS primo, MAX(COALESCE(f.fino, f.episodio)) AS ultimo FROM file f JOIN abbinamento b ON b.gruppo = f.gruppo
    WHERE b.anime_id = ? AND f.riepilogo = 0 AND f.episodio IS NOT NULL GROUP BY f.gruppo ORDER BY f.stagione`).all(id) as { gruppo: string; stagione: number; primo: number; ultimo: number }[]
  const prima = leggiStagioni(db, id).get(id) ?? []
  const righe = new Map((db.prepare('SELECT numero, tmdb, scelti FROM stagione_video WHERE anime_id = ?').all(id) as { numero: number; tmdb: number | null; scelti: number | null }[]).map((r) => [r.numero, r]))
  // Numerazione che prosegue da una stagione all'altra: la seconda comincia da 12 perché la prima finisce a 11.
  const ultimi = new Map<number, number>()
  for (const g of gruppi) ultimi.set(g.stagione, Math.max(ultimi.get(g.stagione) ?? 0, g.ultimo))
  // Tutto in una cartella, da 1 a 49, mentre TMDB ha quattro stagioni da 13.
  const noti = [...righe.values()].filter((r) => r.numero > 0).map((r) => r.scelti ?? r.tmdb ?? 0)
  const prima1 = righe.get(1)?.scelti ?? righe.get(1)?.tmdb ?? 0
  const unaSola = [...ultimi.keys()].every((n) => n === 1) && noti.length > 1 && prima1 > 0 && (ultimi.get(1) ?? 0) > prima1 + 3 && ultimi.get(1)! <= noti.reduce((a, b) => a + b, 0) + 3
  const continua = (g: (typeof gruppi)[number]) => unaSola || (g.stagione > 1 && g.primo > 3 && g.primo - 1 === ultimi.get(g.stagione - 1))
  const nuove = new Map<number, number>()
  for (const n of [...new Set([...righe.keys(), ...gruppi.map((g) => g.stagione)])].filter((n) => n > 0).sort((x, y) => x - y)) {
    const r = righe.get(n)
    const suoi = gruppi.filter((g) => g.stagione === n)
    const unici = suoi.filter(continua)
    const file = Math.max(0, ...suoi.filter((g) => !unici.includes(g)).map((g) => g.ultimo))
    const t = r?.tmdb ?? 0
    // Qualche episodio in più di TMDB è normale (episodi doppi divisi); molti di più sono un nome letto male.
    let quanti = r?.scelti ?? (file > t && (t === 0 || file <= t + 10) ? file : t)
    const precedenti = [...nuove.values()].reduce((s, x) => s + x, 0)
    if (unici.length && r?.scelti == null && !t) quanti = Math.max(quanti, Math.max(...unici.map((g) => g.ultimo)) - precedenti)
    nuove.set(n, quanti)
  }
  const dopo = inFila([...nuove].map(([numero, episodi]) => ({ numero, episodi })))
  const totale = dopo.reduce((s, x) => s + x.episodi, 0)
  const metti = db.prepare('INSERT INTO stagione_video (anime_id, numero, episodi) VALUES (?,?,?) ON CONFLICT(anime_id, numero) DO UPDATE SET episodi=excluded.episodi')
  db.prepare('UPDATE stagione_video SET episodi = 0 WHERE anime_id = ?').run(id)
  for (const [n, e] of nuove) metti.run(id, n, e)
  // Una stagione senza più file, dati di TMDB o numeri scritti a mano non serve.
  db.prepare('DELETE FROM stagione_video WHERE anime_id = ? AND episodi = 0 AND tmdb IS NULL AND scelti IS NULL').run(id)
  db.prepare('UPDATE anime SET episodi = ? WHERE id = ?').run(totale || null, id)
  const lega = db.prepare('UPDATE abbinamento SET da = ?, a = ?, scarto = ? WHERE gruppo = ? AND anime_id = ?')
  for (const { gruppo, stagione } of db.prepare('SELECT DISTINCT b.gruppo, f.stagione FROM abbinamento b JOIN file f ON f.gruppo = b.gruppo WHERE b.anime_id = ?').all(id) as { gruppo: string; stagione: number }[]) {
    const g = gruppi.find((x) => x.gruppo === gruppo)
    const s = dopo.find((x) => x.numero === stagione)
    // Zero compreso: il prologo resta collegato, ma tra gli speciali.
    if (g && continua(g)) lega.run(0, totale, 0, gruppo, id)
    else lega.run(0, stagione > 0 && s ? s.episodi : 9999, stagione > 0 && s ? 1 - s.primo : 0, gruppo, id)
  }
  if (prima.length && prima.some((x) => dopo.find((y) => y.numero === x.numero)?.primo !== x.primo)) sposta(db, id, prima, dopo, totale)
}

/** Porta dai numeri vecchi ai nuovi ciò che è legato a un episodio. */
function sposta(db: DB, id: number, prima: ReturnType<typeof inFila>, dopo: ReturnType<typeof inFila>, totale: number) {
  const nuovo = (n: number): number | null => {
    if (n <= 0) return n
    const s = stagioneDi(prima, n)
    const d = s && dopo.find((x) => x.numero === s.numero)
    return d && s ? d.primo + Math.min(n - s.primo, d.episodi - 1) : null
  }
  for (const v of db.prepare('SELECT id, episodio FROM visione WHERE anime_id = ?').all(id) as { id: number; episodio: number }[]) {
    db.prepare('UPDATE visione SET episodio = ? WHERE id = ?').run(Math.min(totale, nuovo(v.episodio) ?? v.episodio), v.id)
    const r = db.prepare('SELECT episodio FROM ripresa WHERE visione_id = ?').get(v.id) as { episodio: number } | undefined
    if (r) { const n = nuovo(r.episodio); n === null ? db.prepare('DELETE FROM ripresa WHERE visione_id = ?').run(v.id) : db.prepare('UPDATE ripresa SET episodio = ? WHERE visione_id = ?').run(n, v.id) }
    for (const d of db.prepare('SELECT id, da, a FROM visto WHERE visione_id = ?').all(v.id) as { id: number; da: number; a: number }[]) {
      const da = nuovo(d.da), al = nuovo(d.a)
      if (da !== null && al !== null) db.prepare('UPDATE visto SET da = ?, a = ? WHERE id = ?').run(da, Math.max(da, al), d.id)
    }
  }
  // Lo stesso per gli ospiti. Gli avvisi delle visioni insieme hanno i numeri vecchi: si perdono.
  for (const v of db.prepare('SELECT id, episodio FROM ospite_visione WHERE anime_id = ?').all(id) as { id: number; episodio: number }[]) {
    db.prepare('UPDATE ospite_visione SET episodio = ? WHERE id = ?').run(Math.min(totale, nuovo(v.episodio) ?? v.episodio), v.id)
    db.prepare('DELETE FROM ospite_insieme WHERE ospite_visione_id = ?').run(v.id)
    const r = db.prepare('SELECT episodio FROM ospite_ripresa WHERE ospite_visione_id = ?').get(v.id) as { episodio: number } | undefined
    const n = r && nuovo(r.episodio)
    if (r) n == null ? db.prepare('DELETE FROM ospite_ripresa WHERE ospite_visione_id = ?').run(v.id) : db.prepare('UPDATE ospite_ripresa SET episodio = ? WHERE ospite_visione_id = ?').run(n, v.id)
    for (const d of db.prepare('SELECT id, da, a FROM ospite_visto WHERE ospite_visione_id = ?').all(v.id) as { id: number; da: number; a: number }[]) {
      const da = nuovo(d.da), al = nuovo(d.a)
      if (da !== null && al !== null) db.prepare('UPDATE ospite_visto SET da = ?, a = ? WHERE id = ?').run(da, Math.max(da, al), d.id)
    }
  }
  for (const f of db.prepare('SELECT luogo, percorso, episodio FROM file_singolo WHERE anime_id = ?').all(id) as { luogo: string; percorso: string; episodio: number }[]) {
    const n = nuovo(f.episodio)
    if (n !== null) db.prepare('UPDATE file_singolo SET episodio = ? WHERE luogo = ? AND percorso = ?').run(n, f.luogo, f.percorso)
  }
  for (const [tabella, colonne] of [['episodio', ['titolo', 'trama', 'inglese', 'data', 'titolo_en']], ['titolo_episodio', ['titolo']]] as const) {
    const righe = db.prepare(`SELECT numero, ${colonne.join(', ')} FROM ${tabella} WHERE anime_id = ?`).all(id) as Record<string, string | number | null>[]
    db.prepare(`DELETE FROM ${tabella} WHERE anime_id = ?`).run(id)
    const ins = db.prepare(`INSERT OR IGNORE INTO ${tabella} (anime_id, numero, ${colonne.join(', ')}) VALUES (?,?${',?'.repeat(colonne.length)})`)
    for (const r of righe) { const n = nuovo(Number(r.numero)); if (n !== null) ins.run(id, n, ...colonne.map((c) => r[c])) }
  }
}

/** Dopo ogni scansione: i file nuovi di un'opera già in lista si collegano da soli, e le stagioni si aggiornano. */
export function completaAltri(db: DB) {
  transazione(db, () => {
    // Un'opera già collegata si riconosce dagli altri suoi file.
    const nuove = leggiOpere(db)
    if (nuove.size) {
      const sue = new Map<string, number>()
      for (const f of db.prepare(`SELECT f.percorso, f.nome, f.stagione, COALESCE(s.anime_id, b.anime_id) AS id FROM file f
        LEFT JOIN file_singolo s ON s.luogo = f.luogo AND s.percorso = f.percorso LEFT JOIN abbinamento b ON b.gruppo = f.gruppo
        JOIN anime a ON a.id = COALESCE(s.anime_id, b.anime_id) WHERE a.tipo <> 'anime' OR substr(f.percorso, 1, 1) = '@'`).all() as { percorso: string; nome: string; stagione: number; id: number }[]) {
        const v = leggiFile(f)
        if (v && v.genere !== 'amatoriale') sue.set(v.chiave, f.id)
      }
      for (const [chiave, op] of nuove) {
        const id = sue.get(chiave)
        if (id === undefined) continue
        if (op.video.serie) for (const g of new Set(op.file.map((f) => f.gruppo))) db.prepare('INSERT OR IGNORE INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,0,1,?,0)').run(g, id)
        else for (const f of op.file) db.prepare('INSERT OR IGNORE INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,1)').run(f.luogo, f.percorso, id)
      }
    }
    for (const { id } of db.prepare("SELECT id FROM anime WHERE tipo <> 'anime' AND formato = 'TV'").all() as { id: number }[]) ricalcola(db, id)
  })
}

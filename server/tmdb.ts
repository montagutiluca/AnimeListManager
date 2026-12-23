import { transazione, type DB } from './db.ts'
import { cercaPerId, salvaMedia, type CercaPerId } from './anilist.ts'
import { ErroreDati } from './errori.ts'
import { conNumero, sembraItaliano } from './titoli.ts'

// ---------- Fonti ----------

/** Richiesta all'API di TMDB; null se la pagina non esiste. */
export type Chiedi = (percorso: string, lingua: string, altro?: Record<string, string>) => Promise<any>
export interface Collegamento { tipo: 'tv' | 'movie'; id: number; stagione: number | null }
export type Mappa = () => Promise<Map<number, Collegamento>>

const attendi = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function creaChiedi(chiave: string): Chiedi {
  // TMDB rilascia due credenziali: la "API Key" breve e il "Read Access Token", che è un JWT.
  const token = chiave.startsWith('eyJ')
  return async (percorso, lingua, altro) => {
    for (let tentativo = 0; ; tentativo++) {
      const r = await fetch(`https://api.themoviedb.org/3${percorso}?${new URLSearchParams({ language: lingua, ...altro, ...(token ? {} : { api_key: chiave }) })}`, {
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${chiave}` } : {}) },
        signal: AbortSignal.timeout(20_000),
      })
      if (r.ok) return r.json()
      if (r.status === 404) return null
      if (r.status === 401) throw new ErroreDati('TMDB non riconosce questa chiave: controlla di averla copiata per intero')
      if ((r.status === 429 || r.status >= 500) && tentativo < 3) {
        await attendi((Number(r.headers.get('retry-after')) || 2 ** tentativo) * 1000)
        continue
      }
      throw new Error(`TMDB non ha risposto correttamente (${r.status})`)
    }
  }
}

/** Elenco pubblico che collega gli ID di AniList a quelli di TMDB. */
export const scaricaMappa: Mappa = async () => {
  const r = await fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json', { signal: AbortSignal.timeout(60_000) })
  if (!r.ok) throw new Error(`L'elenco degli ID non è disponibile (${r.status})`)
  const mappa = new Map<number, Collegamento>()
  for (const v of await r.json() as any[]) {
    const id = v.themoviedb_id
    const tipo = id?.tv ? 'tv' : id?.movie ? 'movie' : null
    if (!tipo) continue
    for (const a of [v.anilist_id].flat()) {
      if (a) mappa.set(a, { tipo, id: [id[tipo]].flat()[0], stagione: tipo === 'tv' ? v.season?.tmdb ?? null : null })
    }
  }
  return mappa
}

// ---------- Episodi ----------

export interface EpisodioTmdb { name: string | null; overview: string | null; air_date: string | null }
export interface Regola {
  stagione: number | null
  /** Posizione del primo episodio nella stagione di TMDB, se corretta a mano. */
  primo: number | null
  episodi: number | null
  inizio: string | null
  fine: string | null
  haSeguito: boolean
  /** Stagione scelta a mano: non se ne cercano altre. */
  manuale?: boolean
}

const GIORNO = 86_400_000
const giorni = (d: string) => Date.parse(d) / GIORNO

/**
 * Episodi di un anime tra quelli di TMDB, che a volte unisce più stagioni in una o divide le serie lunghe:
 * il punto di partenza si ricava dalla data di uscita. Restituisce i numeri (stagione, indice) scelti.
 */
export async function scegliEpisodi(numeri: number[], leggi: (n: number) => Promise<EpisodioTmdb[]>, r: Regola) {
  const ordinati = r.stagione === 0 ? [0] : numeri.filter((n) => n > 0).sort((a, b) => a - b)
  const scelti: { stagione: number; indice: number }[] = []
  const dentro = (d: string | null | undefined) => Boolean(d && r.inizio && Math.abs(giorni(r.inizio) - giorni(d)) <= 21)
  let k = ordinati.indexOf(r.stagione ?? ordinati[0])
  if (k < 0 && r.manuale) return scelti
  k = Math.max(0, k)
  let da = -1
  for (; k < ordinati.length; k++) {
    const eps = await leggi(ordinati[k])
    const prima = eps[0]?.air_date
    const ultima = eps.at(-1)?.air_date
    if (r.primo !== null) da = r.primo - 1
    // Le anteprime possono anticipare l'uscita di qualche settimana.
    else if (dentro(prima)) da = 0
    // TMDB non ha ancora gli episodi di questa stagione.
    else if (r.inizio && ultima && giorni(r.inizio) > giorni(ultima) + 3) da = -1
    else if (!r.inizio || !prima || eps.length === r.episodi) da = 0
    else da = eps.findIndex((e) => e.air_date && giorni(e.air_date) >= giorni(r.inizio!) - 3)
    if (da >= 0 || r.stagione !== null) break
  }
  if (da < 0 && r.stagione !== null && !r.manuale) {
    // TMDB rinumera le stagioni e l'elenco degli ID resta indietro: si cerca quella uscita alla stessa data.
    for (k = 0; k < ordinati.length && da < 0; k++) if (dentro((await leggi(ordinati[k]))[0]?.air_date)) da = 0
    k--
  }
  if (da < 0) return scelti
  const iniziale = await leggi(ordinati[k])
  if (da === 0 && r.primo === null && r.inizio && r.episodi && iniziale.length < r.episodi && iniziale[0]?.air_date && numeri.includes(0) && r.stagione !== 0) {
    // Il primo episodio, se è un prologo, a volte sta tra gli speciali.
    const limite = giorni(iniziale[0].air_date)
    const speciali = (await leggi(0)).flatMap((e, indice) =>
      e.air_date && giorni(e.air_date) >= giorni(r.inizio!) - 1 && giorni(e.air_date) < limite ? [{ stagione: 0, indice }] : [])
    if (speciali.length <= r.episodi - iniziale.length) scelti.push(...speciali)
  }
  const manca = () => (r.episodi ?? Infinity) - scelti.length
  for (let prima = true; k < ordinati.length && manca() > 0; k++, prima = false) {
    const eps = await leggi(ordinati[k])
    // Nelle stagioni successive si entra solo per le serie lunghe, e mai oltre la data di fine.
    if (!prima && (r.fine === null ? r.episodi !== null || r.haSeguito : !eps[0]?.air_date || giorni(eps[0].air_date) > giorni(r.fine) + 7)) break
    for (let i = prima ? da : 0; i < eps.length && manca() > 0; i++) scelti.push({ stagione: ordinati[k], indice: i })
  }
  // Serie brevi che TMDB raccoglie a gruppi (5 episodi in uno): i numeri non corrisponderebbero.
  if (r.fine && r.primo === null && r.episodi && scelti.length * 2 <= r.episodi && r.episodi % scelti.length === 0) return []
  return scelti
}

const vero = (nome: string | null | undefined) => (nome && !/^(episodio|episode|第)\s*\d+(話)?$/i.test(nome.trim()) ? nome.trim() : null)
const pieno = (t: string | null | undefined) => t?.trim() || null

interface Episodio { titolo: string | null; trama: string | null; inglese: number; titoloEn: number; data: string | null }
interface Testi { nome: string | null; sinossi: string | null; episodi: Episodio[]; completo: boolean }

export async function scaricaTesti(chiedi: Chiedi, c: Collegamento, r: Omit<Regola, 'stagione'>): Promise<Testi | null> {
  const d = await chiedi(`/${c.tipo}/${c.id}`, 'it-IT')
  if (!d) return null
  if (c.tipo === 'movie') {
    const sinossi = pieno(d.overview)
    return { nome: pieno(d.title), sinossi, episodi: [], completo: Boolean(sinossi) }
  }
  const stagione = (n: number, lingua: string) => chiedi(`/tv/${c.id}/season/${n}`, lingua)
  const leggi = async (n: number) => ((await stagione(n, 'it-IT'))?.episodes ?? []) as EpisodioTmdb[]
  const scelti = await scegliEpisodi((d.seasons ?? []).map((s: { season_number: number }) => s.season_number), leggi, { ...r, stagione: c.stagione })
  const episodi: Episodio[] = []
  for (const s of scelti) {
    const it = (await leggi(s.stagione))[s.indice]
    let titolo = vero(it.name)
    let trama = pieno(it.overview)
    let inglese = 0
    const titoloEn = titolo ? 0 : 1
    if (!titolo || !trama) {
      const en = (await stagione(s.stagione, 'en-US'))?.episodes?.[s.indice] as EpisodioTmdb | undefined
      titolo ??= vero(en?.name)
      if (!trama && (trama = pieno(en?.overview))) inglese = 1
    }
    episodi.push({ titolo, trama, inglese, titoloEn, data: it.air_date || null })
  }
  // La sinossi della stagione vale solo se l'anime comincia con quella stagione.
  const base = scelti.find((s) => s.stagione > 0)
  const propria = base?.indice === 0 && base.stagione > 1 ? pieno((await stagione(base.stagione, 'it-IT'))?.overview) : null
  const sinossi = propria ?? pieno(d.overview)
  return { nome: pieno(d.name), sinossi, episodi, completo: Boolean(sinossi) && episodi.length > 0 && episodi.every((e) => e.titolo && e.trama && !e.inglese) }
}

// ---------- Archiviazione ----------

interface Riga {
  id: number; tipo: 'tv' | 'movie'; tmdb_id: number; stagione: number | null; primo: number | null; manuale: number
  episodi: number | null; inizio: string | null; fine: string | null; relazioni: string
  titolo_romaji: string | null; titolo_inglese: string | null
}

export interface Testo {
  aggiorna: () => Promise<void>
  uno: (animeId: number) => Promise<void>
  stato: () => { presente: boolean; inCorso: boolean; fatti: number; totale: number; errore: string | null }
  impostaChiave: (chiave: string) => Promise<void>
}

export function leggiChiave(db: DB): string | null {
  return (db.prepare("SELECT valore FROM impostazione WHERE chiave = 'tmdb'").get() as { valore: string } | undefined)?.valore ?? null
}

export function creaTesti(db: DB, o: { cerca?: CercaPerId; mappa?: Mappa; chiedi?: (chiave: string) => Chiedi } = {}): Testo {
  const cerca = o.cerca ?? cercaPerId
  const mappa = o.mappa ?? scaricaMappa
  const crea = o.chiedi ?? creaChiedi
  const avanzamento = { inCorso: false, fatti: 0, totale: 0, errore: null as string | null }

  /** Cerca gli ID TMDB mancanti e completa le date di uscita degli anime salvati prima che servissero. */
  async function collega(animeId: number | null) {
    const righe = db.prepare(`SELECT a.id, a.anilist_id, a.inizio FROM anime a LEFT JOIN tmdb t ON t.anime_id = a.id
      WHERE a.tipo = 'anime' AND (? IS NULL OR a.id = ?) AND (COALESCE(t.mappato_il, 0) = 0 OR (t.tmdb_id IS NULL AND t.mappato_il < ?))`)
      .all(animeId, animeId, Date.now() - 30 * GIORNO) as { id: number; anilist_id: number; inizio: string | null }[]
    if (!righe.length) return
    const senzaData = righe.filter((r) => !r.inizio).map((r) => r.anilist_id)
    const [ids, media] = await Promise.all([mappa(), senzaData.length ? cerca('id_in', senzaData) : []])
    transazione(db, () => {
      for (const m of media) if (db.prepare('SELECT 1 FROM anime WHERE anilist_id = ?').get(m.id)) salvaMedia(db, m)
      for (const r of righe) {
        const c = ids.get(r.anilist_id)
        // L'anime può essere stato eliminato nel frattempo.
        db.prepare(`INSERT INTO tmdb (anime_id, tipo, tmdb_id, stagione, mappato_il) SELECT id,?,?,?,? FROM anime WHERE id = ?
          ON CONFLICT(anime_id) DO UPDATE SET tipo=excluded.tipo, tmdb_id=excluded.tmdb_id, stagione=excluded.stagione,
          mappato_il=excluded.mappato_il WHERE manuale = 0`).run(c?.tipo ?? null, c?.id ?? null, c?.stagione ?? null, Date.now(), r.id)
      }
    })
  }

  function salva(r: Riga, t: Testi | null) {
    transazione(db, () => {
      if (!db.prepare('SELECT 1 FROM tmdb WHERE anime_id = ?').get(r.id)) return
      db.prepare('UPDATE tmdb SET sinossi=?, completo=?, scaricato_il=? WHERE anime_id=?').run(t?.sinossi ?? null, t?.completo ? 1 : 0, Date.now(), r.id)
      db.prepare('DELETE FROM episodio WHERE anime_id = ?').run(r.id)
      const ins = db.prepare('INSERT INTO episodio (anime_id, numero, titolo, trama, inglese, data, titolo_en) VALUES (?,?,?,?,?,?,?)')
      t?.episodi.forEach((e, i) => ins.run(r.id, i + 1, e.titolo, e.trama, e.inglese, e.data, e.titoloEn))
      // Un seguito con un titolo proprio non deve prendere quello generale della serie.
      const derivata = /"tipo":"(PREQUEL|PARENT)"/.test(r.relazioni)
      const nome = t?.nome && sembraItaliano(t.nome) ? conNumero(t.nome, r.titolo_inglese, r.titolo_romaji) : null
      if (nome && (r.tipo === 'movie' || !derivata || nome !== t!.nome)) {
        db.prepare(`INSERT INTO titolo_italiano (anime_id, titolo) VALUES (?,?)
          ON CONFLICT(anime_id) DO UPDATE SET titolo = COALESCE(titolo, excluded.titolo)`).run(r.id, nome)
      }
    })
  }

  async function scarica(righe: Riga[], chiave: string, avanti = () => {}) {
    const base = crea(chiave)
    // Le stagioni della stessa serie chiedono le stesse pagine.
    const memoria = new Map<string, Promise<any>>()
    const chiedi: Chiedi = (p, l) => {
      const k = `${p}|${l}`
      if (!memoria.has(k)) memoria.set(k, base(p, l))
      return memoria.get(k)!
    }
    const coda = [...righe]
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let r = coda.shift(); r; r = coda.shift()) {
        salva(r, await scaricaTesti(chiedi, { tipo: r.tipo, id: r.tmdb_id, stagione: r.stagione },
          { primo: r.primo, episodi: r.episodi, inizio: r.inizio, fine: r.fine, haSeguito: /"tipo":"SEQUEL"/.test(r.relazioni), manuale: Boolean(r.manuale) }))
        avanti()
      }
    }).map((p) => p.catch((e) => { coda.length = 0; throw e })))
  }

  const SELEZIONE = `SELECT a.id, t.tipo, t.tmdb_id, t.stagione, t.primo, t.manuale, a.episodi, a.inizio, a.fine, a.relazioni, a.titolo_romaji, a.titolo_inglese
    FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo = 'anime' AND t.tmdb_id IS NOT NULL`

  let coda: Promise<void> = Promise.resolve()
  async function aggiornaDavvero() {
    const chiave = leggiChiave(db)
    if (!chiave) return
    Object.assign(avanzamento, { inCorso: true, fatti: 0, totale: 0, errore: null })
    try {
      await collega(null)
      const ora = Date.now()
      const righe = db.prepare(`${SELEZIONE} AND (t.scaricato_il = 0
        OR (COALESCE(a.stato_uscita,'') NOT IN ('FINISHED','CANCELLED') AND t.scaricato_il < ?)
        OR (t.completo = 0 AND t.scaricato_il < ?)) ORDER BY EXISTS (SELECT 1 FROM visione v WHERE v.anime_id = a.id AND v.stato = 'in_corso') DESC, a.id`)
        .all(ora - GIORNO, ora - 30 * GIORNO) as unknown as Riga[]
      avanzamento.totale = righe.length
      await scarica(righe, chiave, () => { avanzamento.fatti++ })
    } catch (e) {
      avanzamento.errore = (e as Error).message
      throw e
    } finally {
      avanzamento.inCorso = false
    }
  }
  const aggiorna = () => (coda = coda.catch(() => {}).then(aggiornaDavvero))

  return {
    aggiorna,
    async uno(animeId) {
      const chiave = leggiChiave(db)
      if (!chiave) return
      await collega(animeId)
      await scarica(db.prepare(`${SELEZIONE} AND a.id = ?`).all(animeId) as unknown as Riga[], chiave)
    },
    stato: () => ({ presente: leggiChiave(db) !== null, ...avanzamento }),
    async impostaChiave(testo) {
      const chiave = testo.trim()
      if (!chiave) return void db.prepare("DELETE FROM impostazione WHERE chiave = 'tmdb'").run()
      if (!/^[\w.-]{20,}$/.test(chiave)) throw new ErroreDati('Questa non sembra una chiave TMDB: copiala per intero, senza spazi')
      await crea(chiave)('/configuration', 'it-IT')
      db.prepare("INSERT INTO impostazione (chiave, valore) VALUES ('tmdb', ?) ON CONFLICT(chiave) DO UPDATE SET valore=excluded.valore").run(chiave)
      aggiorna().catch((e) => console.error('Testi italiani non aggiornati:', e.message))
    },
  }
}

/** Corregge l'abbinamento a mano; `url` vuoto = torna a quello automatico. */
export function impostaTmdb(db: DB, animeId: number, o: { url: string; primo: number | null }) {
  const testo = o.url.trim()
  if (!testo) {
    db.prepare(`UPDATE tmdb SET tipo=NULL, tmdb_id=NULL, stagione=NULL, primo=NULL, manuale=0, mappato_il=0, scaricato_il=0, sinossi=NULL WHERE anime_id=?`).run(animeId)
    db.prepare('DELETE FROM episodio WHERE anime_id = ?').run(animeId)
    return
  }
  const u = URL.parse(testo)
  const m = u && /^(www\.)?themoviedb\.org$/.test(u.hostname) ? /^\/(tv|movie)\/(\d+)(?:-[^/]*)?(?:\/season\/(\d+))?/.exec(u.pathname) : null
  if (!m) throw new ErroreDati('Incolla il link della pagina su themoviedb.org, per esempio https://www.themoviedb.org/tv/209867/season/1')
  db.prepare(`INSERT INTO tmdb (anime_id, tipo, tmdb_id, stagione, primo, manuale, mappato_il) VALUES (?,?,?,?,?,1,?)
    ON CONFLICT(anime_id) DO UPDATE SET tipo=excluded.tipo, tmdb_id=excluded.tmdb_id, stagione=excluded.stagione, primo=excluded.primo,
    manuale=1, mappato_il=excluded.mappato_il, scaricato_il=0`)
    .run(animeId, m[1], Number(m[2]), m[1] === 'tv' ? Number(m[3] ?? 1) : null, m[1] === 'tv' ? o.primo : null, Date.now())
}

/** Sinossi scritta a mano; vuota = torna a quella automatica. */
export function impostaSinossi(db: DB, animeId: number, testo: string) {
  db.prepare('INSERT INTO tmdb (anime_id, sinossi_scelta) VALUES (?,?) ON CONFLICT(anime_id) DO UPDATE SET sinossi_scelta=excluded.sinossi_scelta')
    .run(animeId, testo.trim() || null)
}

export function testiDi(db: DB, animeId: number) {
  const t = db.prepare('SELECT tipo, tmdb_id, stagione, primo, manuale, sinossi, sinossi_scelta FROM tmdb WHERE anime_id = ?').get(animeId) as
    { tipo: string; tmdb_id: number | null; stagione: number | null; primo: number | null; manuale: number; sinossi: string | null; sinossi_scelta: string | null } | undefined
  const inglese = (db.prepare('SELECT sinossi FROM anime WHERE id = ?').get(animeId) as { sinossi: string | null }).sinossi
  const italiana = t?.sinossi_scelta ?? t?.sinossi ?? null
  return {
    sinossi: italiana ?? inglese,
    sinossiInglese: italiana === null,
    episodi: db.prepare(`SELECT n.numero, COALESCE(c.titolo, e.titolo) AS titolo, e.trama, COALESCE(e.inglese, 0) AS inglese, e.data
      FROM (SELECT numero FROM episodio WHERE anime_id = ?1 UNION SELECT numero FROM titolo_episodio WHERE anime_id = ?1) n
      LEFT JOIN episodio e ON e.anime_id = ?1 AND e.numero = n.numero
      LEFT JOIN titolo_episodio c ON c.anime_id = ?1 AND c.numero = n.numero ORDER BY n.numero`).all(animeId),
    tmdb: t?.tmdb_id ? {
      url: `https://www.themoviedb.org/${t.tipo}/${t.tmdb_id}${t.stagione !== null ? `/season/${t.stagione}` : ''}`, primo: t.primo, manuale: Boolean(t.manuale),
    } : null,
    chiaveTmdb: leggiChiave(db) !== null,
  }
}

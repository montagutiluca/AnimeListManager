import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { creaVisione, modificaVisione, type Stato } from './lista.ts'
import { TITOLO } from './titoli.ts'

/*
 * Sincronizzazione con AniList nei due versi.
 * Per ogni anime si ricorda l'ultimo stato concordato, visto dai due lati: così si sa chi è cambiato.
 * Se sono cambiati entrambi vince l'app. Le eliminazioni non passano mai da sole dall'altra parte.
 * Il gettone sta in un file a parte: le copie del database non lo contengono.
 */

/** Numero pubblico dell'applicazione registrata su AniList: non è un segreto. */
export const CLIENT = 61241
export const INDIRIZZO = `https://anilist.co/api/v2/oauth/authorize?client_id=${CLIENT}&response_type=token`

const MINUTO = 60_000
/** Ogni quanto si guarda se su AniList è cambiato qualcosa. */
const OGNI = 15 * MINUTO
/** Dopo un errore si aspetta prima di riprovare da soli. */
const PAUSA = 5 * MINUTO
/** Oltre questi cambiamenti in arrivo tutti insieme si chiede conferma. */
export const MOLTI = 20

const STATI_AL = ['CURRENT', 'PLANNING', 'COMPLETED', 'DROPPED', 'PAUSED', 'REPEATING'] as const
type StatoAL = (typeof STATI_AL)[number]
const VERSO: Record<Stato, StatoAL> = { in_corso: 'CURRENT', completato: 'COMPLETED', in_pausa: 'PAUSED', droppato: 'DROPPED', da_guardare: 'PLANNING' }
const DA: Record<Exclude<StatoAL, 'REPEATING'>, Stato> = { CURRENT: 'in_corso', COMPLETED: 'completato', PAUSED: 'in_pausa', DROPPED: 'droppato', PLANNING: 'da_guardare' }

/** `volte`: rewatch già finiti. `voto` assente nello stato concordato = mai sincronizzato. */
export interface Voce { stato: StatoAL; episodio: number; volte: number; voto?: number | null }
type Gruppo = 'avanzamento' | 'voto'
interface Sua { id: number; anilistId: number; titolo: string; il: number; dati: Voce }
interface Mia { animeId: number; titolo: string; principale: number; rewatch: number | null; fermo: number | null; dati: Voce }
interface Base { voce: number | null; mio: Voce | null; suo: Voce; suoIl: number; il: number }

const uguali = (g: Gruppo, a: Voce, b: Voce) =>
  g === 'voto' ? (a.voto ?? null) === (b.voto ?? null) : a.stato === b.stato && a.episodio === b.episodio && a.volte === b.volte
const copia = (g: Gruppo, da: Voce, in_: Voce) =>
  g === 'voto' ? { ...in_, voto: da.voto ?? null } : { ...in_, stato: da.stato, episodio: da.episodio, volte: da.volte }

/** Come si presenta ogni anime su AniList, che ne tiene una voce sola: visione più avanti, più l'eventuale rewatch in corso. */
export function leggiMie(db: DB): Map<number, Mia> {
  const righe = db.prepare(`SELECT v.id, v.anime_id, a.anilist_id, ${TITOLO} AS titolo, v.stato, v.episodio, v.voto, v.rewatch, v.rewatch_precedenti
    FROM visione v JOIN anime a ON a.id = v.anime_id WHERE a.tipo = 'anime' ORDER BY v.id`).all() as unknown as
    { id: number; anime_id: number; anilist_id: number; titolo: string; stato: Stato; episodio: number; voto: number | null; rewatch: number; rewatch_precedenti: number }[]
  const gruppi = Map.groupBy(righe, (r) => r.anilist_id)
  return new Map([...gruppi].map(([anilistId, v]) => {
    const prime = v.filter((x) => !x.rewatch)
    const p = (prime.length ? prime : v).reduce((a, b) =>
      (Number(b.stato === 'completato') - Number(a.stato === 'completato') || b.episodio - a.episodio) > 0 ? b : a)
    const altre = v.filter((x) => x.rewatch && x !== p)
    const inCorso = altre.findLast((x) => x.stato === 'in_corso')
    const volte = v.reduce((s, x) => s + x.rewatch_precedenti, 0) + altre.filter((x) => x.stato === 'completato').length
    return [anilistId, {
      animeId: p.anime_id, titolo: p.titolo, principale: p.id, rewatch: inCorso?.id ?? null, fermo: altre.findLast((x) => x.stato === 'in_pausa')?.id ?? null,
      dati: { stato: inCorso ? 'REPEATING' : VERSO[p.stato], episodio: (inCorso ?? p).episodio, volte, voto: p.voto },
    } satisfies Mia]
  }))
}

/** Porta nell'app un cambiamento fatto su AniList. */
export function applicaSua(db: DB, anilistId: number, s: Voce, gruppi: Gruppo[]) {
  const m = leggiMie(db).get(anilistId)
  if (!m) return
  if (gruppi.includes('voto')) modificaVisione(db, m.principale, { voto: s.voto ?? null })
  if (!gruppi.includes('avanzamento')) return
  const { episodi } = db.prepare('SELECT episodi FROM anime WHERE id = ?').get(m.animeId) as { episodi: number | null }
  const episodio = Math.min(s.episodio, episodi ?? Infinity)
  // Su AniList si può segnare completato senza dire a che episodio si è.
  const finito = { stato: 'completato' as const, episodio: episodio || undefined }
  if (s.stato === 'REPEATING') {
    let id = m.rewatch ?? m.fermo
    if (id === null) {
      if (m.dati.stato !== 'COMPLETED') modificaVisione(db, m.principale, { stato: 'completato' })
      id = creaVisione(db, m.animeId, { stato: 'in_corso', rewatch: true })
    }
    modificaVisione(db, id, { stato: 'in_corso', episodio })
  } else if (m.rewatch !== null) {
    if (s.stato !== 'COMPLETED') modificaVisione(db, m.rewatch, { stato: s.stato === 'PLANNING' ? 'in_pausa' : DA[s.stato], episodio })
    // Se il conto dei rewatch non è salito, quello in corso è stato lasciato a metà.
    else modificaVisione(db, m.rewatch, s.volte > m.dati.volte ? { stato: 'completato' } : { stato: 'in_pausa' })
  } else modificaVisione(db, m.principale, s.stato === 'COMPLETED' ? finito : { stato: DA[s.stato], episodio })
  const scarto = s.volte - leggiMie(db).get(anilistId)!.dati.volte
  if (scarto) db.prepare('UPDATE visione SET rewatch_precedenti = max(0, rewatch_precedenti + ?) WHERE id = ?').run(scarto, m.principale)
}

type Decisione = 'invia' | 'ricevi' | 'pari' | 'niente'
function decidi(g: Gruppo, m: Voce, s: Voce, b: Base | undefined): { cosa: Decisione; conflitto: boolean } {
  const noto = b?.mio && (g === 'avanzamento' || (b.mio.voto !== undefined && b.suo.voto !== undefined))
  // Primo confronto: vince l'app, ma un voto che nell'app manca non si cancella da AniList.
  if (!noto) return { cosa: uguali(g, m, s) ? 'pari' : g === 'voto' && m.voto === null ? 'ricevi' : 'invia', conflitto: false }
  const io = !uguali(g, m, b.mio!), loro = !uguali(g, s, b.suo)
  if (!io && !loro) return { cosa: 'niente', conflitto: false }
  if (uguali(g, m, s)) return { cosa: 'pari', conflitto: false }
  return { cosa: io ? 'invia' : 'ricevi', conflitto: io && loro }
}

interface Impostazioni { utente: number | null; avviata: boolean; voti: boolean; privato: boolean }
interface Conto { gettone: string; id: number; nome: string; scade: number | null }
export interface Sospeso { anilistId: number; titolo: string; manca: 'app' | 'anilist'; animeId: number | null }

class Scaduto extends Error {}

const CAMPI = 'id mediaId status progress repeat score(format:POINT_100) updatedAt'
interface VoceAL { id: number; mediaId: number; status: StatoAL | null; progress: number | null; repeat: number | null; score: number | null; updatedAt: number | null; media?: { title: { romaji: string | null; english: string | null } } | null }
const daAL = (e: VoceAL): Sua => ({
  id: e.id, anilistId: e.mediaId, il: e.updatedAt ?? 0, titolo: e.media?.title.english ?? e.media?.title.romaji ?? `AniList ${e.mediaId}`,
  dati: { stato: e.status ?? 'PLANNING', episodio: e.progress ?? 0, volte: e.repeat ?? 0, voto: e.score ? Math.max(1, Math.round(e.score / 10)) : null },
})

export function creaSincro(db: DB, o: {
  /** File con il gettone. */
  percorso: string
  /** Scarica le schede mancanti e le salva; restituisce gli ID AniList trovati e quelli dell'app. */
  aggiungi: (anilistId: number[]) => Promise<Map<number, number>>
  chiama?: typeof fetch
  attendi?: (ms: number) => Promise<unknown>
}) {
  const attendi = o.attendi ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const manda = o.chiama ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  let conto: Conto | null = existsSync(o.percorso) ? JSON.parse(readFileSync(o.percorso, 'utf8')) : null
  let scaduto = false, errore: string | null = null, erroreIl = 0, ultimo: number | null = null, fermi = 0
  let inCorso: Promise<void> | null = null, fatti = 0, totale = 0
  let sospesi: Sospeso[] = []
  /** Voci rifiutate da AniList: si riprova più tardi, senza fermare le altre. */
  const rifiutate = new Map<number, { titolo: string; motivo: string; il: number }>()

  const leggiImp = (): Impostazioni => ({
    utente: null, avviata: false, voti: true, privato: true,
    ...JSON.parse((db.prepare("SELECT valore FROM impostazione WHERE chiave = 'anilist'").get() as { valore: string } | undefined)?.valore ?? '{}'),
  })
  const salvaImp = (i: Partial<Impostazioni>) => db.prepare("INSERT INTO impostazione (chiave, valore) VALUES ('anilist', ?) ON CONFLICT(chiave) DO UPDATE SET valore=excluded.valore")
    .run(JSON.stringify({ ...leggiImp(), ...i }))
  const gruppiAttivi = (): Gruppo[] => (leggiImp().voti ? ['avanzamento', 'voto'] : ['avanzamento'])

  const leggiBasi = () => new Map((db.prepare('SELECT * FROM sincro').all() as { anilist_id: number; voce_id: number | null; mio: string | null; suo: string; suo_il: number; il: number }[])
    .map((r): [number, Base] => [r.anilist_id, { voce: r.voce_id, mio: r.mio && JSON.parse(r.mio), suo: JSON.parse(r.suo), suoIl: r.suo_il, il: r.il }]))
  const salvaBase = (anilistId: number, b: Base) => db.prepare(`INSERT INTO sincro (anilist_id, voce_id, mio, suo, suo_il, il) VALUES (?,?,?,?,?,?)
    ON CONFLICT(anilist_id) DO UPDATE SET voce_id=excluded.voce_id, mio=excluded.mio, suo=excluded.suo, suo_il=excluded.suo_il, il=excluded.il`)
    .run(anilistId, b.voce, b.mio && JSON.stringify(b.mio), JSON.stringify(b.suo), b.suoIl, b.il)
  const togliBase = (anilistId: number) => db.prepare('DELETE FROM sincro WHERE anilist_id = ?').run(anilistId)
  /** Segna come concordati i gruppi indicati; degli altri resta quello che si sapeva. */
  function concorda(anilistId: number, m: Voce, s: Sua, gruppi: Gruppo[], b: Base | undefined, il = b?.il ?? 0) {
    const vuoto = (v: Voce): Voce => ({ stato: v.stato, episodio: v.episodio, volte: v.volte })
    let mio = b?.mio ?? vuoto(m), suo = b?.mio ? b.suo : vuoto(s.dati)
    for (const g of gruppi) { mio = copia(g, m, mio); suo = copia(g, s.dati, suo) }
    salvaBase(anilistId, { voce: s.id, mio, suo, suoIl: Math.max(s.il, b?.suoIl ?? 0), il })
  }
  function registra(titolo: string, anilistId: number, tipo: 'arrivato' | 'conflitto', prima: Voce | null, dopo: Voce) {
    db.prepare('INSERT INTO sincro_registro (il, anilist_id, titolo, tipo, prima, dopo) VALUES (?,?,?,?,?,?)').run(Date.now(), anilistId, titolo, tipo, prima && JSON.stringify(prima), JSON.stringify(dopo))
    db.exec('DELETE FROM sincro_registro WHERE id <= (SELECT max(id) FROM sincro_registro) - 100')
  }

  // AniList conta le richieste al minuto: si resta sotto il limite che dichiara, lasciando spazio al resto dell'app.
  let intervallo = 2500, prossima = 0
  async function chiedi<T>(query: string, variables: object = {}, gettone = conto?.gettone): Promise<T> {
    if (!gettone) throw new Scaduto('AniList non è collegato')
    for (let tentativo = 0; ; tentativo++) {
      const manca = prossima - Date.now()
      prossima = Math.max(prossima, Date.now()) + intervallo
      if (manca > 0) await attendi(manca)
      const r = await manda('https://graphql.anilist.co', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${gettone}` },
        body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(60_000),
      }).catch(() => { throw new Error('AniList non è raggiungibile') })
      const limite = Number(r.headers.get('x-ratelimit-limit'))
      if (limite > 0) intervallo = Math.ceil(MINUTO / (limite * 0.8))
      if (r.status === 429 && tentativo < 3) {
        await attendi((Number(r.headers.get('retry-after')) || 60) * 1000)
        continue
      }
      const corpo = await r.json().catch(() => null) as { data?: T | null; errors?: { message: string; status?: number; validation?: Record<string, string[]> }[] } | null
      const e = corpo?.errors?.[0]
      if (r.status === 401 || e?.status === 401 || /invalid token|unauthorized/i.test(e?.message ?? '')) throw new Scaduto('AniList non accetta più il codice: collegalo di nuovo')
      if (e?.validation || e?.status === 404) throw new ErroreDati(`AniList ha rifiutato la richiesta: ${Object.values(e.validation ?? {}).flat().join(' ') || e.message}`, 502)
      if (!r.ok || !corpo?.data || e) throw new Error(`AniList non ha risposto correttamente (${r.status}${e ? `: ${e.message}` : ''})`)
      return corpo.data
    }
  }

  async function leggiSue(): Promise<Map<number, Sua>> {
    const tutte = new Map<number, Sua>()
    for (let chunk = 1; ; chunk++) {
      const { MediaListCollection: c } = await chiedi<{ MediaListCollection: { hasNextChunk: boolean | null; lists: { entries: VoceAL[] }[] } }>(
        `query($u:Int,$c:Int){MediaListCollection(userId:$u,type:ANIME,chunk:$c,perChunk:500){hasNextChunk lists{entries{${CAMPI} media{title{romaji english}}}}}}`, { u: conto!.id, c: chunk })
      // La stessa voce può stare in più elenchi personali.
      for (const e of c.lists.flatMap((l) => l.entries)) tutte.set(e.mediaId, daAL(e))
      if (!c.hasNextChunk) return tutte
    }
  }

  async function invia(anilistId: number, gruppi: Gruppo[], nuova: boolean): Promise<{ mia: Voce; sua: Sua } | null> {
    const m = leggiMie(db).get(anilistId)
    if (!m) return null
    const v: Record<string, unknown> = { mediaId: anilistId }
    if (gruppi.includes('avanzamento')) Object.assign(v, { status: m.dati.stato, progress: m.dati.episodio, repeat: m.dati.volte })
    if (gruppi.includes('voto')) v.scoreRaw = (m.dati.voto ?? 0) * 10
    if (nuova) v.private = leggiImp().privato
    const r = await chiedi<{ SaveMediaListEntry: VoceAL }>(`mutation($mediaId:Int,$status:MediaListStatus,$progress:Int,$repeat:Int,$scoreRaw:Int,$private:Boolean){
      SaveMediaListEntry(mediaId:$mediaId,status:$status,progress:$progress,repeat:$repeat,scoreRaw:$scoreRaw,private:$private){${CAMPI}}}`, v)
    return { mia: m.dati, sua: daAL(r.SaveMediaListEntry) }
  }

  async function aggiungiNuove(nuove: Sua[]) {
    if (!nuove.length) return
    const id = await o.aggiungi(nuove.map((s) => s.anilistId))
    for (const s of nuove) {
      const animeId = id.get(s.anilistId)
      if (animeId === undefined) { rifiutate.set(s.anilistId, { titolo: s.titolo, motivo: 'La scheda non si trova', il: Date.now() }); continue }
      if (!leggiMie(db).has(s.anilistId)) {
        creaVisione(db, animeId, { stato: 'da_guardare' })
        applicaSua(db, s.anilistId, s.dati, gruppiAttivi())
      }
      const m = leggiMie(db).get(s.anilistId)!
      concorda(s.anilistId, m.dati, s, gruppiAttivi(), undefined)
      registra(m.titolo, s.anilistId, 'arrivato', null, m.dati)
    }
  }

  async function giro(molte: boolean) {
    const mioConto = conto
    const sue = await leggiSue()
    if (conto !== mioConto) return
    const basi = leggiBasi(), mie = leggiMie(db), gruppi = gruppiAttivi(), adesso = Date.now()
    const inviare: { id: number; gruppi: Gruppo[]; anche: Gruppo[]; nuova: boolean }[] = []
    const ricevere: { s: Sua; gruppi: Gruppo[]; anche: Gruppo[]; completa: boolean }[] = []
    const nuove: Sua[] = [], attesa: Sospeso[] = []
    for (const [id, r] of rifiutate) if (adesso - r.il > 6 * 60 * MINUTO) rifiutate.delete(id)
    for (const id of new Set([...mie.keys(), ...sue.keys(), ...basi.keys()])) {
      const m = mie.get(id), b = basi.get(id)
      let s = sue.get(id)
      if (rifiutate.has(id)) continue
      // Subito dopo una scrittura AniList può ancora dare la copia di prima.
      if (s && b && s.il < b.suoIl) s = { ...s, il: b.suoIl, dati: { ...s.dati, ...b.suo } }
      if (m && s) {
        const per = (c: Decisione) => scelte.filter((x) => x.cosa === c).map((x) => x.g)
        const scelte = gruppi.map((g) => ({ g, ...decidi(g, m.dati, s!.dati, b) }))
        const da = per('invia'), a = per('ricevi'), pari = per('pari')
        if (scelte.some((x) => x.conflitto)) registra(m.titolo, id, 'conflitto', s.dati, m.dati)
        if (a.length) ricevere.push({ s, gruppi: a, anche: pari, completa: !da.length || !!b?.mio })
        if (da.length) inviare.push({ id, gruppi: da, anche: b?.mio ? [] : [...a, ...pari], nuova: false })
        if (!a.length && pari.length && (!da.length || b?.mio)) concorda(id, m.dati, s, pari, b)
      } else if (m) {
        if (!b?.mio) inviare.push({ id, gruppi, anche: [], nuova: true })
        else if (adesso - b.il > 10 * MINUTO) attesa.push({ anilistId: id, titolo: m.titolo, manca: 'anilist', animeId: m.animeId })
      } else if (s) {
        if (!b || (!b.mio && gruppi.some((g) => !uguali(g, s.dati, b.suo)))) nuove.push(s)
        else if (b.mio) attesa.push({ anilistId: id, titolo: s.titolo, manca: 'app', animeId: null })
      } else togliBase(id)
    }
    sospesi = attesa

    const arrivi = ricevere.length + nuove.length
    fermi = arrivi > MOLTI && !molte ? arrivi : 0
    if (!fermi) {
      for (const { s, gruppi: g, anche, completa } of ricevere) {
        const prima = leggiMie(db).get(s.anilistId)
        if (!prima) continue
        applicaSua(db, s.anilistId, s.dati, g)
        const dopo = leggiMie(db).get(s.anilistId)!
        if (completa) concorda(s.anilistId, dopo.dati, s, [...g, ...anche], basi.get(s.anilistId))
        registra(dopo.titolo, s.anilistId, 'arrivato', prima.dati, dopo.dati)
      }
      await aggiungiNuove(nuove)
    }

    fatti = 0
    totale = inviare.length
    for (const x of inviare) {
      if (conto !== mioConto) return
      try {
        const r = await invia(x.id, x.gruppi, x.nuova)
        if (conto !== mioConto) return
        // Un voto trattenuto perché in attesa di conferma non va dato per concordato.
        const anche = x.anche.filter((g) => !fermi || (r && uguali(g, r.mia, r.sua.dati)))
        if (r) concorda(x.id, r.mia, r.sua, [...x.gruppi, ...anche], leggiBasi().get(x.id), Date.now())
      } catch (e) {
        if (!(e instanceof ErroreDati)) throw e
        rifiutate.set(x.id, { titolo: mie.get(x.id)!.titolo, motivo: e.message, il: Date.now() })
      }
      fatti++
    }
  }

  /** Un giro alla volta: chi arriva durante un giro aspetta quello. */
  function sincronizza(molte = false): Promise<void> {
    if (!conto || !leggiImp().avviata) return Promise.resolve()
    return inCorso ??= giro(molte).then(() => { ultimo = Date.now(); errore = null; scaduto = false }, (e: Error) => {
      if (e instanceof Scaduto) scaduto = true
      errore = e.message
      erroreIl = Date.now()
      console.error('Sincronizzazione con AniList non riuscita:', e.message)
    }).finally(() => { inCorso = null; totale = 0 })
  }

  /** C'è qualcosa nell'app che AniList non sa ancora? Non usa la rete. */
  function daInviare() {
    const basi = leggiBasi(), mie = leggiMie(db), gruppi = gruppiAttivi()
    const saltare = new Set([...rifiutate.keys(), ...sospesi.map((x) => x.anilistId)])
    for (const [id, m] of mie) {
      const b = basi.get(id)
      if (!saltare.has(id) && (!b?.mio || gruppi.some((g) => (g === 'avanzamento' || b.mio!.voto !== undefined) && !uguali(g, m.dati, b.mio!)))) return true
    }
    return [...basi].some(([id, b]) => b.mio && !mie.has(id) && !saltare.has(id))
  }

  const esigi = () => {
    if (!conto) throw new ErroreDati('Prima collega AniList', 409)
    if (inCorso) throw new ErroreDati('È in corso una sincronizzazione: riprova tra poco', 409)
  }
  const comeErrore = (e: Error) => {
    if (e instanceof Scaduto) scaduto = true
    throw e instanceof ErroreDati ? e : new ErroreDati(e.message, 502)
  }

  return {
    sincronizza,
    /** Da chiamare spesso: parte solo se serve. */
    async controlla(adesso = Date.now()) {
      if (!conto || scaduto || inCorso || !leggiImp().avviata || adesso - erroreIl < PAUSA) return
      if (ultimo === null || adesso - ultimo >= OGNI || daInviare()) await sincronizza()
    },

    async collega(testo: string) {
      const gettone = testo.trim()
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(gettone)) throw new ErroreDati('Questo non sembra il codice di AniList: copialo per intero dalla pagina')
      if (inCorso) throw new ErroreDati('È in corso una sincronizzazione: riprova tra poco', 409)
      const { Viewer: u } = await chiedi<{ Viewer: { id: number; name: string } }>('{Viewer{id name}}', {}, gettone)
        .catch((e: Error) => { throw new ErroreDati(e instanceof Scaduto ? 'AniList non riconosce questo codice: creane uno nuovo e copialo per intero' : e.message, 502) })
      let scade: number | null = null
      try { scade = Number(JSON.parse(Buffer.from(gettone.split('.')[1], 'base64url').toString()).exp) * 1000 || null } catch { /* la scadenza serve solo per mostrarla */ }
      conto = { gettone, id: u.id, nome: u.name, scade }
      writeFileSync(`${o.percorso}.nuovo`, JSON.stringify(conto), { mode: 0o600 })
      renameSync(`${o.percorso}.nuovo`, o.percorso)
      scaduto = false
      errore = null
      erroreIl = 0
      sospesi = []
      fermi = 0
      // Con un profilo diverso si ricomincia dall'anteprima.
      if (leggiImp().utente !== u.id) transazione(db, () => {
        db.exec('DELETE FROM sincro; DELETE FROM sincro_registro;')
        salvaImp({ utente: u.id, avviata: false })
      })
    },
    scollega() {
      conto = null
      rmSync(o.percorso, { force: true })
      scaduto = false
      errore = null
      sospesi = []
      fermi = 0
    },

    /** Che cosa farebbe il primo invio. Non scrive nulla. */
    async anteprima() {
      esigi()
      const sue = await leggiSue().catch(comeErrore)
      const mie = leggiMie(db)
      const nuove: Partial<Record<StatoAL, number>> = {}
      const diverse = []
      let uguale = 0
      for (const [id, m] of mie) {
        const s = sue.get(id)
        if (!s) nuove[m.dati.stato] = (nuove[m.dati.stato] ?? 0) + 1
        else if (uguali('avanzamento', m.dati, s.dati) && uguali('voto', m.dati, s.dati)) uguale++
        else diverse.push({ anilistId: id, animeId: m.animeId, titolo: m.titolo, app: m.dati, anilist: s.dati })
      }
      return {
        nuove, diverse, uguali: uguale,
        soloAnilist: [...sue.values()].filter((s) => !mie.has(s.anilistId)).map((s) => ({ anilistId: s.anilistId, titolo: s.titolo, dati: s.dati })),
        minuti: Math.ceil((Object.values(nuove).reduce((a, b) => a + b, 0) + diverse.length) * intervallo / MINUTO),
      }
    },
    /** Primo invio: `nuovi` sono le voci presenti solo su AniList da portare nell'app; le altre restano solo lì. */
    async avvia(s: { nuovi: number[]; voti: boolean; privato: boolean }) {
      esigi()
      if (leggiImp().avviata) throw new ErroreDati('La sincronizzazione è già attiva', 409)
      const sue = await leggiSue().catch(comeErrore)
      salvaImp({ voti: s.voti, privato: s.privato })
      const mie = leggiMie(db), voluti = new Set(s.nuovi)
      const sole = [...sue.values()].filter((x) => !mie.has(x.anilistId))
      transazione(db, () => {
        for (const x of sole) if (!voluti.has(x.anilistId)) salvaBase(x.anilistId, { voce: x.id, mio: null, suo: x.dati, suoIl: x.il, il: 0 })
      })
      await aggiungiNuove(sole.filter((x) => voluti.has(x.anilistId))).catch(comeErrore)
      salvaImp({ avviata: true })
      void sincronizza()
    },
    async imposta(s: { voti?: boolean; privato?: boolean }) {
      esigi()
      const prima = leggiImp()
      if (s.privato !== undefined && s.privato !== prima.privato) {
        const ids = [...leggiBasi().values()].flatMap((b) => (b.mio && b.voce ? [b.voce] : []))
        for (let i = 0; i < ids.length; i += 100) {
          await chiedi('mutation($ids:[Int],$p:Boolean){UpdateMediaListEntries(ids:$ids,private:$p){id}}', { ids: ids.slice(i, i + 100), p: s.privato }).catch(comeErrore)
        }
        salvaImp({ privato: s.privato })
      }
      if (s.voti !== undefined && s.voti !== prima.voti) transazione(db, () => {
        salvaImp({ voti: s.voti })
        if (!s.voti) db.exec("UPDATE sincro SET mio = json_remove(mio, '$.voto'), suo = json_remove(suo, '$.voto')")
      })
      if (prima.avviata) void sincronizza()
    },

    /** Eliminata da una parte sola: `elimina` completa l'eliminazione su AniList, `rimetti` la riporta dove manca. */
    async risolvi(anilistId: number, come: 'elimina' | 'rimetti') {
      esigi()
      const x = sospesi.find((y) => y.anilistId === anilistId)
      if (!x) throw new ErroreDati('Questa voce è già a posto', 409)
      const s = (await leggiSue().catch(comeErrore)).get(anilistId)
      if (x.manca === 'app' && s) {
        if (come === 'elimina') {
          await chiedi('mutation($id:Int){DeleteMediaListEntry(id:$id){deleted}}', { id: s.id }).catch(comeErrore)
          togliBase(anilistId)
        } else {
          togliBase(anilistId)
          await aggiungiNuove([s]).catch(comeErrore)
        }
      } else if (x.manca === 'anilist' && !s) {
        if (come === 'elimina') throw new ErroreDati('Per toglierla dall\'app usa Elimina nella sua scheda')
        const r = await invia(anilistId, gruppiAttivi(), true).catch(comeErrore)
        togliBase(anilistId)
        if (r) concorda(anilistId, r.mia, r.sua, gruppiAttivi(), undefined, Date.now())
      }
      sospesi = sospesi.filter((y) => y !== x)
    },

    /** Riga breve per la pagina principale: solo se serve l'attenzione dell'utente. */
    avviso(): string | null {
      if (!conto) return null
      if (scaduto || (conto.scade && conto.scade < Date.now())) return 'Il collegamento con AniList è scaduto'
      if (fermi) return `${fermi} cambiamenti da AniList aspettano una conferma`
      if (sospesi.length) return sospesi.length === 1 ? 'Un anime è stato eliminato solo da una parte tra app e AniList' : `${sospesi.length} anime sono stati eliminati solo da una parte tra app e AniList`
      return null
    },
    stato() {
      const { avviata, voti, privato } = leggiImp()
      return {
        indirizzo: INDIRIZZO, utente: conto && { nome: conto.nome, scade: conto.scade }, avviata, voti, privato, scaduto, errore, ultimo, fermi, sospesi,
        inCorso: inCorso !== null, fatti, totale,
        rifiutate: [...rifiutate.values()].map(({ titolo, motivo }) => ({ titolo, motivo })),
        registro: (db.prepare(`SELECT r.id, r.il, r.titolo, r.tipo, r.prima, r.dopo, a.id AS animeId FROM sincro_registro r
          LEFT JOIN anime a ON a.anilist_id = r.anilist_id ORDER BY r.id DESC LIMIT 30`).all() as { prima: string | null; dopo: string }[])
          .map((r) => ({ ...r, prima: r.prima && JSON.parse(r.prima), dopo: JSON.parse(r.dopo) })),
      }
    },
  }
}
export type Sincro = ReturnType<typeof creaSincro>

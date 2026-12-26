import { basename, dirname, extname, join, sep } from 'node:path'
import { ricalcola } from './altri.ts'
import { transazione, type DB } from './db.ts'
import { chiaveGruppo, fileAbbinati, inEsclusiva, type FileAnime } from './archivio.ts'
import type { Disco, Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { COMPAGNO, dividiTitolo, leggiPercorso, pezziNome, VIDEO } from './nomi.ts'
import { coppie, pulito } from './rinomina.ts'
import { creaRiordino, FILM_E_OAV, nomeStagione, postoNuovo, postoPer, radiceDi, type Riordino } from './riordino.ts'
import { catene, serieDi } from './serie.ts'
import { leggiStagioni, stagioneDi } from './stagioniVideo.ts'
import { TITOLO } from './titoli.ts'
import type { Copia } from './trasferimento.ts'

/*
 * Sposta dal PC al NAS gli episodi già visti e, se lo si chiede, anche quelli ancora da vedere.
 * La cartella la conferma l'utente una volta per serie; l'originale va nel Cestino solo dopo una copia verificata.
 */

const MINUTO = 60_000
/** Tempo per ripensarci dopo che un episodio è stato segnato visto da solo. */
const PAUSA = 5 * MINUTO
const RECENTE = 12 * 60 * MINUTO

type Fase = 'attesa' | 'cestino' | 'fatto' | 'riporta' | 'elimina' | 'annullato'
interface Spostato extends Copia { da: string; a: string }
interface Riga { id: number; anime_id: number; visione_id: number | null; episodio: number; fase: Fase; dal: number; file: string; errore: string | null; fermo: number; comunque: number; fatto_il: number | null }
interface AnimeInfo { titolo: string; originale: string; romaji: string | null; inglese: string | null; episodi: number | null; formato: string | null }
export interface Destinazione { cartella: string; serie: string; etichette: boolean; auto: boolean }

const leggiAnime = (db: DB, id: number) => {
  const a = db.prepare(`SELECT ${TITOLO} AS titolo, a.titolo AS originale, titolo_romaji AS romaji, titolo_inglese AS inglese, episodi, formato FROM anime a WHERE id = ?`).get(id) as unknown as AnimeInfo | undefined
  if (!a) throw new ErroreDati('Anime non trovato', 404)
  return a
}

/** Fin dove l'hanno visto tutti: se ci sono visioni in corso conta la più indietro. */
function vistoFino(db: DB, animeId: number): number {
  const v = db.prepare('SELECT stato, episodio FROM visione WHERE anime_id = ?').all(animeId) as { stato: string; episodio: number }[]
  const corso = v.filter((x) => x.stato === 'in_corso').map((x) => x.episodio)
  return corso.length ? Math.min(...corso) : Math.max(0, ...v.map((x) => x.episodio))
}

// ---------- Cartella ----------

/** Tutte le cartelle del NAS che contengono video, comprese quelle intermedie. */
function cartelle(db: DB): string[] {
  const tutte = new Set<string>()
  for (const { percorso } of db.prepare("SELECT percorso FROM file WHERE luogo = 'archivio' AND substr(percorso, 1, 1) <> '@'").all() as { percorso: string }[]) {
    for (let c = dirname(percorso); c !== '.' && !tutte.has(c); c = dirname(c)) tutte.add(c)
  }
  return [...tutte].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }))
}

const cartellaDi = (db: DB, animeId: number) => {
  const f = fileAbbinati(db, animeId).filter((x) => x.luogo === 'archivio' && !x.percorso.startsWith('@'))
  return (f.filter((x) => !x.singolo).at(-1) ?? f.at(-1))?.percorso
}

const DI_STAGIONE = /^(?:(?:serie|stagione|season)\s*)?(\d{1,2})$/i
/** Cartella della stagione dentro quella della serie; vuota se ce n'è una sola o se è un anime. */
function cartellaStagione(db: DB, animeId: number, cartella: string, stagione: number | undefined): string {
  const s = leggiStagioni(db, animeId).get(animeId)
  if (!s || s.length < 2 || stagione === undefined) return ''
  const note = cartelle(db).filter((c) => dirname(c) === cartella && DI_STAGIONE.test(basename(c))).map((c) => basename(c))
  return note.find((c) => Number(DI_STAGIONE.exec(c)![1]) === stagione)
    ?? (note[0] ?? 'Stagione 01').replace(/\d+$/, (n) => String(stagione).padStart(n.length, '0'))
}

interface Proposta { cartella: string; /** Come si chiamano i file lì dentro. */ nomi?: { serie: string; stagione: number | null; scarto: number }; /** File già sul NAS da mettere in ordine insieme. */ riordino?: { cartella: string; file: number } }

/** Secondo la regola: "Stagione 02", oppure "Film e OAV". Null se la cartella della serie non c'è ancora, o se va decisa a mano. */
function secondoRegola(db: DB, disco: Disco, animeId: number): Proposta | null {
  const suo = cartellaDi(db, animeId)
  const p = suo ?? serieDi(db, animeId).map((x) => (x.animeId === null || x.animeId === animeId ? undefined : cartellaDi(db, x.animeId))).find(Boolean)
  const radice = p && radiceDi(p)
  const posto = radice ? postoPer(db, disco, animeId, radice) : null
  if (!radice || !posto) return null
  // Chi ha già i suoi file da qualche parte ci resta, a meno che non si riordini tutto.
  const daRiordinare = posto.stato === 'cartelle' && posto.stagione !== null
  if (suo && !daRiordinare) return null
  return { cartella: posto.cartella, ...(posto.serie && { nomi: { serie: posto.serie, stagione: posto.stagione, scarto: posto.scarto } }), ...(daRiordinare && { riordino: { cartella: radice, file: posto.file } }) }
}

function proponiCartella(db: DB, disco: Disco, animeId: number, a: AnimeInfo, note: string[]): Proposta {
  const regola = secondoRegola(db, disco, animeId)
  if (regola) return regola
  const cartella = cartellaVicina(db, animeId, a)
  if (cartella) return { cartella }
  // Serie nuova: la cartella delle lettere giuste. I titoli che iniziano con un numero stanno nella prima.
  const lettere = note.filter((c) => /^[A-Z]-[A-Z]$/.test(c)).sort()
  const s = nuovaConStagioni(db, animeId, a)
  const nome = pulito(s?.serie ?? a.titolo).replace(/^[.@$]+/, '').replace(/[. ]+$/, '')
  const l = nome.normalize('NFD').replace(/[^a-z]/gi, ' ')[0]?.toUpperCase() ?? ' '
  const radice = join(lettere.find((c) => l >= c[0] && l <= c[2]) ?? lettere[0] ?? '', nome)
  return s ? { cartella: join(radice, nomeStagione(s.stagione)), nomi: { ...s, serie: nome } } : { cartella: radice }
}

/** Serie ancora senza cartella, ma con più stagioni nella lista: si parte subito con quella giusta. */
function nuovaConStagioni(db: DB, animeId: number, a: AnimeInfo): { serie: string; stagione: number; scarto: number } | null {
  if (!['TV', 'TV_SHORT', 'ONA'].includes(a.formato ?? '') || a.episodi === 1) return null
  const { anilist_id } = db.prepare('SELECT anilist_id FROM anime WHERE id = ?').get(animeId) as { anilist_id: number }
  if (anilist_id < 0) return null
  return postoNuovo(db, catene(db)(anilist_id), animeId)
}

function cartellaVicina(db: DB, animeId: number, a: AnimeInfo): string | null {
  const sua = cartellaDi(db, animeId)
  // Le serie che non sono anime hanno una cartella sola, con dentro le stagioni.
  if (sua) return leggiStagioni(db, animeId).has(animeId) && DI_STAGIONE.test(basename(dirname(sua))) ? dirname(dirname(sua)) : dirname(sua)
  const film = a.formato === 'MOVIE'
  // Una stagione già sul NAS: la nuova va accanto, con lo stesso schema.
  const serie = serieDi(db, animeId)
  const io = serie.findIndex((x) => x.animeId === animeId)
  const vicine = [...serie.slice(0, Math.max(0, io)).reverse(), ...serie.slice(io + 1)].filter((x) => x.formato !== 'MOVIE')
  for (const x of vicine) {
    const p = x.animeId === null ? undefined : cartellaDi(db, x.animeId)
    if (!p || p.split(sep).length < 3) continue
    const c = dirname(p)
    const radice = c.split(sep).slice(0, 2).join(sep)
    if (film) return join(radice, FILM_E_OAV)
    const stagione = Math.max(...[a.titolo, a.originale, a.romaji, a.inglese].filter(Boolean).map((t) => dividiTitolo(t!).stagione))
    const m = /^((?:Serie|Stagione|Season) )?(0*)(\d+)( - .+)?$/i.exec(c === radice ? '' : basename(c))
    const n = stagione > 1 ? stagione : m && serie.indexOf(x) < io ? Number(m[3]) + 1 : null
    if (n === null) return join(radice, pulito(a.titolo))
    const largo = m ? (m[2] + m[3]).length : 2
    return join(m ? dirname(c) : radice, `${m ? m[1] ?? '' : 'Stagione '}${String(n).padStart(largo, '0')}${m?.[4] && !m[1] ? ` - ${pulito(a.titolo)}` : ''}`)
  }
  return null
}

/** Percorso scritto a mano: si controlla, e se la cartella esiste si usa il suo nome esatto. */
function validaCartella(testo: string, note: string[]): string {
  const pezzi = testo.split(/[\\/]/).map((p) => p.trim()).filter(Boolean)
  if (!pezzi.length) throw new ErroreDati('Scegli la cartella sul NAS')
  for (const p of pezzi) {
    if (/[<>:"|?*\x00-\x1f]/.test(p) || /^[@$.]/.test(p) || /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)) throw new ErroreDati(`"${p}" non è un nome di cartella valido`)
  }
  const nota = new Map(note.map((c) => [c.toLowerCase(), c]))
  let c = ''
  for (const p of pezzi) { const q = c ? join(c, p) : p; c = nota.get(q.toLowerCase()) ?? q }
  if (c.length > 180) throw new ErroreDati('Il percorso della cartella è troppo lungo')
  return c
}

// ---------- Nome ----------

/** Come sono numerati e chiamati i file della serie già presenti nella cartella. */
function stile(db: DB, animeId: number, cartella: string) {
  const f = (db.prepare(`SELECT f.percorso, f.episodio AS numero, c.episodio FROM collegamento c JOIN file f ON f.id = c.file_id
    WHERE c.anime_id = ? AND f.luogo = 'archivio' AND c.singolo = 0 AND f.episodio IS NOT NULL ORDER BY c.episodio DESC`).all(animeId) as { percorso: string; numero: number; episodio: number }[])
    .filter((x) => dirname(x.percorso) === cartella)
  for (const x of f) {
    const p = pezziNome(basename(x.percorso))
    if (p && /\S - $/.test(p.prima) && !p.prima.includes('_') && p.serie) return { serie: p.serie, stagione: p.stagione, cifre: p.cifre.length, scarto: x.numero - x.episodio }
  }
  return null
}

/** Primo file di una stagione in una cartella ancora vuota: "Serie - 2x01". */
function nomiPer(db: DB, disco: Disco, animeId: number, cartella: string) {
  if (!/^Stagione \d\d$/.test(basename(cartella))) return null
  const p = proponiCartella(db, disco, animeId, leggiAnime(db, animeId), cartelle(db))
  if (!p.nomi || p.nomi.stagione === null || basename(cartella) !== nomeStagione(p.nomi.stagione)) return null
  return { ...p.nomi, cifre: 2 }
}

function pianifica(db: DB, disco: Disco, animeId: number, a: AnimeInfo, f: FileAnime, d: Pick<Destinazione, 'cartella' | 'serie' | 'etichette'>, nuovi = () => nomiPer(db, disco, animeId, d.cartella)): { nome: string; sotto: string; blocco: string | null } {
  const file = basename(f.percorso)
  const p = pezziNome(file)
  const stagioni = leggiStagioni(db, animeId).get(animeId) ?? []
  const sua = stagioneDi(stagioni, f.da)
  const sotto = cartellaStagione(db, animeId, d.cartella, sua?.numero)
  const trovato = stile(db, animeId, join(d.cartella, sotto))
  const s = sua ? { serie: trovato?.serie, stagione: sua.numero, cifre: trovato?.cifre ?? 2, scarto: 1 - sua.primo } : trovato ?? nuovi()
  const serie = (pulito(d.serie) || s?.serie || pulito(a.titolo)).replace(/[\s-]+$/, '')
  const coda = d.etichette && p ? p.etichette.map((e) => ` [${e}]`).join('') : ''
  let inizio = serie, titolo = ''
  if (a.formato !== 'MOVIE' && a.episodi !== 1) {
    inizio += ` - ${s?.stagione != null ? `${s.stagione}x` : ''}${Array.from({ length: f.fino - f.da + 1 }, (_, i) => String(f.da + i + (s?.scarto ?? 0)).padStart(Math.max(2, s?.cifre ?? 0, sua ? 0 : String(a.episodi ?? '').length), '0')).join('-')}`
    const t = db.prepare(`SELECT COALESCE((SELECT titolo FROM titolo_episodio WHERE anime_id = ?1 AND numero = ?2), (SELECT titolo FROM episodio WHERE anime_id = ?1 AND numero = ?2 AND titolo_en = 0)) AS t`).get(animeId, f.episodio) as { t: string | null }
    // Un titolo ancora in inglese non si scrive nel nome: arriverà con Rinomina, quando c'è la traduzione.
    // Con più episodi nel file il titolo di uno solo non basta: resta quello che c'è già.
    const testo = f.fino > f.da ? p?.titolo : t.t ?? p?.titolo
    if (testo) titolo = ` - ${pulito(testo)}`
  }
  const spazio = Math.min(180, 253 - disco.percorsi.archivio.length - join(d.cartella, sotto).length) - inizio.length - coda.length
  if (titolo.length > spazio) titolo = titolo.slice(0, Math.max(0, spazio)).replace(/[\s,.;-]*\s\S*$/, '')
  const nome = (inizio + titolo + coda).replace(/^[.@$]+/, '').trim()
  const nuovo = join(d.cartella, sotto, nome + extname(file))
  const altro = db.prepare(`SELECT f.percorso FROM collegamento c JOIN file f ON f.id = c.file_id WHERE c.anime_id = ? AND c.episodio <= ? AND c.fino >= ? AND f.luogo = 'archivio' AND f.percorso <> ?`).get(animeId, f.fino, f.da, nuovo) as { percorso: string } | undefined
  const blocco = altro ? `Sul NAS c'è già questo episodio: "${basename(altro.percorso)}"`
    : p?.doppio && f.fino === f.da ? 'Il file contiene più episodi: spostalo a mano'
      : p?.intermedio ? 'È un episodio intermedio, per esempio 9.5: spostalo a mano'
        : spazio < 0 || disco.percorsi.archivio.length + 1 + nuovo.length > 259 ? 'Il percorso è troppo lungo: accorcia la cartella o il nome della serie' : null
  return { nome, sotto, blocco }
}

/** Il file ha cambiato posto: l'id resta lo stesso, e resta collegato allo stesso episodio. */
function riscrivi(db: DB, animeId: number, episodio: number, da: { luogo: Luogo; percorso: string }, a: { luogo: Luogo; percorso: string }) {
  const l = leggiPercorso(a.percorso)
  if (!l) return
  const gruppo = chiaveGruppo(a.luogo, l)
  db.prepare('DELETE FROM file WHERE luogo = ? AND percorso = ?').run(a.luogo, a.percorso)
  db.prepare('DELETE FROM file_singolo WHERE (luogo = ? AND percorso = ?) OR (luogo = ? AND percorso = ?)').run(da.luogo, da.percorso, a.luogo, a.percorso)
  const valori = [a.luogo, a.percorso, gruppo, l.nome, l.cartella, l.stagione, l.extra ? 1 : 0, l.episodio, l.riepilogo ? 1 : 0, l.fino]
  const { changes } = db.prepare('UPDATE file SET luogo=?, percorso=?, gruppo=?, nome=?, cartella=?, stagione=?, extra=?, episodio=?, riepilogo=?, fino=? WHERE luogo=? AND percorso=?').run(...valori, da.luogo, da.percorso)
  if (!changes) db.prepare('INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, riepilogo, fino, visto_il) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(...valori, Date.now())
  const giusto = () => db.prepare(`SELECT 1 FROM collegamento c JOIN file f ON f.id = c.file_id WHERE f.luogo = ? AND f.percorso = ? AND c.anime_id = ? AND c.episodio = ?`).get(a.luogo, a.percorso, animeId, episodio)
  if (giusto()) return
  const libero = !db.prepare('SELECT 1 FROM abbinamento WHERE gruppo = ?').get(gruppo) && !db.prepare('SELECT 1 FROM file WHERE gruppo = ? AND percorso <> ?').get(gruppo, a.percorso)
  if (libero && leggiStagioni(db, animeId).has(animeId)) {
    db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,0,1,?,0)').run(gruppo, animeId)
    ricalcola(db, animeId)
  } else if (libero) {
    const scarto = l.episodio === null ? 0 : l.episodio - episodio
    if (scarto >= 0) {
      const { episodi } = db.prepare('SELECT episodi FROM anime WHERE id = ?').get(animeId) as { episodi: number | null }
      db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,?,?,?,?)').run(gruppo, scarto && scarto + 1, scarto + (episodi ?? 99999), animeId, scarto)
    }
  }
  // Nella cartella quel nome vale per altro: il file si collega da solo.
  if (!giusto()) db.prepare('INSERT OR REPLACE INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,?)').run(a.luogo, a.percorso, animeId, episodio)
}

// ---------- Coda ----------

const ATTIVE = "fase IN ('attesa','cestino','riporta','elimina')"

export function creaArchiviazione(db: DB, disco: Disco, { pausa = PAUSA, riordino = creaRiordino(db, disco) }: { pausa?: number; riordino?: Riordino } = {}) {
  let inCorso: number | null = null
  let giro: Promise<void> | null = null
  let ancora = false

  const riga = (id: number) => db.prepare('SELECT * FROM spostamento WHERE id = ?').get(id) as unknown as Riga | undefined
  const aggiorna = (id: number, m: Partial<Omit<Riga, 'id'>>) => {
    const k = Object.keys(m)
    db.prepare(`UPDATE spostamento SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(m) as (string | number | null)[], id)
  }
  const destinazione = (animeId: number) => {
    const d = db.prepare('SELECT cartella, serie, etichette, auto FROM destinazione WHERE anime_id = ?').get(animeId) as { cartella: string; serie: string; etichette: number; auto: number } | undefined
    return d && { ...d, etichette: d.etichette === 1, auto: d.auto === 1 }
  }
  const locali = (animeId: number) => fileAbbinati(db, animeId).filter((f) => f.luogo === 'locale' && f.episodio === f.da)

  function metti(animeId: number, episodio: number, visione: number | null, dal: number, comunque = false) {
    const gia = db.prepare(`SELECT id FROM spostamento WHERE anime_id = ? AND episodio = ? AND ${ATTIVE}`).get(animeId, episodio) as { id: number } | undefined
    if (gia) aggiorna(gia.id, { dal, fermo: 0, errore: null, ...(comunque && { comunque: 1 }) })
    else db.prepare('INSERT INTO spostamento (anime_id, visione_id, episodio, dal, comunque) VALUES (?,?,?,?,?)').run(animeId, visione, episodio, dal, Number(comunque))
  }

  async function sposta(r: Riga) {
    const fino = vistoFino(db, r.anime_id)
    const d = destinazione(r.anime_id)
    if (!d) return void db.prepare('DELETE FROM spostamento WHERE id = ?').run(r.id)
    if (!r.comunque && r.episodio > fino) {
      const sua = db.prepare('SELECT episodio FROM visione WHERE id = ?').get(r.visione_id) as { episodio: number } | undefined
      // Avanzamento annullato: non c'è più niente da spostare.
      if (!sua || sua.episodio < r.episodio) return void db.prepare('DELETE FROM spostamento WHERE id = ?').run(r.id)
      return aggiorna(r.id, { dal: Date.now() + 10 * MINUTO, errore: 'Aspetto che sia visto in tutte le visioni in corso' })
    }
    const f = locali(r.anime_id).find((x) => x.episodio === r.episodio)
    if (!f) throw new ErroreDati('Il file non c\'è più sul PC, oppure non è più collegato', 404)
    const { nome, sotto, blocco } = pianifica(db, disco, r.anime_id, leggiAnime(db, r.anime_id), f, d)
    if (blocco) throw new ErroreDati(blocco, 409)
    const cartella = dirname(f.percorso)
    const vicini = await disco.cartella('locale', cartella)
    const file: Spostato[] = []
    // Un'impronta che non corrisponde fa cancellare la copia provvisoria; i file definitivi non si toccano.
    const scarta = () => Promise.all(file.map((x) => disco.concludi('archivio', x.a, '').catch(() => {})))
    try {
      for (const [vecchio, nuovo] of coppie(basename(f.percorso), nome, vicini)) {
        if (!VIDEO.test(vecchio) && !COMPAGNO.test(vecchio)) continue
        const da = join(cartella, vecchio), a = join(d.cartella, sotto, nuovo)
        file.push({ da, a, ...await disco.copia('locale', da, 'archivio', a) })
      }
      // Durante una copia lunga si può aver premuto Annulla: al prossimo giro la riga sparisce.
      if (!r.comunque && r.episodio > vistoFino(db, r.anime_id)) return void await scarta()
      aggiorna(r.id, { file: JSON.stringify(file) })
      for (const x of file) await disco.concludi('archivio', x.a, x.impronta)
    } catch (e) {
      await scarta()
      throw e
    }
    await inEsclusiva(async () => transazione(db, () => {
      riscrivi(db, r.anime_id, r.episodio, { luogo: 'locale', percorso: file[0].da }, { luogo: 'archivio', percorso: file[0].a })
      aggiorna(r.id, { fase: 'cestino', errore: null })
    }))
    await butta({ ...r, file: JSON.stringify(file) })
  }

  async function butta(r: Riga) {
    const file = JSON.parse(r.file) as Spostato[]
    for (const x of file) await disco.cestina(x.da, x)
    await inEsclusiva(async () => {
      // Una lettura della cartella fatta nel frattempo può averlo ritrovato.
      db.prepare("DELETE FROM file WHERE luogo = 'locale' AND percorso = ?").run(file[0].da)
      aggiorna(r.id, { fase: 'fatto', errore: null, fatto_il: Date.now() })
    })
  }

  async function riporta(r: Riga) {
    const file = JSON.parse(r.file) as Spostato[]
    for (const x of file) await disco.copia('archivio', x.a, 'locale', x.da)
    for (const x of file) await disco.concludi('locale', x.da, x.impronta)
    await inEsclusiva(async () => transazione(db, () => {
      riscrivi(db, r.anime_id, r.episodio, { luogo: 'archivio', percorso: file[0].a }, { luogo: 'locale', percorso: file[0].da })
      aggiorna(r.id, { fase: 'elimina', errore: null })
    }))
    await togliCopia(r)
  }

  async function togliCopia(r: Riga) {
    const file = JSON.parse(r.file) as Spostato[]
    for (const x of file) await disco.elimina(x.a, x.impronta)
    await inEsclusiva(async () => {
      db.prepare("DELETE FROM file WHERE luogo = 'archivio' AND percorso = ?").run(file[0].a)
      aggiorna(r.id, { fase: 'annullato', errore: null })
    })
  }

  const PASSI: Partial<Record<Fase, (r: Riga) => Promise<void>>> = { attesa: sposta, cestino: butta, riporta, elimina: togliCopia }

  /** Che cosa fare dopo un errore: riprovare più tardi, oppure fermarsi e chiedere. */
  function dopoErrore(r: Riga, e: Error & { codice?: number; code?: string }) {
    const tra = (minuti: number, errore: string) => aggiorna(r.id, { dal: Date.now() + minuti * MINUTO, errore })
    if (e.codice === 503) return tra(0.5, 'Aspetto che PC e NAS siano accesi e collegati')
    if (e.codice === 423) return tra(1, 'Il video è ancora aperto: lo sposto quando lo chiudi')
    if (e.codice === 404 || e.codice === 409) return aggiorna(r.id, { fermo: 1, errore: e.message })
    if (e.message === 'Comando sconosciuto') return tra(2, 'L\'aiutante sul PC va aggiornato: riavvialo con "npm run aiutante"')
    if (e.code === 'ENOSPC') return aggiorna(r.id, { fermo: 1, errore: 'Spazio esaurito: libera spazio e riprova' })
    if (['EPERM', 'EACCES'].includes(e.code ?? '')) return tra(10, 'Permesso negato: il file è in uso, oppure la cartella è in sola lettura')
    console.error('Spostamento non riuscito:', e.message)
    tra(e.code === 'INCERTO' ? 1 : 10, `Non riuscito, riprovo: ${e.message}`)
  }

  async function fai() {
    do {
      ancora = false
      for (;;) {
        const r = db.prepare(`SELECT * FROM spostamento WHERE ${ATTIVE} AND fermo = 0 AND dal <= ? ORDER BY fase = 'attesa', id LIMIT 1`).get(Date.now()) as unknown as Riga | undefined
        if (!r) break
        inCorso = r.id
        // Se un passaggio finisce senza cambiare nulla, non deve ripartire subito.
        aggiorna(r.id, { dal: Date.now() + MINUTO })
        try { await PASSI[r.fase]!(r) } catch (e) { if (riga(r.id)) dopoErrore(riga(r.id)!, e as Error) } finally { inCorso = null }
      }
    } while (ancora)
  }
  /** Una copia alla volta. */
  function lavora(): Promise<void> {
    if (giro) { ancora = true; return giro }
    giro = fai().finally(() => { giro = null })
    return giro
  }

  const annullabile = (r: Riga) => {
    const f = JSON.parse(r.file) as Spostato[]
    return ['cestino', 'fatto'].includes(r.fase) && f.length > 0 && Boolean(db.prepare("SELECT 1 FROM file WHERE luogo = 'archivio' AND percorso = ?").get(f[0].a))
  }
  const mostra = (r: Riga) => {
    const f = JSON.parse(r.file) as Spostato[]
    return {
      id: r.id, episodio: r.episodio, fase: r.fase, fermo: r.fermo === 1, inCorso: inCorso === r.id, dal: r.dal, errore: r.errore,
      nome: f.length ? basename(f[0].a) : null, dove: f.length ? dirname(f[0].a) : null, annullabile: annullabile(r),
    }
  }

  return {
    lavora,
    /** Un episodio è stato visto fino in fondo in VLC. */
    dopoVisto(visione: number, episodio: number) {
      const v = db.prepare('SELECT anime_id FROM visione WHERE id = ?').get(visione) as { anime_id: number } | undefined
      if (!v || !destinazione(v.anime_id)?.auto) return
      const f = fileAbbinati(db, v.anime_id).filter((x) => x.episodio === episodio)
      const suo = f.find((x) => x.luogo === 'locale')
      if (suo && !f.some((x) => x.luogo === 'archivio')) metti(v.anime_id, suo.da, visione, Date.now() + pausa)
    },
    /** Per la scheda. */
    di(animeId: number) {
      const righe = db.prepare(`SELECT * FROM spostamento WHERE anime_id = ? AND (${ATTIVE} OR fase = 'fatto' AND fatto_il > ?) ORDER BY episodio`).all(animeId, Date.now() - RECENTE) as unknown as Riga[]
      return { auto: destinazione(animeId)?.auto ?? false, righe: righe.map(mostra) }
    },
    /** Per la finestra dei file: tutte le serie insieme, nell'ordine della coda. */
    tutti() {
      const righe = db.prepare(`SELECT s.*, ${TITOLO} AS titolo FROM spostamento s JOIN anime a ON a.id = s.anime_id
        WHERE ${ATTIVE} OR fase = 'fatto' AND fatto_il > ? ORDER BY s.id`).all(Date.now() - RECENTE) as unknown as (Riga & { titolo: string })[]
      return righe.map((r) => ({ ...mostra(r), animeId: r.anime_id, titolo: r.titolo }))
    },
    anteprima(animeId: number, q: { cartella?: string; serie?: string; etichette?: boolean }) {
      const a = leggiAnime(db, animeId)
      const note = cartelle(db)
      const d = destinazione(animeId)
      const proposta = proponiCartella(db, disco, animeId, a, note)
      const cartella = q.cartella?.trim() ? validaCartella(q.cartella, note) : d?.cartella ?? proposta.cartella
      const scelta = { cartella, serie: q.serie ?? d?.serie ?? '', etichette: q.etichette ?? d?.etichette ?? false }
      const fino = vistoFino(db, animeId)
      const nomi = nomiPer(db, disco, animeId, cartella)
      return {
        ...scelta, confermata: Boolean(d), auto: d?.auto ?? false, esiste: note.includes(cartella), cartelle: note, radice: disco.percorsi.archivio,
        riordino: proposta.riordino ?? null,
        file: locali(animeId).map((f) => {
          const { nome, sotto, blocco } = pianifica(db, disco, animeId, a, f, scelta, () => nomi)
          return { id: f.id, episodio: f.episodio, attuale: basename(f.percorso), nuovo: join(sotto, nome + extname(f.percorso)), blocco, visto: f.fino <= fino }
        }),
      }
    },
    async imposta(animeId: number, d: Destinazione & { sposta: boolean; nonVisti?: boolean; riordina?: boolean }) {
      const a = leggiAnime(db, animeId)
      const da = d.riordina ? proponiCartella(db, disco, animeId, a, cartelle(db)).riordino : undefined
      const errori = da ? (await riordino.riordina(da.cartella, { serie: d.serie })).errori : []
      const cartella = validaCartella(d.cartella, cartelle(db))
      const serie = pulito(d.serie)
      db.prepare(`INSERT INTO destinazione (anime_id, cartella, serie, etichette, auto) VALUES (?,?,?,?,?)
        ON CONFLICT(anime_id) DO UPDATE SET cartella=excluded.cartella, serie=excluded.serie, etichette=excluded.etichette, auto=excluded.auto`).run(animeId, cartella, serie, Number(d.etichette), Number(d.auto))
      if (!d.auto) db.prepare("DELETE FROM spostamento WHERE anime_id = ? AND fase = 'attesa' AND visione_id IS NOT NULL AND id <> ?").run(animeId, inCorso ?? -1)
      let messi = 0
      if (d.sposta) {
        const fino = vistoFino(db, animeId)
        const nomi = nomiPer(db, disco, animeId, cartella)
        for (const f of locali(animeId)) {
          const visto = f.fino <= fino
          if (!visto && !d.nonVisti || pianifica(db, disco, animeId, a, f, { ...d, cartella, serie }, () => nomi).blocco) continue
          metti(animeId, f.episodio, null, Date.now(), !visto)
          messi++
        }
        void lavora()
      }
      return { messi, errori }
    },
    annulla(id: number) {
      const r = riga(id)
      if (!r || !annullabile(r)) throw new ErroreDati('Questo spostamento non si può più annullare', 409)
      if (inCorso === id) throw new ErroreDati('Lo spostamento sta finendo: riprova tra poco', 409)
      aggiorna(id, { fase: 'riporta', dal: Date.now(), fermo: 0, errore: null, fatto_il: null })
      void lavora()
    },
    riprova(id: number) {
      aggiorna(id, { fermo: 0, errore: null, dal: Date.now() })
      void lavora()
    },
    /** Lascia tutto com'è adesso. */
    lascia(id: number) {
      const r = riga(id)
      if (!r) return
      if (inCorso === id) throw new ErroreDati('La copia è già in corso: quando finisce potrai annullarla', 409)
      if (r.fase === 'attesa') db.prepare('DELETE FROM spostamento WHERE id = ?').run(id)
      else aggiorna(id, { fase: r.fase === 'elimina' ? 'annullato' : 'fatto', fermo: 0, errore: null, fatto_il: Date.now() })
    },
    /** Ultimo spostamento partito da solo, per mostrarlo con "Annulla". */
    ultimo() {
      const r = db.prepare("SELECT * FROM spostamento WHERE fase = 'fatto' AND visione_id IS NOT NULL AND fatto_il > ? ORDER BY fatto_il DESC LIMIT 1").get(Date.now() - RECENTE) as unknown as Riga | undefined
      return r && annullabile(r) ? { id: r.id, il: r.fatto_il!, animeId: r.anime_id, episodio: r.episodio, titolo: leggiAnime(db, r.anime_id).titolo } : null
    },
  }
}
export type Archiviazione = ReturnType<typeof creaArchiviazione>

import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, sep } from 'node:path'
import { ricalcola } from './altri.ts'
import { chiaveGruppo, inEsclusiva } from './archivio.ts'
import { transazione, type DB } from './db.ts'
import type { Disco } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { canonico, dividiTitolo, leggiPercorso, pezziNome, VIDEO } from './nomi.ts'
import { coppie, insolito, leggiVicini, motivo, pulito } from './rinomina.ts'
import { catene, type Nodo } from './serie.ts'
import { leggiStagioni, stagioneDi, type Stagione } from './stagioniVideo.ts'
import { TITOLO } from './titoli.ts'

/*
 * Mette in ordine le cartelle dell'archivio, una serie alla volta:
 *   Serie/Stagione 02/Serie - 2x01 - Titolo    con più stagioni
 *   Serie/Serie - 01 - Titolo                  con una sola
 *   Serie/Film e OAV/...                       film, OAV e speciali
 * I file cambiano posto dentro il NAS, senza copie; ogni passo è nel registro prima di toccare il disco.
 * Il collegamento con l'episodio si fissa file per file, così vale anche se ci si ferma a metà.
 */

export const FILM_E_OAV = 'Film e OAV'
export const nomeStagione = (n: number) => `Stagione ${String(n).padStart(2, '0')}`

const SERIALI = new Set(['TV', 'TV_SHORT', 'ONA'])
const DI_STAGIONE = /^(?:(?:serie|stagione|season)\s*)?(\d{1,2})$/i
const DI_EXTRA = /\b(film|movies?|oav|ova|specials?|speciali|extra)\b/i

interface Anime { id: number; anilistId: number; titolo: string; titoli: string[]; formato: string | null; episodi: number | null; tipo: string }
interface File {
  id: number; percorso: string; episodio: number | null; extra: number; riepilogo: number
  animeId: number | null; collegato: number; fino: number; titolo: string | null
}
/** Dove va una voce: numero di stagione, film e OAV, ogni file nella stagione che ha già, oppure ferma. */
type Posto = number | 'extra' | 'proprie' | 'fermo'
interface Collocata { posto: Posto; /** Da sommare all'episodio per avere il numero nel nome. Null se non si sa. */ scarto: number | null }
export interface Scelte { serie?: string; etichette?: boolean; voci?: Record<string, number | 'extra' | 'fermo'> }
export interface Mossa { id: number; animeId: number; episodio: number; da: string; a: string; blocco: string | null; accorciato: boolean }

/** Cartella della serie: la prima, oppure la seconda se la prima è una di quelle alfabetiche. Null per i file sciolti. */
export function radiceDi(percorso: string): string | null {
  const p = percorso.split(sep)
  const n = /^[A-Z0-9]-[A-Z0-9]$/i.test(p[0]) ? 2 : 1
  return p.length > n ? p.slice(0, n).join(sep) : null
}

/** Tutto ciò che serve, letto una volta sola: l'elenco guarda centinaia di serie. Con `solo` i file di una cartella e basta. */
function leggiTutto(db: DB, solo?: string) {
  const anime = new Map((db.prepare(`SELECT id, anilist_id AS anilistId, ${TITOLO} AS mostrato, titolo, titolo_romaji AS romaji, titolo_inglese AS inglese, formato, episodi, tipo FROM anime a`)
    .all() as Record<string, any>[]).map((r): [number, Anime] => [r.id, { id: r.id, anilistId: r.anilistId, titolo: r.mostrato, titoli: [r.mostrato, r.titolo, r.romaji, r.inglese].filter(Boolean), formato: r.formato, episodi: r.episodi, tipo: r.tipo }]))
  const serie = new Map<string, File[]>()
  const occupati = new Set<string>()
  const visti = new Set<number>()
  for (const f of db.prepare(`SELECT f.id, f.percorso, f.episodio, f.extra, f.riepilogo, c.anime_id AS animeId, c.episodio AS collegato, c.fino,
      COALESCE(t.titolo, CASE WHEN e.titolo_en = 0 THEN e.titolo END) AS titolo
    FROM file f LEFT JOIN collegamento_tutti c ON c.file_id = f.id
    LEFT JOIN episodio e ON e.anime_id = c.anime_id AND e.numero = c.episodio LEFT JOIN titolo_episodio t ON t.anime_id = c.anime_id AND t.numero = c.episodio
    WHERE f.luogo = 'archivio' AND substr(f.percorso, 1, 1) <> '@' ${solo === undefined ? '' : 'AND substr(f.percorso, 1, ?) = ?'} ORDER BY f.percorso`).all(...(solo === undefined ? [] : [solo.length + 1, solo + sep])) as unknown as File[]) {
    if (visti.has(f.id)) continue
    visti.add(f.id)
    occupati.add(f.percorso.toLowerCase())
    const r = radiceDi(f.percorso)
    if (r) serie.set(r, [...(serie.get(r) ?? []), f])
  }
  return { anime, serie, occupati, catena: catene(db), stagioni: leggiStagioni(db) }
}
type Tutto = ReturnType<typeof leggiTutto>

const diSerie = (formato: string | null, episodi: number | null, titoli: string[]) => SERIALI.has(formato ?? '') && episodi !== 1
  && !(formato === 'ONA' && titoli.some((x) => /\b(specials?|ova|oav)\b/i.test(x)))

/** Stagione scritta da chi ha archiviato il file: nel nome ("2x05") o nella cartella ("Serie 02"). */
function stagioneScritta(f: File): { stagione: number; nelNome: boolean } | null {
  const s = pezziNome(basename(f.percorso))?.stagione
  if (s != null) return { stagione: s, nelNome: true }
  const m = /^(?:serie|stagione|season)\s*(\d{1,2})\b|^(\d{1,2})$/i.exec(basename(dirname(f.percorso)))
  return m ? { stagione: Number(m[1] ?? m[2]), nelNome: false } : null
}

/** Che cosa dicono i file di una voce: una stagione comune, stagioni proprie, oppure niente. */
function prova(file: File[]) {
  const s = file.filter((f) => f.episodio !== null && !f.riepilogo).map((f) => ({ f, s: stagioneScritta(f) }))
  const conta = new Map<number, number>()
  for (const x of s) if (x.s) conta.set(x.s.stagione, (conta.get(x.s.stagione) ?? 0) + 1)
  const [prima] = [...conta].sort((a, b) => b[1] - a[1])
  if (!prima) return null
  if (prima[1] >= s.length * 0.8) {
    // Numeri già scritti come "3x12": si rispettano, se proseguono in modo regolare.
    const scarti = new Set(s.filter((x) => x.s?.nelNome && x.s.stagione === prima[0]).map((x) => x.f.episodio! - x.f.collegato))
    return { stagione: prima[0], scarto: scarti.size === 1 ? [...scarti][0] : null, proprie: false }
  }
  return s.every((x) => x.s) ? { stagione: Math.max(...conta.keys()), scarto: null, proprie: true } : { stagione: null, scarto: null, proprie: false }
}

/** Dà un numero di stagione a ogni voce di una storia. Le parti di una stagione ("Cour 2") restano insieme e proseguono la numerazione. */
function numera(t: Tutto, storia: Nodo[], file: Map<number, File[]>, forzate: Scelte['voci'] = {}): Map<number, Collocata> {
  const posti = new Map<number, Collocata>()
  let stagione = 0
  let prima: number | null = 0
  for (const n of storia) {
    const a = n.animeId === null ? undefined : t.anime.get(n.animeId)
    const scelta = a && forzate[a.id]
    if (scelta === 'extra' || scelta === 'fermo' || scelta === undefined && !diSerie(n.formato, n.episodi, a?.titoli ?? [n.titolo])) continue
    const divisi = (a?.titoli ?? [n.titolo, n.romaji ?? n.titolo]).map((x) => dividiTitolo(x))
    // "Porta 2" per uno e "Porta Part 2" per un altro: è la seconda parte, non la seconda stagione.
    const parti = divisi.filter((d) => d.parte > 1)
    const s = Math.max(...(parti.length && stagione ? parti : divisi).map((d) => d.stagione)), parte = parti.length ? 2 : 1
    // Una serie web che non è nella lista è quasi sempre un extra: conta solo se dice di essere una stagione.
    if (!a && n.formato === 'ONA' && s === 1 && parte === 1) continue
    const suoi = a ? file.get(a.id) ?? [] : []
    const p = suoi.length ? prova(suoi) : null
    const prosegue = stagione > 0 && prima !== null && prima > 0 && s === 1 && p === null && suoi.length > 0
      && suoi.every((f) => f.episodio === null || f.riepilogo || f.episodio - f.collegato === prima)
    const nuova: number = scelta ?? (parte > 1 && stagione && (s === 1 || s === stagione) && !(p?.scarto != null && p.stagione !== stagione) ? stagione
      : p?.stagione ?? (s > 1 ? s : prosegue ? stagione : stagione + 1))
    let scarto: number | null = nuova === stagione ? prima : parte > 1 && s > 1 && !p ? null : 0
    if (p?.scarto != null && p.stagione === nuova) scarto = p.scarto
    if (a) posti.set(a.id, { posto: p?.proprie && scelta === undefined ? 'proprie' : nuova, scarto })
    stagione = nuova
    prima = scarto === null || n.episodi === null ? null : scarto + n.episodi
  }
  return posti
}

const uguale = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()

/** Nome della serie nei file già scritti come "Serie - 01 - Titolo". */
function serieNelNome(f: File): string | null {
  const p = pezziNome(basename(f.percorso))
  return p && /\S - $/.test(p.prima) && !p.prima.includes('_') && p.serie ? dividiTitolo(p.serie).base || p.serie : null
}

function analizza(t: Tutto, disco: Disco, radice: string, o: Scelte = {}, aggiungi?: number) {
  const tutti = t.serie.get(radice) ?? []
  const file = new Map<number, File[]>()
  for (const f of tutti) if (f.animeId !== null) file.set(f.animeId, [...(file.get(f.animeId) ?? []), f])
  if (aggiungi !== undefined && !file.has(aggiungi)) file.set(aggiungi, [])

  // ---- Stagioni ----
  const posti = new Map<number, Collocata>()
  const storie = new Set<Nodo[]>()
  const schede = new Map<number, Stagione[]>()
  for (const id of file.keys()) {
    const a = t.anime.get(id)!
    if (a.tipo === 'anime') storie.add(t.catena(a.anilistId))
    else if (a.formato === 'TV') schede.set(id, t.stagioni.get(id) ?? [])
  }
  for (const s of storie) for (const [id, p] of numera(t, s, file, o.voci)) posti.set(id, p)
  for (const id of file.keys()) {
    const scelta = o.voci?.[id]
    if (scelta === 'extra' || scelta === 'fermo') posti.set(id, { posto: scelta, scarto: 0 })
    else if (!posti.has(id)) posti.set(id, { posto: schede.has(id) ? 'proprie' : 'extra', scarto: 0 })
  }
  const conStagioni = [...file.keys()].filter((id) => !['extra', 'fermo'].includes(String(posti.get(id)!.posto)))
  const voci = [...file.keys()].map((id) => ({ animeId: id, titolo: t.anime.get(id)!.titolo, file: file.get(id)!.length, posto: posti.get(id)!.posto, scheda: schede.has(id) }))
    .sort((x, y) => (typeof x.posto === 'number' ? x.posto : 99) - (typeof y.posto === 'number' ? y.posto : 99) || x.titolo.localeCompare(y.titolo, 'it', { numeric: true }))

  const quali = new Set<number>()
  // Anche una stagione che è solo nella lista: la cartella si prepara già.
  for (const [id, p] of posti) if (typeof p.posto === 'number' && t.anime.has(id)) quali.add(p.posto)
  for (const id of conStagioni) if (posti.get(id)!.posto === 'proprie') {
    if (schede.has(id)) schede.get(id)!.forEach((s) => quali.add(s.numero))
    else for (const f of file.get(id)!) quali.add(stagioneScritta(f)?.stagione ?? 1)
  }
  const multi = quali.size > 1 || [...quali].some((n) => n > 1)

  // ---- Nome della serie ----
  const usati = new Map<string, number>()
  for (const v of voci) if (conStagioni.includes(v.animeId)) for (const f of file.get(v.animeId)!) { const s = serieNelNome(f); if (s) usati.set(s, (usati.get(s) ?? 0) + 1) }
  const proposta = pulito([...usati].sort((a, b) => b[1] - a[1])[0]?.[0] ?? basename(radice))
  const serie = pulito(o.serie ?? '').replace(/^[.@$]+/, '').replace(/[\s-]+$/, '') || proposta

  // ---- Numero di ogni file ----
  const motivi: string[] = []
  const strane = new Set<string>()
  const numeri = new Map<number, { stagione: number; numero: number }>()
  const chi = new Map<string, number>()
  const contesi = new Set<string>()
  for (const id of conStagioni) {
    const { posto, scarto } = posti.get(id)!
    const a = t.anime.get(id)!
    if (scarto === null) motivi.push(`Non so da che numero comincia "${a.titolo}"`)
    for (const f of file.get(id)!) {
      const sotto = dirname(f.percorso).slice(radice.length + 1)
      if (sotto && !DI_STAGIONE.test(sotto) && !DI_EXTRA.test(sotto) && !a.titoli.some((x) => canonico(x) === canonico(sotto))) strane.add(sotto)
      // Uno speciale tenuto in "OAV", anche se è collegato a una stagione.
      if (f.extra && !schede.has(id)) continue
      const sua = schede.has(id) ? stagioneDi(schede.get(id)!, f.collegato) : undefined
      const n = schede.has(id) ? sua && { stagione: sua.numero, numero: f.collegato - sua.primo + 1 }
        : posto === 'proprie' ? { stagione: stagioneScritta(f)?.stagione ?? 1, numero: f.episodio ?? f.collegato }
          : { stagione: posto as number, numero: f.collegato + (scarto ?? 0) }
      if (!n) continue
      numeri.set(f.id, n)
      if (f.riepilogo) continue
      const k = `${n.stagione}|${n.numero}`
      const altro = chi.get(k)
      if (altro !== undefined && altro !== id) contesi.add([altro, id].map((x) => `"${t.anime.get(x)!.titolo}"`).join(' e '))
      chi.set(k, id)
    }
  }
  if (strane.size) motivi.push(`Cartelle con un nome proprio: ${[...strane].slice(0, 4).join(', ')}${strane.size > 4 ? ` e altre ${strane.size - 4}` : ''}`)
  for (const c of contesi) motivi.push(`${c} risultano nella stessa stagione`)

  // ---- Nomi nuovi ----
  const cifre = new Map<number, number>()
  for (const f of tutti) { const n = numeri.get(f.id); if (n) cifre.set(n.stagione, Math.max(cifre.get(n.stagione) ?? 2, String(n.numero + f.fino - f.collegato).length)) }
  const limite = (cartella: string) => Math.min(180, 253 - disco.percorsi.archivio.length - cartella.length)
  let accorciato = false
  const componi = (cartella: string, inizio: string, titolo: string, coda: string) => {
    const testo = titolo ? ` - ${pulito(titolo)}` : ''
    const spazio = limite(cartella) - inizio.length - coda.length
    accorciato = testo.length > spazio
    return inizio + (testo.length <= spazio ? testo : testo.slice(0, Math.max(0, spazio)).replace(/[\s,.;-]*\s\S*$/, '')) + coda
  }
  const mosse: Mossa[] = []
  for (const v of voci) {
    if (v.posto === 'fermo') continue
    // Solo film, OAV o speciali: non c'è una serie da cui separarli.
    if (!conStagioni.length) break
    const a = t.anime.get(v.animeId)!
    for (const f of file.get(v.animeId)!) {
      const attuale = basename(f.percorso), p = pezziNome(attuale), n = numeri.get(f.id)
      // Prologhi e speciali di un cartone o telefilm: la loro scheda li riconosce da dove sono.
      if (!n && schede.has(v.animeId)) continue
      const coda = o.etichette !== false && p ? p.etichette.map((e) => ` [${e}]`).join('') : ''
      const cartella = n ? (multi ? join(radice, nomeStagione(n.stagione)) : radice) : join(radice, FILM_E_OAV)
      let nome = basename(attuale, extname(attuale))
      let blocco: string | null = null
      accorciato = false
      if (n && p && f.episodio !== null && !insolito(p) && n.numero >= 0) {
        const cosa = `${multi ? `${n.stagione}x` : ''}${Array.from({ length: f.fino - f.collegato + 1 }, (_, i) => String(n.numero + i).padStart(cifre.get(n.stagione)!, '0')).join('-')}${f.riepilogo ? 'R' : ''}`
        nome = componi(cartella, `${serie} - ${cosa}`, (p.titolo || f.riepilogo || f.fino > f.collegato ? null : f.titolo) || p.scritto.replace(/^R\b[\s-]*/, ''), coda)
        const l = leggiPercorso(join(cartella, nome + extname(attuale)))
        if (!l || l.extra || l.episodio !== n.numero || l.riepilogo !== Boolean(f.riepilogo) || multi && l.stagione !== n.stagione) blocco = 'Con il nome nuovo l\'app non riconoscerebbe più l\'episodio'
      } else if (!n && p && (p.stagione !== null || !p.serie || /^(oav|ova|specials?|movie|film|extra)$/i.test(p.serie) || canonico(p.serie) === canonico(serie))) {
        // "Serie - 25" tra gli OAV sembrerebbe un episodio della serie: prende il nome della sua voce.
        nome = a.episodi === 1 ? componi(cartella, pulito(a.titolo), '', coda) : componi(cartella, `${pulito(a.titolo)} - ${String(f.collegato).padStart(2, '0')}`, p.scritto, coda)
      }
      const nuovo = join(cartella, nome + extname(attuale))
      // Uno spazio doppio o invisibile non vale una rinomina.
      if (nuovo === f.percorso || cartella === dirname(f.percorso) && uguale(nome) === uguale(basename(attuale, extname(attuale)))) continue
      if (disco.percorsi.archivio.length + 1 + nuovo.length > 259) blocco ??= 'Il percorso diventerebbe troppo lungo: accorcia il nome della serie'
      mosse.push({ id: f.id, animeId: v.animeId, episodio: f.collegato, da: f.percorso, a: nuovo, blocco, accorciato })
    }
  }
  segnaOccupati(mosse, t.occupati)
  const movimento = mosse.some((m) => dirname(m.da) !== dirname(m.a))
  return {
    cartella: radice, serie, multi, voci, motivi, file: mosse, posti,
    stato: !mosse.length ? 'ordine' as const : motivi.length ? 'decidere' as const : movimento ? 'cartelle' as const : 'nomi' as const,
    nonCollegati: tutti.filter((f) => f.animeId === null).length, totale: tutti.length,
    cartelle: [...new Set(mosse.filter((m) => dirname(m.da) !== dirname(m.a)).map((m) => dirname(m.a).slice(radice.length + 1) || 'cartella della serie'))].sort(),
  }
}

/** Un posto è libero se non c'è nessuno, oppure se chi c'è se ne va. Bloccarne uno può bloccarne altri. */
function segnaOccupati(mosse: Mossa[], occupati: Set<string>) {
  const presi = new Set<string>()
  for (const m of mosse) if (!m.blocco) { const k = m.a.toLowerCase(); if (presi.has(k)) m.blocco = 'Due file prenderebbero lo stesso nome: è un doppione?'; presi.add(k) }
  for (let ancora = true; ancora;) {
    ancora = false
    const liberi = new Set(mosse.filter((m) => !m.blocco).map((m) => m.da.toLowerCase()))
    for (const m of mosse) if (!m.blocco && occupati.has(m.a.toLowerCase()) && !liberi.has(m.a.toLowerCase())) { m.blocco = `Esiste già un file chiamato "${basename(m.a)}"`; ancora = true }
  }
}

const firma = (mosse: Mossa[]) => createHash('sha1').update(JSON.stringify(mosse.map((m) => [m.id, m.da, m.a]))).digest('hex')

/** Dove va un anime dentro la cartella della sua serie, e che cosa c'è da sistemare intorno. Null se la cartella va decisa a mano. */
export function postoPer(db: DB, disco: Disco, animeId: number, radice: string) {
  const r = analizza(leggiTutto(db, radice), disco, radice, {}, animeId)
  const p = r.posti.get(animeId)
  if (!p || r.motivi.length || p.posto === 'proprie' || p.posto === 'fermo') return null
  const stagione = typeof p.posto === 'number' && r.multi ? p.posto : null
  return {
    cartella: p.posto === 'extra' ? join(radice, FILM_E_OAV) : stagione === null ? radice : join(radice, nomeStagione(stagione)),
    serie: p.posto === 'extra' ? null : r.serie, stagione, scarto: p.scarto ?? 0, stato: r.stato, file: r.file.filter((m) => !m.blocco).length,
  }
}

/** Lo stesso per una serie che sul NAS non c'è ancora. Null se ha una stagione sola. */
export function postoNuovo(db: DB, storia: Nodo[], animeId: number): { serie: string; stagione: number; scarto: number } | null {
  const t = leggiTutto(db, '')
  const posti = numera(t, storia, new Map())
  const p = posti.get(animeId)
  const stagioni = new Set([...posti.values()].map((x) => x.posto))
  if (!p || typeof p.posto !== 'number' || stagioni.size < 2 && p.posto === 1) return null
  const prima = [...posti].find(([, x]) => x.posto === 1)?.[0] ?? animeId
  const titolo = t.anime.get(prima)!.titolo
  return { serie: dividiTitolo(titolo).base || titolo, stagione: p.posto, scarto: p.scarto ?? 0 }
}

// ---------- Collegamenti ----------

type Legame = { file_id: number; anime_id: number; episodio: number; fino: number; riepilogo: number }
const legamiDi = (db: DB, gruppi: string[]) => JSON.stringify(gruppi.map((g) =>
  db.prepare('SELECT c.file_id, c.anime_id, c.episodio, c.fino, c.riepilogo FROM collegamento_tutti c JOIN file f ON f.id = c.file_id WHERE f.gruppo = ? ORDER BY 1, 2').all(g) as unknown as Legame[]))
const ANNULLA = Symbol()

/** Prova una modifica ai collegamenti: se ne cambia anche uno solo, si torna indietro. */
function seRestano(db: DB, gruppi: string[], altro: () => string, fn: () => void) {
  const prima = legamiDi(db, gruppi) + altro()
  try {
    transazione(db, () => { fn(); if (legamiDi(db, gruppi) + altro() !== prima) throw ANNULLA })
  } catch (e) { if (e !== ANNULLA) throw e }
}

/** I file fissati uno per uno tornano a valere come gruppo: così anche i prossimi episodi si collegano da soli. */
function raggruppa(db: DB, gruppi: string[]) {
  const togli = db.prepare('DELETE FROM file_singolo WHERE (luogo, percorso) IN (SELECT luogo, percorso FROM file WHERE gruppo = ?)')
  const schede = new Map<number, string[]>()
  for (const g of gruppi) {
    const file = db.prepare('SELECT f.episodio, f.fino, f.extra, c.anime_id AS animeId, c.episodio AS collegato, a.tipo, a.episodi FROM file f LEFT JOIN collegamento_tutti c ON c.file_id = f.id LEFT JOIN anime a ON a.id = c.anime_id WHERE f.gruppo = ?')
      .all(g) as { episodio: number | null; fino: number | null; extra: number; animeId: number | null; collegato: number; tipo: string; episodi: number | null }[]
    if (!file.length || file.some((f) => f.animeId === null || f.episodio === null || f.extra)) continue
    if (file.every((f) => f.tipo !== 'anime' && f.animeId === file[0].animeId)) { schede.set(file[0].animeId!, [...(schede.get(file[0].animeId!) ?? []), g]); continue }
    const parti = new Map<number, { scarto: number; min: number; max: number; episodi: number | null }>()
    let regolare = true
    for (const f of file) {
      const scarto = f.episodio! - f.collegato, max = f.fino ?? f.episodio!
      const p = parti.get(f.animeId!)
      if (p && p.scarto !== scarto || scarto < 0) regolare = false
      parti.set(f.animeId!, { scarto, min: Math.min(p?.min ?? Infinity, f.episodio!), max: Math.max(p?.max ?? 0, max), episodi: f.episodi })
    }
    if (!regolare) continue
    const fila = [...parti].sort((a, b) => a[1].min - b[1].min)
    seRestano(db, [g], () => '', () => {
      db.prepare('DELETE FROM abbinamento WHERE gruppo = ?').run(g)
      fila.forEach(([id, p], i) => db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,?,?,?,?)')
        .run(g, p.scarto && p.scarto + 1, Math.max(p.max, i < fila.length - 1 ? 0 : p.scarto + (p.episodi ?? 99999)), id, p.scarto))
      togli.run(g)
    })
  }
  for (const [id, suoi] of schede) {
    // Il ricalcolo può spostare anche ciò che è già stato visto: se succede, si lascia tutto com'è.
    const altro = () => JSON.stringify([leggiStagioni(db, id).get(id), db.prepare('SELECT id, episodio FROM visione WHERE anime_id = ?').all(id)])
    seRestano(db, suoi, altro, () => {
      for (const g of suoi) {
        db.prepare('DELETE FROM abbinamento WHERE gruppo = ?').run(g)
        db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,0,1,?,0)').run(g, id)
        togli.run(g)
      }
      ricalcola(db, id)
    })
  }
}

// ---------- Spostamento ----------

const fissa = (db: DB, percorso: string, animeId: number, episodio: number) => db.prepare("INSERT OR REPLACE INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES ('archivio',?,?,?)").run(percorso, animeId, episodio)

/** Sposta un video già sul NAS. Il collegamento del posto nuovo si scrive prima: se ci si ferma a metà, la prossima lettura lo ritrova. */
async function trasloca(db: DB, disco: Disco, da: string, a: string, gruppi: Set<string>) {
  const f = db.prepare("SELECT id, gruppo FROM file WHERE luogo = 'archivio' AND percorso = ?").get(da) as { id: number; gruppo: string } | undefined
  const c = f && db.prepare('SELECT anime_id AS animeId, episodio FROM collegamento_tutti WHERE file_id = ?').get(f.id) as { animeId: number; episodio: number } | undefined
  if (c) fissa(db, a, c.animeId, c.episodio)
  try {
    await disco.sposta('archivio', da, a)
  } catch (e) {
    if (c) db.prepare("DELETE FROM file_singolo WHERE luogo = 'archivio' AND percorso = ?").run(a)
    throw e
  }
  const l = leggiPercorso(a)
  if (!f || !l) return
  const gruppo = chiaveGruppo('archivio', l)
  gruppi.add(gruppo).add(f.gruppo)
  transazione(db, () => {
    db.prepare("DELETE FROM file_singolo WHERE luogo = 'archivio' AND percorso = ?").run(da)
    db.prepare('UPDATE file SET percorso=?, gruppo=?, nome=?, cartella=?, stagione=?, extra=?, episodio=?, riepilogo=?, fino=? WHERE id=?')
      .run(a, gruppo, l.nome, l.cartella, l.stagione, l.extra ? 1 : 0, l.episodio, l.riepilogo ? 1 : 0, l.fino, f.id)
  })
}

/** Gli spostamenti dal PC già finiti si possono annullare: devono sapere dov'è adesso la copia. */
function seguiSpostamenti(db: DB, mosse: Map<string, string>) {
  const scrivi = db.prepare('UPDATE spostamento SET file = ? WHERE id = ?')
  for (const r of db.prepare("SELECT id, file FROM spostamento WHERE file <> '[]'").all() as { id: number; file: string }[]) {
    const file = JSON.parse(r.file) as { a: string }[]
    if (file.some((x) => mosse.has(x.a))) scrivi.run(JSON.stringify(file.map((x) => ({ ...x, a: mosse.get(x.a) ?? x.a }))), r.id)
  }
}

/** Le cartelle rimaste vuote, dalla più interna; quella della serie resta. */
async function togliVuote(disco: Disco, cartelle: Iterable<string>) {
  const tutte = new Set<string>()
  for (let c of cartelle) for (const r = radiceDi(join(c, 'x')); r && c.length > r.length; c = dirname(c)) tutte.add(c)
  for (const c of [...tutte].sort((a, b) => b.length - a.length)) await disco.togliVuota?.(c)
}

type Dest = { anime_id: number; cartella: string; serie: string }

export function creaRiordino(db: DB, disco: Disco, prima: () => Promise<unknown> = async () => {}) {
  const esiste = (t: Tutto, cartella: string) => { if (!t.serie.has(cartella)) throw new ErroreDati('Questa cartella non c\'è più: rileggi le cartelle', 404) }

  async function anteprima(cartella: string, o: Scelte) {
    const t = leggiTutto(db, cartella)
    esiste(t, cartella)
    const { posti: _p, ...r } = analizza(t, disco, cartella, o)
    // Sul disco può esserci ciò che l'app non elenca: sottotitoli, video appena copiati.
    const vicini = await leggiVicini(disco, r.file.flatMap((m) => [m.da, m.a].map((percorso) => ({ luogo: 'archivio' as const, percorso }))))
    const suoi = (percorso: string) => vicini({ luogo: 'archivio', percorso })
    for (const m of r.file) if (!m.blocco && !suoi(m.da).includes(basename(m.da))) m.blocco = 'Il file non c\'è più: rileggi le cartelle'
    segnaOccupati(r.file, new Set(r.file.flatMap((m) => suoi(m.a).map((v) => join(dirname(m.a), v).toLowerCase()))))
    return { ...r, firma: firma(r.file), file: r.file.map((m) => ({ ...m, accompagna: coppie(basename(m.da), 'x', suoi(m.da)).length - 1 })) }
  }

  async function riordina(cartella: string, o: Scelte & { firma?: string }) {
    const p = await anteprima(cartella, o)
    if (o.firma !== undefined && p.firma !== o.firma) throw new ErroreDati('Nel frattempo i file sono cambiati: ricontrolla l\'elenco', 409)
    const fare = p.file.filter((m) => !m.blocco)
    if (!fare.length) throw new ErroreDati('Non c\'è niente da spostare', 409)
    const id = p.voci.map((v) => v.animeId)
    if (db.prepare(`SELECT 1 FROM spostamento WHERE anime_id IN (${id.map(() => '?').join()}) AND fase IN ('attesa','cestino','riporta','elimina') AND fermo = 0`).get(...id)) {
      throw new ErroreDati('Ci sono spostamenti dal PC in corso per questa serie: aspetta che finiscano', 409)
    }
    await prima()
    const lotto = (db.prepare('SELECT COALESCE(max(lotto), 0) + 1 AS n FROM rinomina').get() as { n: number }).n
    const destinazioni = (db.prepare('SELECT anime_id, cartella, serie FROM destinazione').all() as unknown as Dest[]).filter((d) => radiceDi(join(d.cartella, 'x')) === cartella)
    db.prepare('INSERT OR REPLACE INTO riordino (lotto, cartella, fatto_il, destinazioni) VALUES (?,?,?,?)').run(lotto, cartella, Date.now(), JSON.stringify(destinazioni))
    const errori: { nome: string; motivo: string }[] = []
    const gruppi = new Set<string>()
    const mosse = new Map<string, string>()
    let restano = fare, fatti = 0
    while (restano.length) {
      // Chi prende il posto di un altro aspetta che si liberi.
      const occupati = new Set(restano.map((m) => m.da.toLowerCase()))
      const pronti = restano.filter((m) => m.a.toLowerCase() === m.da.toLowerCase() || !occupati.has(m.a.toLowerCase()))
      if (!pronti.length) { for (const m of restano) errori.push({ nome: basename(m.da), motivo: 'Si scambierebbe il nome con un altro file: rinominane uno a mano' }); break }
      restano = restano.filter((m) => !pronti.includes(m))
      for (const m of pronti) {
        const fatte: { id: number | bigint; da: string; a: string }[] = []
        try {
          const vicini = await disco.cartella('archivio', dirname(m.da))
          // Il video per ultimo: se un sottotitolo non si può spostare, il collegamento non è ancora cambiato.
          for (const [v, n] of coppie(basename(m.da), basename(m.a, extname(m.a)), vicini).reverse()) {
            const da = join(dirname(m.da), v), a = join(dirname(m.a), n)
            const { lastInsertRowid: riga } = db.prepare("INSERT INTO rinomina (lotto, anime_id, luogo, da, a, fatta_il) VALUES (?,?,'archivio',?,?,?)").run(lotto, m.animeId, da, a, Date.now())
            try {
              if (da === m.da) await trasloca(db, disco, da, a, gruppi)
              else await disco.sposta('archivio', da, a)
            } catch (e) { db.prepare('DELETE FROM rinomina WHERE id = ?').run(riga); throw e }
            fatte.push({ id: riga, da, a })
          }
          for (const x of fatte) mosse.set(x.da, x.a)
          fatti++
        } catch (e) {
          errori.push({ nome: basename(m.da), motivo: motivo(e) })
          for (const x of fatte.reverse()) await disco.sposta('archivio', x.a, x.da).then(() => db.prepare('DELETE FROM rinomina WHERE id = ?').run(x.id), () => {})
        }
      }
    }
    raggruppa(db, [...gruppi])
    transazione(db, () => {
      seguiSpostamenti(db, mosse)
      // I prossimi episodi vanno dove stanno adesso gli altri. Per le schede con più stagioni la cartella è quella della serie.
      for (const d of destinazioni) {
        const v = p.voci.find((x) => x.animeId === d.anime_id)
        if (!v || v.posto === 'fermo' || v.posto === 'proprie') continue
        const c = v.posto === 'extra' ? join(cartella, FILM_E_OAV) : p.multi ? join(cartella, nomeStagione(v.posto)) : cartella
        db.prepare("UPDATE destinazione SET cartella = ?, serie = '' WHERE anime_id = ?").run(c, d.anime_id)
      }
      if (!fatti) db.prepare('DELETE FROM riordino WHERE lotto = ?').run(lotto)
    })
    await togliVuote(disco, new Set(fare.map((m) => dirname(m.da))))
    return { lotto: fatti ? lotto : null, fatti, errori }
  }

  async function annulla(lotto: number) {
    const r = db.prepare('SELECT * FROM riordino WHERE lotto = ? AND annullato = 0').get(lotto) as { cartella: string; destinazioni: string } | undefined
    if (!r) throw new ErroreDati('Non c\'è niente da annullare', 404)
    const righe = db.prepare('SELECT id, da, a FROM rinomina WHERE lotto = ? AND annullata = 0 ORDER BY id DESC').all(lotto) as { id: number; da: string; a: string }[]
    const errori: { nome: string; motivo: string }[] = []
    const gruppi = new Set<string>()
    const mosse = new Map<string, string>()
    let fatti = 0
    for (const x of righe) {
      try {
        if (VIDEO.test(x.a)) { await trasloca(db, disco, x.a, x.da, gruppi); fatti++ } else await disco.sposta('archivio', x.a, x.da)
        db.prepare('UPDATE rinomina SET annullata = 1 WHERE id = ?').run(x.id)
        mosse.set(x.a, x.da)
      } catch (e) { errori.push({ nome: basename(x.a), motivo: motivo(e) }) }
    }
    raggruppa(db, [...gruppi])
    transazione(db, () => {
      seguiSpostamenti(db, mosse)
      if (fatti) for (const d of JSON.parse(r.destinazioni) as Dest[]) db.prepare('UPDATE destinazione SET cartella = ?, serie = ? WHERE anime_id = ?').run(d.cartella, d.serie, d.anime_id)
      // Se qualcosa è rimasto si può riprovare.
      if (!errori.length) db.prepare('UPDATE riordino SET annullato = 1 WHERE lotto = ?').run(lotto)
    })
    await togliVuote(disco, new Set(righe.map((x) => dirname(x.a))))
    return { fatti, errori }
  }

  return {
    elenco() {
      const t = leggiTutto(db)
      const serie = [...t.serie.keys()].flatMap((c) => {
        const r = analizza(t, disco, c)
        if (!r.voci.length) return []
        return [{ cartella: c, stato: r.stato, file: r.file.length, totale: r.totale, bloccati: r.file.filter((m) => m.blocco).length, cartelle: r.cartelle, motivi: r.motivi }]
      }).sort((a, b) => basename(a.cartella).localeCompare(basename(b.cartella), 'it', { numeric: true }))
      const fatti = (db.prepare(`SELECT o.lotto, o.cartella, o.fatto_il AS quando, (SELECT group_concat(r.a, char(10)) FROM rinomina r WHERE r.lotto = o.lotto AND r.annullata = 0) AS file
        FROM riordino o WHERE o.annullato = 0 ORDER BY o.lotto DESC LIMIT 20`).all() as { lotto: number; cartella: string; quando: number; file: string | null }[])
        .map((x) => ({ ...x, file: (x.file ?? '').split('\n').filter((f) => VIDEO.test(f)).length }))
      return { serie, fatti }
    },
    anteprima,
    riordina: (cartella: string, o: Scelte & { firma?: string }) => inEsclusiva(() => riordina(cartella, o)),
    annulla: (lotto: number) => inEsclusiva(() => annulla(lotto)),
  }
}
export type Riordino = ReturnType<typeof creaRiordino>

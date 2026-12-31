import type { Segui } from './vlc.ts'
import { specialiDi } from './speciali.ts'
import { basename, dirname, sep } from 'node:path'
import { nomeAltra, type Disco, type Luogo, type Radici } from './disco.ts'
import { TITOLO } from './titoli.ts'
import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { completaAltri, leggi as leggiAltro } from './altri.ts'
import { togliSistemati } from './compatibilita.ts'
import { dischiDi, elencaEpisodi, episodiSuDisco, leggiStagioni, sigla, type Stagione } from './stagioniVideo.ts'
import { canonico, dividiTitolo, impronta, leggiPercorso, nomiPossibili, somiglianza, type Impronta, type Letto } from './nomi.ts'

// ---------- Scansione (sola lettura) ----------

export const chiaveGruppo = (luogo: Luogo, l: Letto) => [luogo, l.cartella, canonico(l.nome), l.extra ? 'extra' : l.stagione].join('|')

const senzaTipo = (p: string) => p.replace(/\.[^./\\]+$/, '')

/** Il video è stato convertito: porta con sé id e collegamento, non l'avviso che nel browser non andava. */
function segue(db: DB, luogo: Luogo, da: string, a: string) {
  db.prepare('DELETE FROM problema_web WHERE file_id IN (SELECT id FROM file WHERE luogo = ? AND percorso = ?)').run(luogo, da)
  db.prepare('UPDATE OR IGNORE file SET percorso = ? WHERE luogo = ? AND percorso = ?').run(a, luogo, da)
  db.prepare('UPDATE OR IGNORE file_singolo SET percorso = ? WHERE luogo = ? AND percorso = ?').run(a, luogo, da)
}

/** Un video convertito cambia solo estensione (.mp4 -> .mkv): lo si riconosce se il candidato è uno solo. */
function seguiConvertiti(db: DB, luogo: Luogo, presenti: string[]) {
  const ci = new Set(presenti)
  const nuovi = new Map<string, string | null>()
  for (const p of presenti) nuovi.set(senzaTipo(p), nuovi.has(senzaTipo(p)) ? null : p)
  const noti = db.prepare('SELECT percorso FROM file WHERE luogo = ? UNION SELECT percorso FROM file_singolo WHERE luogo = ?').all(luogo, luogo) as { percorso: string }[]
  for (const { percorso } of noti) {
    const a = ci.has(percorso) ? null : nuovi.get(senzaTipo(percorso))
    if (a) segue(db, luogo, percorso, a)
  }
}

/** Il file non si apre più: se accanto c'è lo stesso video con un'altra estensione, usa quello. */
export async function ritrova(db: DB, disco: Disco, luogo: Luogo, percorso: string): Promise<string | null> {
  const nomi = await disco.cartella(luogo, dirname(percorso))
  if (nomi.includes(basename(percorso))) return null
  const base = senzaTipo(basename(percorso))
  const uguali = nomi.filter((n) => senzaTipo(n) === base).map((n) => percorso.slice(0, -basename(percorso).length) + n).filter((p) => leggiPercorso(p))
  if (uguali.length !== 1) return null
  transazione(db, () => segue(db, luogo, percorso, uguali[0]))
  return uguali[0]
}

/** Legge una cartella principale. Se non è raggiungibile restano validi i file già noti. */
export async function scansiona(db: DB, luogo: Luogo, leggi: () => Promise<string[]>, altra?: string): Promise<void> {
  const ora = Date.now()
  // Ogni cartella in più ha la sua riga e i suoi file: se una non risponde, le altre restano aggiornate.
  const nome = altra ? `@${altra}` : luogo
  const suoi = altra ? 'luogo = ? AND substr(percorso, 1, length(?)) IN (?, ?)' : "luogo = ? AND substr(percorso, 1, 1) <> '@'"
  const quali = altra ? ['archivio', `${nome}/`, `${nome}/`, `${nome}\\`] : [luogo]
  try {
    const righe = (await leggi()).flatMap((percorso) => {
      if (altra) {
        const v = leggiAltro(percorso)
        return v ? [{ percorso, nome: v.titolo, cartella: nome, stagione: v.stagione, extra: false, episodio: v.episodio, riepilogo: v.speciale, fino: v.fino, chiave: [luogo, nome, v.chiave, v.stagione].join('|') }] : []
      }
      const l = leggiPercorso(percorso)
      if (!l) return []
      return [{ percorso, ...l, chiave: chiaveGruppo(luogo, l) }]
    })
    if (!righe.length && db.prepare(`SELECT 1 FROM file WHERE ${suoi}`).get(...quali)) throw new Error('la cartella risulta vuota')
    transazione(db, () => {
      seguiConvertiti(db, luogo, righe.map((r) => r.percorso))
      // Gli id restano stabili per i file già noti: una pagina aperta continua a funzionare.
      const ins = db.prepare(`INSERT INTO file (luogo, percorso, gruppo, nome, cartella, stagione, extra, episodio, visto_il, riepilogo, fino)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(luogo, percorso) DO UPDATE SET gruppo=excluded.gruppo, nome=excluded.nome,
        cartella=excluded.cartella, stagione=excluded.stagione, extra=excluded.extra, episodio=excluded.episodio, visto_il=excluded.visto_il, riepilogo=excluded.riepilogo, fino=excluded.fino`)
      for (const r of righe) ins.run(luogo, r.percorso, r.chiave, r.nome, r.cartella, r.stagione, r.extra ? 1 : 0, r.episodio, ora, r.riepilogo ? 1 : 0, r.fino)
      db.prepare(`DELETE FROM file WHERE ${suoi} AND visto_il <> ?`).run(...quali, ora)
      db.prepare(`INSERT INTO scansione (luogo, letta_il, errore) VALUES (?,?,NULL)
        ON CONFLICT(luogo) DO UPDATE SET letta_il=excluded.letta_il, errore=NULL`).run(nome, ora)
    })
  } catch (e) {
    const motivo = (e as NodeJS.ErrnoException).code ?? (e as Error).message
    db.prepare(`INSERT INTO scansione (luogo, letta_il, errore) VALUES (?,NULL,?)
      ON CONFLICT(luogo) DO UPDATE SET errore=excluded.errore`).run(nome, motivo)
  }
}

let coda: Promise<unknown> = Promise.resolve()
/** Scansioni e rinomine non si sovrappongono: una scansione a metà ritroverebbe i nomi vecchi. */
export function inEsclusiva<T>(fn: () => Promise<T>): Promise<T> {
  const p = coda.then(fn)
  coda = p.catch(() => {})
  return p
}

let inCorso: Promise<void> | null = null
/** Una sola scansione alla volta: chi la chiede mentre è in corso aspetta la stessa. */
export function scansionaTutto(db: DB, disco: Disco): Promise<void> {
  inCorso ??= inEsclusiva(() => Promise.all([...(Object.keys(disco.percorsi) as Luogo[]).map((l) => scansiona(db, l, () => disco.leggi(l))),
    ...(disco.altre ?? []).map((a) => scansiona(db, 'archivio', () => disco.leggi('archivio', a), a))]))
    .then(() => { completaAbbinamenti(db); completaAltri(db); return togliSistemati(db, disco) }).finally(() => { inCorso = null })
  return inCorso
}

// ---------- Proposte ----------

interface AnimeNoto {
  id: number
  anilistId: number
  titolo: string
  formato: string | null
  episodi: number | null
  copertina: string | null
  stagione: number
  parte: number
  basi: Impronta[]
  titoli: string[]
  seguiti: number[]
  /** AniList indica qualcosa che viene prima. */
  continua: boolean
}
interface Gruppo {
  id: string
  luogo: Luogo
  nome: string
  cartella: string
  stagione: number
  extra: boolean
  file: number
  episodi: number[]
  /** File dello stesso gruppo già collegati da soli: `numero` nel nome, `episodio` dell'anime. */
  singoli?: { animeId: number; numero: number; episodio: number }[]
}
export interface Parte { da: number; a: number; animeId: number; scarto: number }
/** Stagione che spiega alcuni file ma non è nella lista. */
interface Mancante { da: number; a: number; anilistId: number; titolo: string }
/** Voce della serie: `id` è null se non è nella lista. */
type Voce = Pick<AnimeNoto, 'anilistId' | 'titolo' | 'formato' | 'episodi' | 'stagione' | 'seguiti'> & { id: number | null }
type Catena = Map<number, Voce>

const seguitiDi = (relazioni: string) => (JSON.parse(relazioni) as { tipo: string; anilistId: number }[])
  .filter((x) => x.tipo === 'SEQUEL').map((x) => x.anilistId)

/** Anime della lista più le stagioni che mancano, per seguire una serie senza interruzioni. */
function leggiCatena(db: DB, anime: AnimeNoto[]): Catena {
  const fuori = (db.prepare('SELECT anilist_id, titolo, romaji, formato, episodi, relazioni FROM collegato').all() as
    { anilist_id: number; titolo: string; romaji: string | null; formato: string | null; episodi: number | null; relazioni: string }[])
    .map((r): Voce => ({
      id: null, anilistId: r.anilist_id, titolo: r.titolo, formato: r.formato, episodi: r.episodi, seguiti: seguitiDi(r.relazioni),
      stagione: Math.max(...[r.titolo, r.romaji ?? r.titolo].map((t) => dividiTitolo(t).stagione)),
    }))
  return new Map([...fuori, ...anime].map((a) => [a.anilistId, a]))
}

function leggiAnime(db: DB): AnimeNoto[] {
  return (db.prepare(`SELECT id, anilist_id, ${TITOLO} AS mostrato, titolo, titolo_romaji, titolo_inglese, formato, episodi, copertina, relazioni FROM anime a WHERE a.tipo = 'anime'`)
    .all() as Record<string, string | number | null>[]).map((r) => {
    const titoli = [r.mostrato, r.titolo, r.titolo_romaji, r.titolo_inglese].filter(Boolean).map(String)
    const divisi = titoli.map((t) => dividiTitolo(t))
    return {
      id: Number(r.id), anilistId: Number(r.anilist_id), titolo: String(r.mostrato), formato: r.formato as string | null,
      episodi: r.episodi as number | null, copertina: r.copertina as string | null,
      stagione: Math.max(...divisi.map((d) => d.stagione)), parte: Math.max(...divisi.map((d) => d.parte)),
      titoli,
      basi: [...new Set(divisi.map((d) => d.base))].map(impronta),
      seguiti: seguitiDi(String(r.relazioni)),
      continua: (JSON.parse(String(r.relazioni)) as { tipo: string }[]).some((x) => x.tipo === 'PREQUEL'),
    }
  })
}

/** Gruppi delle cartelle degli anime. Quelli degli altri video hanno la loro sezione. */
function leggiGruppi(db: DB): Gruppo[] {
  const gruppi = new Map<string, Gruppo>()
  for (const f of db.prepare('SELECT * FROM file f WHERE substr(f.percorso, 1, 1) <> \'@\' AND f.gruppo NOT IN (SELECT gruppo FROM gruppo_video) AND f.gruppo NOT IN (SELECT b.gruppo FROM abbinamento b JOIN anime a ON a.id = b.anime_id WHERE a.tipo <> \'anime\') AND NOT EXISTS (SELECT 1 FROM file_singolo s WHERE s.luogo = f.luogo AND s.percorso = f.percorso) ORDER BY luogo DESC, cartella COLLATE NOCASE, percorso').all() as Record<string, never>[]) {
    let g = gruppi.get(f.gruppo)
    if (!g) {
      g = { id: f.gruppo, luogo: f.luogo, nome: f.nome, cartella: f.cartella, stagione: f.stagione, extra: Boolean(f.extra), file: 0, episodi: [] }
      gruppi.set(f.gruppo, g)
    }
    g.file++
    if (f.episodio !== null && !f.riepilogo) for (let e = f.episodio as number; e <= ((f.fino as number | null) ?? f.episodio); e++) g.episodi.push(e)
  }
  for (const s of db.prepare(`SELECT f.gruppo, s.anime_id AS animeId, f.episodio AS numero, s.episodio FROM file_singolo s
    JOIN file f ON f.luogo = s.luogo AND f.percorso = s.percorso WHERE f.episodio > 0 AND f.riepilogo = 0 ORDER BY f.episodio`).all() as { gruppo: string; animeId: number; numero: number; episodio: number }[]) {
    const g = gruppi.get(s.gruppo)
    if (g) (g.singoli ??= []).push(s)
  }
  for (const g of gruppi.values()) g.episodi = [...new Set(g.episodi)].sort((a, b) => a - b)
  return [...gruppi.values()]
}

const SERIALI = new Set(['TV', 'TV_SHORT', 'ONA'])

/** Stagione successiva; se il seguito diretto è un film, si guarda oltre. */
function stagioneDopo(a: Voce, catena: Catena): Voce | undefined {
  const visti = new Set(a.seguiti)
  for (const id of visti) {
    const s = catena.get(id)
    if (!s) continue
    if (SERIALI.has(s.formato ?? '')) return s
    s.seguiti.forEach((x) => visti.add(x))
  }
}

/**
 * Da dove comincia un gruppo con numerazione unica su più stagioni: con 12 episodi nella prima parte, il file 13 è il primo della seconda.
 * null se non serve, o se non si sa quanti episodi vengono prima.
 */
function inizioContinuo(validi: number[], primo: AnimeNoto, catena: Catena): { voce: Voce; scarto: number } | null {
  if (primo.episodi === null || validi.at(-1)! <= primo.episodi) return null
  let scarto = 0
  const visti = new Set([primo.anilistId])
  for (let v: Voce = primo; ;) {
    const prima = [...catena.values()].find((x) => !visti.has(x.anilistId) && SERIALI.has(x.formato ?? '') && stagioneDopo(x, catena)?.anilistId === v.anilistId)
    if (!prima) break
    if (prima.episodi === null) return null
    visti.add(prima.anilistId)
    scarto += prima.episodi
    v = prima
  }
  if (!scarto && primo.continua) return null
  let voce: Voce = primo
  while (voce.episodi !== null && validi[0] > scarto + voce.episodi) {
    const dopo = stagioneDopo(voce, catena)
    if (!dopo || visti.has(dopo.anilistId)) return null
    visti.add(dopo.anilistId)
    scarto += voce.episodi
    voce = dopo
  }
  return scarto && validi[0] > scarto && voce.id !== null ? { voce, scarto } : null
}

const restano = (episodi: number[], parti: Pick<Parte, 'da' | 'a'>[]) => episodi.filter((e) => e > 0 && !parti.some((p) => e >= p.da && e <= p.a)).length

/**
 * Assegna gli episodi di un gruppo a un anime e, se ne restano, ai suoi seguiti:
 * AniList divide in più voci stagioni che nelle cartelle hanno una numerazione unica.
 */
export function distribuisci(g: Pick<Gruppo, 'episodi' | 'stagione' | 'singoli'>, primo: AnimeNoto, catena: Catena): { parti: Parte[]; mancanti: Mancante[]; avanzi: number } {
  const validi = g.episodi.filter((e) => e > 0)
  if (!validi.length) return { parti: [{ da: 0, a: 0, animeId: primo.id, scarto: 0 }], mancanti: [], avanzi: 0 }
  const ultimo = validi.at(-1)!
  const continuo = inizioContinuo(validi, primo, catena)
  // Numerazione che prosegue da una stagione che non conosciamo: il primo file è il primo episodio.
  let scarto = continuo ? continuo.scarto : primo.episodi !== null && validi[0] > primo.episodi ? validi[0] - 1 : 0
  // Se il file prima è già collegato da solo a questo anime, si continua da lì: 08 è l'episodio 1, quindi 09 è il 2.
  const vicino = scarto && !continuo ? g.singoli?.findLast((s) => s.animeId === primo.id && s.numero < validi[0]) : undefined
  if (vicino && validi[0] - (vicino.numero - vicino.episodio) <= primo.episodi!) scarto = vicino.numero - vicino.episodio
  const parti: Parte[] = []
  const mancanti: Mancante[] = []
  const visti = new Set<number>()
  let a: Voce | undefined = continuo?.voce ?? primo
  while (a && !visti.has(a.anilistId)) {
    visti.add(a.anilistId)
    const fine = a.episodi === null ? ultimo : Math.min(ultimo, scarto + a.episodi)
    // Uno o due file in più sono di solito speciali, non l'inizio della stagione dopo.
    if (parti.length && a.stagione !== g.stagione && a.episodi !== null && fine - scarto < a.episodi / 2) break
    if (a.id === null) {
      if (validi.some((e) => e > scarto && e <= fine)) mancanti.push({ da: scarto + 1, a: fine, anilistId: a.anilistId, titolo: a.titolo })
    } else parti.push({ da: parti.length ? scarto + 1 : scarto && scarto + 1, a: fine, animeId: a.id, scarto })
    if (a.episodi === null || fine >= ultimo) break
    scarto += a.episodi
    a = stagioneDopo(a, catena)
  }
  return { parti, mancanti, avanzi: restano(validi, parti) }
}

/** L'ultima parte resta aperta: i prossimi episodi scaricati si aggiungono da soli. */
const aperte = (parti: Parte[], perId: Map<number, AnimeNoto>) =>
  parti.map((p, i) => ({ ...p, a: i < parti.length - 1 ? p.a : Math.max(p.a, p.scarto + (perId.get(p.animeId)!.episodi ?? 99999)) }))

/** Un abbinamento confermato si può ricalcolare solo se il risultato contiene già tutto ciò che c'era. */
const contiene = (nuove: Parte[], vecchie: Parte[]) => vecchie.every((v) => nuove.some((n) => n.animeId === v.animeId && n.scarto === v.scarto))

const PARTI = 'SELECT gruppo, da, a, anime_id AS animeId, scarto FROM abbinamento'
const salvaParti = (db: DB, gruppo: string, parti: Parte[]) => {
  db.prepare('DELETE FROM abbinamento WHERE gruppo = ?').run(gruppo)
  const ins = db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,?,?,?,?)')
  for (const p of parti) ins.run(gruppo, p.da, p.a, p.animeId, p.scarto)
}

/** La serie copre tutti i file? Se no è probabile che sia quella sbagliata, e non si completa né si suggerisce nulla. */
const spiega = (episodi: number[], d: { parti: Parte[]; mancanti: Mancante[] }) => !restano(episodi, [...d.parti, ...d.mancanti])

/** Dà alle stagioni aggiunte dopo la conferma gli episodi rimasti fuori. Non toglie e non sposta mai nulla. */
export function completaAbbinamenti(db: DB) {
  const anime = leggiAnime(db)
  const perId = new Map(anime.map((a) => [a.id, a]))
  const catena = leggiCatena(db, anime)
  const fatti = new Map<string, Parte[]>()
  for (const r of db.prepare(`${PARTI} WHERE anime_id IN (SELECT id FROM anime WHERE tipo = 'anime') ORDER BY da`).all() as unknown as (Parte & { gruppo: string })[]) {
    fatti.set(r.gruppo, [...(fatti.get(r.gruppo) ?? []), r])
  }
  transazione(db, () => {
    for (const g of leggiGruppi(db)) {
      const vecchie = fatti.get(g.id)
      if (!vecchie || !restano(g.episodi, vecchie)) continue
      const d = distribuisci(g, perId.get(vecchie[0].animeId)!, catena)
      const { parti } = d
      if (spiega(g.episodi, d) && parti.length > vecchie.length && contiene(parti, vecchie)) salvaParti(db, g.id, aperte(parti, perId))
    }
  })
}

function proponi(g: Gruppo, cartelle: string[], anime: AnimeNoto[], catena: Catena) {
  const nomi = [...new Set(cartelle.flatMap((c) => nomiPossibili(g.nome, c)))].map((n) => impronta(dividiTitolo(n).base))
  const film = !g.episodi.length
  const adatti = anime.filter((a) => {
    if (film) return a.formato === 'MOVIE' || a.episodi === 1
    if (g.extra) return !['TV', 'TV_SHORT'].includes(a.formato ?? '')
    return a.formato !== 'MOVIE' && a.formato !== 'MUSIC'
  })
  let voti = adatti.map((a) => ({ a, voto: Math.max(...nomi.flatMap((n) => a.basi.map((b) => somiglianza(n, b)))) }))
    .filter((x) => x.voto >= 0.75)
  const giusti = voti.filter((x) => x.a.stagione === g.stagione && x.a.parte === 1)
  // Nessuna voce per quella stagione: va bene una serie unica che contenga quel numero di episodio.
  const unica = !giusti.length && g.stagione > 1
  voti = giusti.length ? giusti
    : voti.filter((x) => x.a.stagione === 1 && x.a.parte === 1 && (x.a.episodi === null || (g.episodi[0] ?? 0) > 13 && x.a.episodi >= g.episodi.at(-1)!))
  voti.sort((x, y) => y.voto - x.voto || Number(SERIALI.has(y.a.formato ?? '')) - Number(SERIALI.has(x.a.formato ?? '')))
  const [primo, secondo] = voti
  if (!primo) return null
  const d = distribuisci(g, primo.a, catena)
  // "Orphen Revenge" comincia come "Orphen" ma può essere un'altra serie: va controllato.
  const file = impronta(dividiTitolo(g.nome).base).testo
  const intera = impronta(dividiTitolo(g.cartella).base).testo
  const testi = primo.a.basi.map((b) => b.testo)
  const ambiguo = !testi.includes(file) && !testi.includes(intera) && testi.some((t) => file.startsWith(t))
  const sicuro = primo.voto >= 0.95 && !ambiguo && !unica && !g.extra && d.avanzi === 0 && d.parti[0].scarto === 0 && !(secondo && secondo.voto >= 0.95)
  return { ...d, sicuro }
}

/** Solo il primo e l'ultimo episodio: i buchi si elencano a parte. */
export const estremi = (ep: number[]) => (ep.length ? ep[0] === ep.at(-1) ? String(ep[0]) : `${ep[0]}-${ep.at(-1)}` : '')
/** Numeri che mancano da `da` all'ultimo episodio presente. */
const buchi = (da: number, ultimo: number, presenti: Set<number>) =>
  Array.from({ length: Math.max(0, ultimo - da + 1) }, (_, i) => da + i).filter((e) => !presenti.has(e))

/** Testo compatto degli episodi: 1-12, 14. */
export function intervalli(ep: number[]): string {
  const t: string[] = []
  for (let i = 0; i < ep.length; i++) {
    const da = ep[i]
    while (ep[i + 1] === ep[i] + 1) i++
    t.push(da === ep[i] ? String(da) : `${da}-${ep[i]}`)
  }
  return t.join(', ')
}

export function leggiArchivio(db: DB, percorsi: Radici) {
  const anime = leggiAnime(db)
  const perId = new Map(anime.map((a) => [a.id, a]))
  const catena = leggiCatena(db, anime)
  const fatti = new Map<string, (Parte | null)[]>()
  for (const r of db.prepare(`${PARTI} ORDER BY da`).all() as
    unknown as (Parte & { gruppo: string; animeId: number | null })[]) {
    fatti.set(r.gruppo, [...(fatti.get(r.gruppo) ?? []), r.animeId === null ? null : r as Parte])
  }
  const tutti = leggiGruppi(db)
  const collegati = new Map<number, Set<number>>()
  for (const f of righeAbbinate(db)) collegati.set(f.animeId, (collegati.get(f.animeId) ?? new Set()).add(f.episodio))
  // "LasTame2" sciolto si riconosce dalla cartella in cui si trova "LasTame".
  const cartelle = new Map<string, Set<string>>()
  for (const g of tutti) cartelle.set(canonico(g.nome), (cartelle.get(canonico(g.nome)) ?? new Set()).add(g.cartella))
  const gruppi = tutti.map((g) => {
    const fatto = fatti.get(g.id)
    const ignorato = fatto?.[0] === null
    const p = fatto ? null : proponi(g, [g.cartella, ...cartelle.get(canonico(g.nome))!], anime, catena)
    const parti = ignorato ? [] : ((fatto as Parte[] | undefined) ?? p?.parti ?? [])
    const avanzi = p?.avanzi ?? (parti.length ? restano(g.episodi, parti) : 0)
    const r = p ?? (avanzi ? distribuisci(g, perId.get(parti[0].animeId)!, catena) : null)
    return {
      id: g.id, luogo: g.luogo, nome: g.nome, cartella: g.cartella, stagione: g.stagione, extra: g.extra, file: g.file,
      episodi: estremi(g.episodi),
      // Un numero assente in questo gruppo può stare in un altro gruppo dello stesso anime.
      assenti: g.extra ? '' : intervalli(buchi(g.episodi[0], g.episodi.at(-1)!, new Set(g.episodi)).filter((e) => {
        const x = fatto && parti.find((x) => e >= x.da && e <= x.a)
        return !x || !collegati.get(x.animeId)?.has(e - x.scarto)
      })),
      stato: ignorato ? 'ignorato' as const : fatto ? 'confermato' as const : p ? 'proposto' as const : 'senza' as const,
      sicuro: p?.sicuro ?? false,
      avanzi,
      mancanti: avanzi && r && spiega(g.episodi, r) && contiene(r.parti, parti) ? r.mancanti : [],
      parti: parti.map((x) => ({ ...x, titolo: perId.get(x.animeId)!.titolo, copertina: perId.get(x.animeId)!.copertina })),
    }
  })
  const stato = new Map((db.prepare('SELECT * FROM scansione').all() as { luogo: Luogo; letta_il: number | null; errore: string | null }[])
    .map((s) => [s.luogo, s]))
  return {
    radici: (Object.keys(percorsi) as Luogo[]).map((l) => ({
      luogo: l, percorso: percorsi[l], letta_il: stato.get(l)?.letta_il ?? null, errore: stato.get(l)?.errore ?? null,
    })),
    gruppi,
    speciali: proponiSpeciali(db, anime),
  }
}

/**
 * Film e OAV della lista ancora senza file, riconosciuti dal sottotitolo nel nome di un singolo file:
 * spesso stanno nella cartella della stagione prima o dopo.
 */
function proponiSpeciali(db: DB, anime: AnimeNoto[]) {
  const conFile = new Set((db.prepare('SELECT DISTINCT anime_id AS id FROM collegamento').all() as { id: number }[]).map((x) => x.id))
  const file = (db.prepare(`SELECT id, luogo, percorso, extra = 0 AND episodio > 0 AND EXISTS (SELECT 1 FROM abbinamento b WHERE b.gruppo = f.gruppo) AS normale FROM file f
    WHERE substr(f.percorso, 1, 1) <> '@' AND NOT EXISTS (SELECT 1 FROM file_singolo s WHERE s.luogo = f.luogo AND s.percorso = f.percorso)`).all() as { id: number; luogo: Luogo; percorso: string; normale: number | null }[])
    .map((f) => ({ ...f, testo: canonico(basename(f.percorso)) }))
  return anime.filter((a) => !conFile.has(a.id) && ['MOVIE', 'OVA', 'ONA', 'SPECIAL'].includes(a.formato ?? '')).flatMap((a) => {
    const chiavi = [...new Set(a.titoli.map((t) => canonico(t.split(/:\s|\s[-–~]\s?/).at(-1)!)))].filter((k) => k.length >= 10)
    const trovati = file.filter((f) => chiavi.some((k) => f.testo.includes(k)))
    // Un sottotitolo presente in molti file è il nome della serie, non quello dello speciale.
    if (trovati.length > 3) return []
    // All'inizio del file c'è il nome della serie, che da solo non basta; un episodio normale già collegato non è uno speciale.
    return trovati.filter((f) => !f.normale && chiavi.some((k) => f.testo.indexOf(k) > 0)).map((f) => ({ file: f.id, nome: basename(f.percorso), luogo: f.luogo, dove: dirname(f.percorso), animeId: a.id, titolo: a.titolo }))
  })
}

/** Conferma gli abbinamenti; `animeId` null significa "ignora questi file". */
export function abbina(db: DB, scelte: { gruppo: string; animeId: number | null }[]) {
  const anime = leggiAnime(db)
  const perId = new Map(anime.map((a) => [a.id, a]))
  const catena = leggiCatena(db, anime)
  const gruppi = new Map(leggiGruppi(db).map((g) => [g.id, g]))
  transazione(db, () => {
    for (const s of scelte) {
      const g = gruppi.get(s.gruppo)
      if (!g) throw new ErroreDati('Questi file non ci sono più: ripeti la scansione', 404)
      if (s.animeId === null) {
        salvaParti(db, s.gruppo, [])
        db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) VALUES (?,0,0,NULL,0)').run(s.gruppo)
        continue
      }
      const a = perId.get(s.animeId)
      if (!a) throw new ErroreDati('Anime non trovato', 404)
      salvaParti(db, s.gruppo, aperte(distribuisci(g, a, catena).parti, perId))
    }
  })
}

export function annullaAbbinamento(db: DB, gruppo: string) {
  db.prepare('DELETE FROM abbinamento WHERE gruppo = ?').run(gruppo)
}

// ---------- File singoli ----------

/** Cerca le parole nel percorso di tutti i file e dice a cosa è collegato ciascuno. */
export function cercaFile(db: DB, testo: string) {
  const semplice = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const parole = semplice(testo).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (!parole.length) return { totale: 0, file: [] }
  const trovati = (db.prepare(`SELECT f.id, f.luogo, f.percorso, f.extra OR COALESCE(f.episodio, 0) = 0 AS speciale, c.anime_id AS animeId, c.episodio, c.singolo, ${TITOLO} AS titolo
    FROM file f LEFT JOIN collegamento_tutti c ON c.file_id = f.id LEFT JOIN anime a ON a.id = c.anime_id WHERE f.percorso NOT LIKE '%.iso' ORDER BY speciale DESC, f.percorso`).all() as
    { id: number; luogo: Luogo; percorso: string; animeId: number | null; episodio: number | null; singolo: number | null; titolo: string | null }[])
    .filter((f) => { const p = semplice(f.percorso); return parole.every((x) => p.includes(x)) })
  return {
    totale: trovati.length,
    file: trovati.slice(0, 30).map((f) => ({
      id: f.id, luogo: f.luogo, nome: basename(f.percorso), dove: dirname(f.percorso).replace(/^@/, ''),
      collegato: f.animeId === null ? null : { animeId: f.animeId, titolo: f.titolo!, episodio: f.episodio!, singolo: Boolean(f.singolo) },
    })),
  }
}

/** Collega un file solo, togliendolo dal suo gruppo; `animeId` null = torna con il gruppo. Restituisce l'episodio assegnato. */
export function collegaFile(db: DB, id: number, o: { animeId: number | null; episodio: number | null }): number | null {
  const f = db.prepare('SELECT luogo, percorso, episodio FROM file WHERE id = ?').get(id) as { luogo: Luogo; percorso: string; episodio: number | null } | undefined
  if (!f) throw new ErroreDati('File non trovato: ripeti la scansione', 404)
  if (o.animeId === null) {
    db.prepare('DELETE FROM file_singolo WHERE luogo = ? AND percorso = ?').run(f.luogo, f.percorso)
    return null
  }
  const a = db.prepare('SELECT episodi FROM anime WHERE id = ?').get(o.animeId) as { episodi: number | null } | undefined
  if (!a) throw new ErroreDati('Anime non trovato', 404)
  const max = a.episodi ?? Infinity
  if (o.episodio !== null && o.episodio > max) throw new ErroreDati(`Questo anime ha ${a.episodi === 1 ? 'un solo episodio' : `${a.episodi} episodi`}`)
  let ep = o.episodio ?? 1
  if (o.episodio === null && max > 1) {
    const presi = new Set(righeAbbinate(db, o.animeId).filter((x) => x.id !== id).map((x) => x.episodio))
    if (f.episodio && f.episodio <= max && !presi.has(f.episodio)) ep = f.episodio
    else while (presi.has(ep)) ep++
    if (ep > max) throw new ErroreDati('Tutti gli episodi di questo anime hanno già un file: indica tu il numero')
  }
  db.prepare(`INSERT INTO file_singolo (luogo, percorso, anime_id, episodio) VALUES (?,?,?,?)
    ON CONFLICT(luogo, percorso) DO UPDATE SET anime_id=excluded.anime_id, episodio=excluded.episodio`).run(f.luogo, f.percorso, o.animeId, ep)
  return ep
}

// ---------- File di un anime ----------

export interface FileAnime { id: number; animeId: number; luogo: Luogo; percorso: string; episodio: number; singolo: number
  /** Primo e ultimo episodio contenuti nel file: diversi se ne contiene più di uno. */
  da: number; fino: number }

/** Una riga per ogni episodio: un file con più episodi compare una volta per ciascuno. */
function righeAbbinate(db: DB, animeId?: number): FileAnime[] {
  const righe = db.prepare(`SELECT f.id, f.luogo, f.percorso, c.anime_id AS animeId, c.episodio, c.singolo, c.episodio AS da, c.fino
    FROM collegamento c JOIN file f ON f.id = c.file_id ${animeId === undefined ? '' : 'WHERE c.anime_id = ?'} ORDER BY c.episodio, f.luogo DESC, f.percorso`)
    .all(...(animeId === undefined ? [] : [animeId])) as unknown as FileAnime[]
  if (righe.every((f) => f.fino <= f.da)) return righe
  return righe.flatMap((f) => (f.fino <= f.da ? [f] : Array.from({ length: f.fino - f.da + 1 }, (_, i) => ({ ...f, episodio: f.da + i })))).sort((a, b) => a.episodio - b.episodio)
}

/** File abbinati, uno per episodio e luogo: a parità di episodio vince la qualità più alta indicata nel nome. */
export function fileAbbinati(db: DB, animeId?: number, righe = righeAbbinate(db, animeId)): FileAnime[] {
  const qualita = (p: string) => (/\b(fhd|full hd|1080p)\b/i.test(p.replace(/_/g, ' ')) ? 2 : /\b(hd|720p)\b/i.test(p.replace(/_/g, ' ')) ? 1 : 0)
  const migliori = new Map<string, FileAnime>()
  for (const r of righe) {
    const k = `${r.animeId}|${r.luogo}|${r.episodio}`
    const altro = migliori.get(k)
    if (!altro || qualita(r.percorso) > qualita(altro.percorso)) migliori.set(k, r)
  }
  return [...migliori.values()]
}

/** Episodi che non ci sono in nessun luogo, segnati dove sta il grosso della serie. Se è finita si guarda fino all'ultimo episodio. */
function mancantiDi(file: FileAnime[], anime: { episodi: number | null; stato_uscita: string | null }, suDisco?: Set<number>): { luogo: Luogo; episodi: number[] } | null {
  if (!file.length) return null
  const presenti = new Set([...file.map((f) => f.episodio), ...suDisco ?? []])
  const mancano = buchi(1, Math.max(anime.stato_uscita === 'FINISHED' ? anime.episodi ?? 0 : 0, ...presenti), presenti)
  const sulNas = file.filter((f) => f.luogo === 'archivio').length
  return { luogo: sulNas * 2 >= file.length ? 'archivio' : 'locale', episodi: mancano }
}

/** Aggiunge alla lista dove si trova ogni anime e il file del prossimo episodio da vedere. */
export function conFile<V extends { anime_id: number; stato: string; episodio: number; anime: { episodi: number | null; stato_uscita: string | null; stagioni?: Stagione[] | null } }>(db: DB, visioni: V[]) {
  const perAnime = new Map<number, FileAnime[]>()
  for (const f of fileAbbinati(db)) {
    const l = perAnime.get(f.animeId)
    if (l) l.push(f)
    else perAnime.set(f.animeId, [f])
  }
  const dischi = episodiSuDisco(db, new Map(visioni.flatMap((v) => (v.anime.stagioni ? [[v.anime_id, v.anime.stagioni]] : []))))
  return visioni.map((v) => {
    const file = perAnime.get(v.anime_id) ?? []
    const suoi = v.stato === 'completato' ? [] : file.filter((f) => f.episodio === v.episodio + 1)
    const p = suoi[0]
    const m = v.anime.stato_uscita === 'FINISHED' ? mancantiDi(file, v.anime, dischi.get(v.anime_id)) : null
    return { ...v, luoghi: [...new Set(file.map((f) => f.luogo))], mancano: m?.episodi.length ? { luogo: m.luogo, quanti: m.episodi.length, episodi: v.anime.stagioni ? elencaEpisodi(v.anime.stagioni, m.episodi) : intervalli(m.episodi) } : null,
      prossimo: p ? { id: p.id, luogo: p.luogo, fino: p.fino, nas: suoi.find((f) => f.luogo === 'archivio')?.id ?? null } : null }
  })
}

export function fileDi(db: DB, animeId: number, scrivibili: string[] = []) {
  const tutti = righeAbbinate(db, animeId)
  const file = fileAbbinati(db, animeId, tutti)
  const stagioni = leggiStagioni(db, animeId)
  const sue = stagioni.get(animeId)
  const scrivi = (ep: number[]) => (sue ? elencaEpisodi(sue, ep) : intervalli(ep))
  const suoiEstremi = (ep: number[]) => { const [a, b] = [Math.min(...ep), Math.max(...ep)]; return !sue || !ep.length ? estremi(ep) : a === b ? sigla(sue, a) : `${sigla(sue, a)}-${sigla(sue, b)}` }
  const luoghi = [...new Set(file.map((f) => f.luogo))].map((luogo) => {
    const suoi = tutti.filter((f) => f.luogo === luogo)
    const perCartella = new Map<string, FileAnime[]>()
    // Cartelle anche con soli doppioni: One Piece in HD e in Full HD.
    for (const f of suoi) perCartella.set(dirname(f.percorso), [...(perCartella.get(dirname(f.percorso)) ?? []), f])
    const pezzi = [...perCartella.keys()].map((c) => c.split(sep))
    let comune = 0
    while (pezzi.every((p) => p.length > comune + 1 && p[comune] === pezzi[0][comune])) comune++
    return {
      luogo, episodi: suoiEstremi(file.filter((f) => f.luogo === luogo).map((f) => f.episodio)), primo: suoi[0].id, mancano: [] as number[],
      // Già in ordine di episodio, perché lo sono le righe.
      cartelle: perCartella.size < 2 ? [] : [...perCartella].map(([c, f]) => ({
        nome: c === '.' ? 'Cartella principale' : basename(c).replace(/^@/, ''), dentro: c.split(sep).slice(comune, -1).join(' › ').replace(/^@/, ''),
        episodi: scrivi([...new Set(f.map((x) => x.episodio))]), primo: f[0].id,
      })),
    }
  })
  const m = mancantiDi(file, db.prepare('SELECT episodi, stato_uscita FROM anime WHERE id = ?').get(animeId) as { episodi: number | null; stato_uscita: string | null }, episodiSuDisco(db, stagioni, animeId).get(animeId))
  if (m) luoghi.find((l) => l.luogo === m.luogo)!.mancano = m.episodi
  return {
    file: file.map(({ id, luogo, episodio, da, fino, percorso }) => ({ id, luogo, episodio, da, fino, nome: basename(percorso) })),
    riepiloghi: (specialiDi(db, animeId).get(animeId) ?? []).map(({ chiave, dopo, stagione, titolo, file: f }) => {
      const nas = f.find((x) => x.luogo === 'archivio'), primo = f.find((x) => x.luogo === 'locale') ?? nas!
      return { id: primo.id, luogo: primo.luogo, nas: nas?.id ?? null, web: nas?.web ?? false, episodio: dopo, stagione, chiave, nome: primo.nome, titolo }
    }),
    singoli: tutti.filter((f) => f.singolo && f.episodio === f.da).map((f) => ({ id: f.id, nome: basename(f.percorso), episodio: f.episodio })),
    luoghi: luoghi.map((l) => ({ ...l, assenti: scrivi(l.mancano) })),
    // Più file per lo stesso episodio nello stesso posto: qualità o lingue diverse.
    versioni: tutti.filter((f) => tutti.some((x) => x.id !== f.id && x.luogo === f.luogo && x.episodio === f.episodio))
      .map(({ id, luogo, episodio, percorso }) => ({ id, luogo, episodio, nome: basename(percorso), dove: dirname(percorso).replace(/^@/, '') })),
    dischi: dischiDi(db, animeId).map((d) => ({ stagione: d.stagione, nome: basename(d.percorso) })),
    /** Film e serie in una cartella aggiuntiva che l'utente ha reso modificabile. */
    rinominaVideo: tutti.some((f) => f.percorso.startsWith('@') && scrivibili.includes(nomeAltra(f.percorso)))
      && !db.prepare("SELECT 1 FROM anime WHERE id = ? AND tipo = 'amatoriale'").get(animeId),
    /** Tutti i file sono nelle cartelle aggiuntive: non si spostano. */
    soloLettura: tutti.length > 0 && tutti.every((f) => f.percorso.startsWith('@')),
  }
}

// ---------- Apertura ----------

/** Apre solo file trovati dalla scansione: dal browser arriva un id, mai un percorso. */
export async function apriFile(db: DB, disco: Disco, id: number, come: 'video' | 'cartella', segui?: Segui): Promise<boolean> {
  const f = db.prepare('SELECT luogo, percorso FROM file WHERE id = ?').get(id) as { luogo: Luogo; percorso: string } | undefined
  if (!f) throw new ErroreDati('File non trovato: ripeti la scansione', 404)
  try {
    return await disco.apri(f.luogo, f.percorso, come, segui)
  } catch (e) {
    const nuovo = await ritrova(db, disco, f.luogo, f.percorso)
    if (!nuovo) throw e
    return disco.apri(f.luogo, nuovo, come, segui)
  }
}

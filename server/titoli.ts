import { transazione, type DB } from './db.ts'
import { salvaMedia, type CercaPerId } from './anilist.ts'
import { canonico, dividiTitolo } from './nomi.ts'

/** Titolo da mostrare, per le query in cui `a` è la tabella anime: italiano, poi inglese, poi romaji. */
export const TITOLO = `COALESCE((SELECT COALESCE(t.scelto, t.titolo) FROM titolo_italiano t WHERE t.anime_id = a.id),
  CASE WHEN a.tipo <> 'anime' THEN a.titolo END, a.titolo_inglese, a.titolo_romaji, a.titolo)`

export interface Voce {
  id: number
  inglese: string | null
  romaji: string | null
  formato: string | null
  anno: number | null
  /** Ha una serie precedente o principale: il titolo generale della saga non basta a distinguerla. */
  derivata: boolean
  sinonimi: string[]
}
/** Pagina inglese di Wikipedia e titolo di quella italiana collegata. */
export interface Pagina { titolo: string; italiano: string; descrizione: string }
export type CercaPagine = (titoli: string[]) => Promise<Map<string, Pagina>>

const attendi = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const cercaPagine: CercaPagine = async (titoli) => {
  const trovate = new Map<string, Pagina>()
  for (let i = 0, tentativi = 0; i < titoli.length;) {
    const lotto = titoli.slice(i, i + 50)
    const r = await fetch('https://en.wikipedia.org/w/api.php', {
      method: 'POST',
      headers: { 'User-Agent': 'anime-list-manager/1.0 (uso personale)' },
      body: new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', prop: 'langlinks|description', lllang: 'it', lllimit: 'max',
        redirects: '1', titles: lotto.join('|'),
      }),
      signal: AbortSignal.timeout(30_000),
    })
    if (r.status === 429 && tentativi++ < 5) {
      await attendi((Number(r.headers.get('retry-after')) || 60) * 1000 + 1000)
      continue
    }
    if (!r.ok) throw new Error(`Wikipedia non ha risposto correttamente (${r.status})`)
    const { query } = await r.json() as {
      query: {
        normalized?: { from: string; to: string }[]
        redirects?: { from: string; to: string }[]
        pages: { title: string; description?: string; langlinks?: { title: string }[] }[]
      }
    }
    const vai = new Map([...(query.normalized ?? []), ...(query.redirects ?? [])].map((x) => [x.from, x.to]))
    const pagine = new Map(query.pages.map((p) => [p.title, p]))
    for (const t of lotto) {
      let nome = t
      for (let k = 0; k < 4 && vai.has(nome); k++) nome = vai.get(nome)!
      const p = pagine.get(nome)
      if (p?.langlinks?.[0]) trovate.set(t, { titolo: p.title, italiano: p.langlinks[0].title, descrizione: p.description ?? '' })
    }
    i += 50
    tentativi = 0
    if (i < titoli.length) await attendi(2000)
  }
  return trovate
}

/** Titoli da cercare su Wikipedia, dal più preciso al più generico. */
export function daCercare(v: Voce): string[] {
  const nomi = [v.inglese, v.romaji].filter((t) => t !== null).flatMap((t) => [t, dividiTitolo(t).base])
  return [...new Set([...nomi, ...nomi.map((t) => `${t} (manga)`)])].filter((t) => t.length > 1 && !/[|#<>[\]{}\n]/.test(t))
}

const ITALIANO = /(?<![\p{L}])(?:il|di|della|dello|degli|delle|dei|gli|nel|nella|sono|una|alla|tra|fiore|vita)(?![\p{L}])|(?<![\p{L}])(?:dell|nell|all|dall|sull|l)['’]/iu
const ALTRE = /(?<![\p{L}])(?:the|of|and|to|el|los|las|en|les|des|du|de|et|est|dans|yang|seorang|dan|dunia|uma|um|dos|das|no|wo|ni|ga|wa)(?![\p{L}])|[ñãõçœßżłęąśćăâîșțêûøáíóúýőё¿¡]/iu

/** AniList non indica la lingua dei sinonimi: si tengono solo quelli chiaramente italiani. */
export const sembraItaliano = (t: string) => ITALIANO.test(t) && !ALTRE.test(t) && !/[^\p{Script=Latin}\p{N}\p{P}\p{Z}\p{S}]/u.test(t)

const forma = (t: string) => canonico(t.replace(/×/g, 'x').replace(/ψ/gi, 'psi'))

/** Aggiunge al titolo generale della serie il numero della stagione e della parte. */
export function conNumero(t: string, ...titoli: (string | null)[]): string {
  const divisi = titoli.filter((x) => x !== null).map(dividiTitolo)
  const stagione = Math.max(1, ...divisi.map((d) => d.stagione))
  const parte = Math.max(1, ...divisi.map((d) => d.parte))
  return t + (stagione > 1 && dividiTitolo(t).stagione === 1 ? ` ${stagione}` : '') + (parte > 1 ? `, parte ${parte}` : '')
}

/** Titolo italiano, oppure null se non si conosce o se coincide con quello inglese o romaji. */
export function scegliItaliano(v: Voce, pagine: Map<string, Pagina>): string | null {
  const divisi = [v.inglese, v.romaji].filter((t) => t !== null).map(dividiTitolo)
  const stagione = Math.max(1, ...divisi.map((d) => d.stagione))
  const parte = Math.max(1, ...divisi.map((d) => d.parte))
  const noti = new Set([v.inglese, v.romaji, ...divisi.map((d) => d.base)].filter((t) => t !== null).map(forma))
  const completa = (t: string) => conNumero(t, v.inglese, v.romaji)

  for (const nome of daCercare(v)) {
    const p = pagine.get(nome)
    if (!p) continue
    const film = /\bfilm\b/i.test(p.descrizione)
    if (!/japanese|chinese|korean|anime|manga|light novel|webtoon/i.test(p.descrizione) || /video game/i.test(p.descrizione)) continue
    if (/^Episodi di|\(disambigua\)/.test(p.italiano)) continue
    // La pagina di un film vale solo per quel film, e quella della saga non vale per film e seguiti con un titolo proprio.
    const anno = Number(/\b(19|20)\d\d\b/.exec(p.descrizione)?.[0])
    if (film && (v.formato !== 'MOVIE' || (anno && v.anno && Math.abs(anno - v.anno) > 1))) continue
    if (v.derivata && stagione === 1 && parte === 1 && !film && forma(p.titolo) !== forma(nome)) continue
    const t = p.italiano.replace(/\s*\([^)]*\)$/, '')
    return noti.has(forma(t)) ? null : completa(t)
  }
  const s = v.sinonimi.map((t) => t.trim()).find(sembraItaliano)
  return s && !noti.has(forma(s)) ? completa(s) : null
}

const GIORNO = 86_400_000
let inCorso: Promise<void> | null = null
/** Cerca i titoli italiani mancanti; quelli non trovati si riprovano dopo un mese. */
export function cercaTitoli(db: DB, cerca: CercaPerId, pagine: CercaPagine = cercaPagine): Promise<void> {
  // Se arriva un anime nuovo mentre la ricerca è in corso, si riparte alla fine.
  inCorso = (inCorso ?? Promise.resolve()).catch(() => {}).then(() => cercaMancanti(db, cerca, pagine))
  return inCorso
}

async function cercaMancanti(db: DB, cerca: CercaPerId, pagine: CercaPagine) {
  const righe = db.prepare(`SELECT a.anilist_id FROM (SELECT * FROM anime WHERE tipo = 'anime') a LEFT JOIN titolo_italiano t ON t.anime_id = a.id
    WHERE t.anime_id IS NULL OR (t.titolo IS NULL AND t.cercato_il < ?)`).all(Date.now() - 30 * GIORNO) as { anilist_id: number }[]
  // A blocchi: se la rete cade, ciò che è già stato trovato resta salvato.
  for (let i = 0; i < righe.length; i += 100) {
    const media = await cerca('id_in', righe.slice(i, i + 100).map((r) => r.anilist_id))
    const voci = media.map((m): Voce => ({
      id: m.id, inglese: m.title.english, romaji: m.title.romaji, formato: m.format, anno: m.seasonYear, sinonimi: m.synonyms ?? [],
      derivata: (m.relations?.edges ?? []).some((e) => e.node.type === 'ANIME' && ['PREQUEL', 'PARENT'].includes(e.relationType)),
    }))
    const trovate = await pagine([...new Set(voci.flatMap(daCercare))])
    transazione(db, () => {
      for (const [k, m] of media.entries()) {
        // L'anime può essere stato eliminato durante la ricerca: non va ricreato.
        if (!db.prepare('SELECT 1 FROM anime WHERE anilist_id = ?').get(m.id)) continue
        db.prepare(`INSERT INTO titolo_italiano (anime_id, titolo, cercato_il) VALUES (?,?,?)
          ON CONFLICT(anime_id) DO UPDATE SET titolo=COALESCE(excluded.titolo, titolo), cercato_il=excluded.cercato_il`)
          .run(salvaMedia(db, m), scegliItaliano(voci[k], trovate), Date.now())
      }
    })
  }
}

/** Titolo scritto a mano; vuoto = torna a quello automatico. */
export function impostaTitolo(db: DB, animeId: number, titolo: string) {
  db.prepare('INSERT INTO titolo_italiano (anime_id, scelto) VALUES (?,?) ON CONFLICT(anime_id) DO UPDATE SET scelto=excluded.scelto')
    .run(animeId, titolo.trim() || null)
}

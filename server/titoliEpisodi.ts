import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { dividiTitolo } from './nomi.ts'
import { serieDi } from './serie.ts'

/*
 * Titoli italiani degli episodi incollati dall'utente, di solito dalla tabella di AnimeClick.
 * Il sito è protetto dalle letture automatiche: la pagina la apre l'utente, qui arriva solo il testo copiato.
 */

export interface RigaEpisodio { stagione: number; numero: number; titolo: string }

const generico = (t: string) => /^(episodio|ep\.?)?\s*\d*$/i.test(t)

export function leggiTitoli(testo: string): RigaEpisodio[] {
  const t = testo.replace(/\u00a0/g, ' ').replace(/\r/g, '')
  // AnimeClick: "Ep. 01", "S3 Ep. 57", poi il titolo nella cella seguente. Gli speciali ("Ep. 0SP21") fanno solo da confine.
  const segni = [...t.matchAll(/(?:^|(?<=[\n\t]))[ ]*(?:S(\d+)\s+)?Ep\.\s*(\w+)[ ]*(?=[\t\n])/g)]
  if (segni.length) {
    return segni.flatMap((m, i) => {
      const titolo = t.slice(m.index + m[0].length, segni[i + 1]?.index).split(/[\t\n]/).map((x) => x.trim()).find(Boolean) ?? ''
      // Senza titolo, la cella seguente è la durata: 23'.
      return /^\d+$/.test(m[2]) && !generico(titolo) && !/^\d+\s*['’′]/.test(titolo)
        ? [{ stagione: Number(m[1] ?? 1), numero: Number(m[2]), titolo: titolo.replace(/\s+/g, ' ') }] : []
    })
  }
  // Elenco semplice: "1. Titolo", "01 - Titolo", "Episodio 1: Titolo".
  return t.split('\n').flatMap((r) => {
    const m = /^\s*(?:ep(?:isodio|\.)?\s*)?(\d{1,4})\s*[-–.:)\t]\s*(\S.*?)\s*$/i.exec(r)
    return m && /\p{L}/u.test(m[2]) ? [{ stagione: 1, numero: Number(m[1]), titolo: m[2].replace(/\s+/g, ' ') }] : []
  })
}

/** Numero, nell'elenco incollato, del primo episodio di questo anime: AnimeClick conta di seguito tutte le stagioni. */
function trovaPrimo(db: DB, animeId: number, ultimo: number, episodi: number | null): number {
  const serie = serieDi(db, animeId).filter((s) => s.animeId === animeId || ['TV', 'TV_SHORT', 'ONA'].includes(s.formato ?? ''))
  const prima = serie.slice(0, Math.max(0, serie.findIndex((s) => s.animeId === animeId)))
  if (!prima.length) return 1
  const precedenti = prima.some((s) => !s.episodi) ? null : prima.reduce((n, s) => n + s.episodi!, 0)
  if (precedenti !== null && ultimo > precedenti) return precedenti + 1
  if (precedenti !== null && ultimo === precedenti) throw new ErroreDati('Questo elenco si ferma alla stagione precedente. Se invece è quella giusta, indica 1 come primo episodio')
  if (episodi && ultimo <= episodi) return 1
  throw new ErroreDati('Non riesco a capire da quale numero comincia questa stagione: indicalo nel campo sotto')
}

/** Salva i titoli incollati; testo vuoto = si torna a quelli di TMDB. Restituisce quanti ne ha riconosciuti. */
export function impostaTitoliEpisodi(db: DB, animeId: number, o: { testo: string; primo: number | null }): number {
  const a = db.prepare('SELECT episodi, titolo, titolo_romaji AS romaji, titolo_inglese AS inglese FROM anime WHERE id = ?').get(animeId) as
    { episodi: number | null; titolo: string; romaji: string | null; inglese: string | null } | undefined
  if (!a) throw new ErroreDati('Anime non trovato', 404)
  let titoli: { numero: number; titolo: string }[] = []
  if (o.testo.trim()) {
    let righe = leggiTitoli(o.testo)
    if (!righe.length) throw new ErroreDati('Non trovo titoli in questo testo. Copia tutta la tabella degli episodi, numeri compresi')
    let da = o.primo
    if (new Set(righe.map((r) => r.numero)).size < righe.length) {
      // Numerazione che riparte a ogni stagione.
      const stagione = Math.max(...[a.romaji, a.inglese, a.titolo].filter((t) => t !== null).map((t) => dividiTitolo(t).stagione))
      righe = righe.filter((r) => r.stagione === stagione)
      da ??= 1
    }
    da ??= righe.length ? trovaPrimo(db, animeId, Math.max(...righe.map((r) => r.numero)), a.episodi) : 1
    titoli = righe.map((r) => ({ numero: r.numero - da! + 1, titolo: r.titolo })).filter((r) => r.numero >= 1 && r.numero <= (a.episodi ?? Infinity))
    if (!titoli.length) throw new ErroreDati('In questo elenco non ci sono gli episodi di questa stagione')
  }
  transazione(db, () => {
    db.prepare('DELETE FROM titolo_episodio WHERE anime_id = ?').run(animeId)
    const ins = db.prepare('INSERT OR IGNORE INTO titolo_episodio (anime_id, numero, titolo) VALUES (?,?,?)')
    for (const t of titoli) ins.run(animeId, t.numero, t.titolo)
  })
  return titoli.length
}

/** Quanti titoli incollati ha l'anime e con quale nome cercarlo su AnimeClick. */
export function titoliIncollati(db: DB, animeId: number) {
  const a = db.prepare('SELECT titolo, titolo_romaji AS romaji FROM anime WHERE id = ?').get(animeId) as { titolo: string; romaji: string | null }
  const { n } = db.prepare('SELECT count(*) AS n FROM titolo_episodio WHERE anime_id = ?').get(animeId) as { n: number }
  // Il sito tiene tutte le stagioni in una pagina sola: si cerca il titolo senza numero.
  const nome = dividiTitolo(a.romaji ?? a.titolo).base.split(/:\s/)[0]
  return { quanti: n, cerca: `https://www.animeclick.it/cerca?${new URLSearchParams({ tipo: 'opera', name: nome })}` }
}

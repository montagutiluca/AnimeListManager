import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'

/** Il dominio è quello iniziale: cambia da solo quando si incolla un link con il dominio nuovo. */
const SITI = {
  animeworld: { nome: 'AnimeWorld', dominio: 'www.animeworld.ac', cerca: '/search?keyword=' },
  animeunity: { nome: 'AnimeUnity', dominio: 'animeunity.cv', cerca: '/archive?query=' },
  animesaturn: { nome: 'AnimeSaturn', dominio: 'www.animesaturn.net', cerca: '/filter?key=' },
}
type Sito = keyof typeof SITI

export function leggiSiti(db: DB) {
  const domini = new Map((db.prepare('SELECT id, dominio FROM sito').all() as { id: string; dominio: string }[]).map((r) => [r.id, r.dominio]))
  return (Object.keys(SITI) as Sito[]).map((id) => {
    const base = `https://${domini.get(id) ?? SITI[id].dominio}`
    return { id, nome: SITI[id].nome, base, cerca: base + SITI[id].cerca }
  })
}

export function leggiLink(db: DB): Map<number, { sito: string; nome: string; url: string }[]> {
  const siti = new Map(leggiSiti(db).map((s) => [s.id as string, s]))
  const link = new Map<number, { sito: string; nome: string; url: string }[]>()
  for (const r of db.prepare('SELECT anime_id, sito, percorso FROM link ORDER BY sito').all() as { anime_id: number; sito: string; percorso: string }[]) {
    const s = siti.get(r.sito)
    if (s) link.set(r.anime_id, [...(link.get(r.anime_id) ?? []), { sito: r.sito, nome: s.nome, url: s.base + r.percorso }])
  }
  return link
}

/** Salva il percorso separato dal dominio. Restituisce il dominio nuovo, se è cambiato. */
export function salvaLink(db: DB, animeId: number, testo: string): { dominio: string | null } {
  const u = URL.parse(testo.trim())
  const id = u?.hostname.split('.').at(-2) as Sito | undefined
  if (!u || !/^https?:$/.test(u.protocol) || !id || !Object.hasOwn(SITI, id)) {
    throw new ErroreDati('Incolla il link della pagina dell\'anime su AnimeWorld, AnimeUnity o AnimeSaturn')
  }
  if (u.pathname === '/') throw new ErroreDati('Questo è il link del sito: serve quello della pagina dell\'anime')
  if (!db.prepare('SELECT 1 FROM anime WHERE id = ?').get(animeId)) throw new ErroreDati('Anime non trovato', 404)
  // Su AnimeWorld il link di un episodio contiene quello della serie.
  const percorso = id === 'animeworld' ? /^\/play\/[^/]+/.exec(u.pathname)?.[0] ?? u.pathname : u.pathname + u.search
  const attuale = new URL(leggiSiti(db).find((s) => s.id === id)!.base).hostname
  const nudo = (h: string) => h.replace(/^www\./, '')
  const cambiato = nudo(u.hostname) !== nudo(attuale)
  if (cambiato) {
    db.prepare('INSERT INTO sito (id, dominio) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET dominio=excluded.dominio').run(id, u.hostname)
  }
  db.prepare('INSERT INTO link (anime_id, sito, percorso) VALUES (?,?,?) ON CONFLICT(anime_id, sito) DO UPDATE SET percorso=excluded.percorso')
    .run(animeId, id, percorso)
  return { dominio: cambiato ? u.hostname : null }
}

export function eliminaLink(db: DB, animeId: number, sito: string) {
  db.prepare('DELETE FROM link WHERE anime_id = ? AND sito = ?').run(animeId, sito)
}

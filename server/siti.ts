import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'

/** Il dominio è quello iniziale: cambia da solo quando il vecchio indirizzo rimanda al nuovo, oppure a mano da Novità. */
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

/** Il sito ha cambiato indirizzo. Il nome deve restare quello: così un errore di battitura non porta altrove. */
export function impostaDominio(db: DB, id: string, testo: string) {
  const u = URL.parse(testo.includes('://') ? testo.trim() : `https://${testo.trim()}`)
  if (!Object.hasOwn(SITI, id) || !u || !/^https?:$/.test(u.protocol) || u.hostname.split('.').at(-2) !== id) {
    throw new ErroreDati(Object.hasOwn(SITI, id) ? `Scrivi l'indirizzo di ${SITI[id as Sito].nome}, per esempio ${SITI[id as Sito].dominio}` : 'Sito non trovato')
  }
  db.prepare('INSERT INTO sito (id, dominio) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET dominio=excluded.dominio').run(id, u.hostname)
}

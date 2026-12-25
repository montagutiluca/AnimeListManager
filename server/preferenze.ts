import type { FastifyInstance } from 'fastify'
import { ospiteDi } from './accesso.ts'
import { voceDi } from './listaOspiti.ts'
import { visibili } from './catalogo.ts'
import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'

/** Come si guarda una serie: vale su tutti i dispositivi. `sottotitoli`: per ogni lingua dell'audio, "no", una lingua, "ita:cartelli", o "ita:2" per la seconda traccia uguale. */
export interface Preferenze { audio?: string; sottotitoli?: Record<string, string>; velocita?: number; /** Da 0,05 a 1. */ volume?: number }

/** `ospite` null: l'amministratore. */
export function leggiPreferenze(db: DB, ospite: number | null, animeId: number): Preferenze | null {
  const r = db.prepare('SELECT valore FROM preferenza_video WHERE anime_id = ? AND amico_id IS ?').get(animeId, ospite) as { valore: string } | undefined
  return r ? JSON.parse(r.valore) as Preferenze : null
}
function salva(db: DB, ospite: number | null, animeId: number, p: Preferenze) {
  if (!db.prepare('SELECT 1 FROM anime WHERE id = ?').get(animeId)) throw new ErroreDati('Titolo non trovato', 404)
  db.prepare('INSERT INTO preferenza_video (amico_id, anime_id, valore) VALUES (?,?,?) ON CONFLICT (coalesce(amico_id, 0), anime_id) DO UPDATE SET valore = excluded.valore').run(ospite, animeId, JSON.stringify(p))
}

const params = { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } as const
const lingua = { type: 'string', maxLength: 20, pattern: '^[a-z]{2,8}(:cartelli)?(:[2-9])?$' } as const
const schema = {
  params,
  body: {
    type: 'object', additionalProperties: false,
    properties: { audio: lingua, velocita: { type: 'number', enum: [1, 1.25, 1.5, 2] }, volume: { type: 'number', minimum: 0.05, maximum: 1 }, sottotitoli: { type: 'object', maxProperties: 20, propertyNames: lingua, additionalProperties: lingua } },
  },
} as const
type Rotta = { Params: { id: number }; Body: Preferenze }

export function rottePreferenze(app: FastifyInstance, db: DB) {
  app.put<Rotta>('/api/anime/:id/preferenze', { bodyLimit: 4096, schema }, async (r) => { salva(db, null, r.params.id, r.body); return { ok: true } })
  app.put<Rotta>('/api/ospite/titoli/:id/preferenze', { bodyLimit: 4096, schema }, async (r) => {
    const ospite = ospiteDi(r)
    const { mia, insieme } = voceDi(db, ospite, r.params.id)
    if (!mia && !insieme && !visibili(db, r.params.id).size) throw new ErroreDati('Titolo non trovato', 404)
    salva(db, ospite, r.params.id, r.body)
    return { ok: true }
  })
}

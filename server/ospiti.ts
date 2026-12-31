import type { FastifyInstance } from 'fastify'
import { ospiteDi } from './accesso.ts'
import { catalogo, schedaOspite } from './catalogo.ts'
import type { DB } from './db.ts'
import { nonVisto } from './insieme.ts'
import { STATI, type Posizione } from './lista.ts'
import { leggiPreferenze } from './preferenze.ts'
import type { Tracce } from './video.ts'
import { aggiungi, daAprire, registraSpeciale, segnaSpecialeOspite, specialeDaAprire, leggiInsieme, leggiListaOspite, modifica, registra, ripristinaVoce, togli, voceDi, type ModificaOspite } from './listaOspiti.ts'

/*
 * Tutto ciò che un ospite può chiedere sta qui, sotto /api/ospite/.
 * Chi è l'ospite lo dice solo la sessione, mai un numero mandato dal browser.
 * Le risposte si costruiscono da zero, con i soli campi previsti.
 */
const params = { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } as const
const stato = { type: 'string', enum: [...STATI] } as const
const episodio = { type: 'integer', minimum: 0, maximum: 10_000 } as const
const data = { type: ['integer', 'null'] } as const
const bodyLimit = 64 * 1024
type Id = { Params: { id: number } }

export function rotteOspiti(app: FastifyInstance, db: DB, video: { collega(file: number, ospite: number): Promise<{ url: string; tracce?: Tracce }>; chiuso(ospite: number, url: string): void }) {
  app.get('/api/ospite/io', async (req) => {
    const { nome } = db.prepare('SELECT nome FROM amico WHERE id = ?').get(ospiteDi(req)) as { nome: string }
    return { nome }
  })
  app.get('/api/ospite/catalogo', async () => catalogo(db))
  app.get<Id>('/api/ospite/titoli/:id', { schema: { params } }, async (req) => {
    const { mia, insieme } = voceDi(db, ospiteDi(req), req.params.id)
    return { ...schedaOspite(db, req.params.id, mia !== null || insieme !== null), mia, insieme }
  })

  // ---------- Lista personale ----------
  app.get('/api/ospite/lista', async (req) => leggiListaOspite(db, ospiteDi(req)))
  app.post<{ Body: { id: number } }>('/api/ospite/lista', { bodyLimit, schema: { body: params } }, async (req) => ({ ok: true, ...aggiungi(db, ospiteDi(req), req.body.id) }))
  app.patch<Id & { Body: ModificaOspite }>('/api/ospite/lista/:id', {
    bodyLimit,
    schema: {
      params,
      body: { type: 'object', additionalProperties: false, properties: { stato, episodio, voto: { type: ['integer', 'null'], minimum: 1, maximum: 10 }, note: { type: 'string', maxLength: 5000 } } },
    },
  }, async (req) => {
    modifica(db, ospiteDi(req), req.params.id, req.body)
    return { ok: true }
  })
  app.put<Id & { Body: Posizione }>('/api/ospite/lista/:id/posizione', {
    bodyLimit,
    schema: { params, body: { type: 'object', required: ['stato', 'episodio', 'iniziata_il', 'finita_il', 'vista_il'], properties: { stato, episodio, iniziata_il: data, finita_il: data, vista_il: data } } },
  }, async (req) => {
    ripristinaVoce(db, ospiteDi(req), req.params.id, req.body)
    return { ok: true }
  })
  app.delete<Id>('/api/ospite/lista/:id', { schema: { params } }, async (req) => {
    togli(db, ospiteDi(req), req.params.id)
    return { ok: true }
  })

  // ---------- Insieme ----------
  app.get('/api/ospite/insieme', async (req) => leggiInsieme(db, ospiteDi(req)))
  app.post<Id>('/api/ospite/lista/:id/non-visto', { schema: { params } }, async (req) => {
    nonVisto(db, ospiteDi(req), req.params.id)
    return { ok: true }
  })

  app.post<Id & { Body: { speciale: number; visto: boolean } }>('/api/ospite/lista/:id/speciale', {
    bodyLimit, schema: { params, body: { type: 'object', required: ['speciale', 'visto'], additionalProperties: false, properties: { speciale: { type: 'integer', minimum: 1 }, visto: { type: 'boolean' } } } },
  }, async (req) => {
    segnaSpecialeOspite(db, ospiteDi(req), req.params.id, req.body.speciale, req.body.visto)
    return { ok: true }
  })

  // ---------- Lettore ----------
  app.post<Id & { Body: { episodio: number; speciale?: undefined } | { episodio?: undefined; speciale: number } }>('/api/ospite/titoli/:id/apri', {
    bodyLimit, schema: { params, body: { type: 'object', minProperties: 1, maxProperties: 1, additionalProperties: false, properties: { episodio: { type: 'integer', minimum: 1 }, speciale: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const ospite = ospiteDi(req)
    const { file, ...e } = req.body.speciale === undefined ? daAprire(db, ospite, req.params.id, req.body.episodio) : specialeDaAprire(db, ospite, req.params.id, req.body.speciale)
    // Il nome vero del file non esce: basta l'indirizzo.
    const { url, tracce } = await video.collega(file, ospite)
    const preferenze = leggiPreferenze(db, ospite, req.params.id)
    return { url, ...e, ...(tracce && { tracce }), ...(preferenze && { preferenze }) }
  })
  app.post<Id & { Body: { episodio?: number; speciale?: number; secondi: number; durata: number } }>('/api/ospite/titoli/:id/video', {
    bodyLimit,
    schema: {
      params,
      body: {
        type: 'object', required: ['secondi', 'durata'], oneOf: [{ required: ['episodio'] }, { required: ['speciale'] }],
        properties: { episodio: { type: 'integer', minimum: 1 }, speciale: { type: 'integer', minimum: 1 }, secondi: { type: 'number', minimum: 0, maximum: 1e6 }, durata: { type: 'number', minimum: 1, maximum: 1e6 } },
      },
    },
  }, async (req) => (req.body.speciale ? registraSpeciale(db, ospiteDi(req), req.params.id, req.body.speciale, req.body) : registra(db, ospiteDi(req), req.params.id, { ...req.body, episodio: req.body.episodio! })))
  app.post<{ Body: { url: string } }>('/api/ospite/video/chiuso', {
    bodyLimit, schema: { body: { type: 'object', required: ['url'], properties: { url: { type: 'string', maxLength: 200 } } } },
  }, async (req) => {
    video.chiuso(ospiteDi(req), req.body.url)
    return { ok: true }
  })
}

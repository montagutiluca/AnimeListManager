import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { ritrova } from './archivio.ts'
import type { DB } from './db.ts'
import type { Disco, Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'

/*
 * Video del NAS guardati dal telefono o da un altro computer, nell'app o in VLC.
 * VLC non conosce la password: riceve un indirizzo casuale che vale per un solo file e per poche ore.
 */

const DURATA = 12 * 3_600_000
export const ROTTA_VIDEO = '/api/video/:gettone/:nome'

const TIPI: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo', '.wmv': 'video/x-ms-wmv', '.ts': 'video/mp2t', '.ogm': 'video/ogg',
}

/** Una sola parte: è ciò che chiedono browser e VLC. undefined = tutto il file, null = richiesta impossibile. */
export function parte(testata: string | undefined, byte: number): { da: number; a: number } | null | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(testata?.trim() ?? '')
  if (!m || (!m[1] && !m[2])) return undefined
  const da = m[1] ? Number(m[1]) : Math.max(0, byte - Number(m[2]))
  const a = m[1] && m[2] ? Math.min(Number(m[2]), byte - 1) : byte - 1
  return da < byte && da <= a ? { da, a } : null
}

export function rotteVideo(app: FastifyInstance, db: DB, disco: Disco) {
  const gettoni = new Map<string, { file: number; fino: number }>()
  const percorsoDi = async (id: number) => {
    const f = db.prepare('SELECT luogo, percorso FROM file WHERE id = ?').get(id) as { luogo: Luogo; percorso: string } | undefined
    if (!f) throw new ErroreDati('File non trovato: rileggi le cartelle', 404)
    const p = disco.diretto(f.luogo, f.percorso)
    if (!p) throw new ErroreDati('Questo episodio è solo sul PC di casa: per vederlo da qui spostalo sul NAS', 409)
    const s = await stat(p).catch(() => null)
    if (s) return { p, size: s.size }
    const nuovo = await ritrova(db, disco, f.luogo, f.percorso)
    const q = nuovo && disco.diretto(f.luogo, nuovo)
    const t = q && await stat(q).catch(() => null)
    if (q && t) return { p: q, size: t.size }
    throw new ErroreDati('Il file non c\'è più, oppure il NAS non lo raggiunge: rileggi le cartelle', 404)
  }

  app.post<{ Params: { id: number } }>('/api/file/:id/collegamento', {
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } },
  }, async (r) => {
    const { p } = await percorsoDi(r.params.id)
    const ora = Date.now()
    for (const [k, g] of gettoni) if (g.fino < ora) gettoni.delete(k)
    if (gettoni.size > 500) gettoni.delete(gettoni.keys().next().value!)
    const gettone = randomBytes(24).toString('base64url')
    gettoni.set(gettone, { file: r.params.id, fino: ora + DURATA })
    const nome = basename(p)
    // Il nome vero non va nell'indirizzo: sopra i 100 caratteri il server lo rifiuta. Resta il tipo, che serve a VLC.
    return { nome, url: `/api/video/${gettone}/video${extname(p).toLowerCase()}` }
  })

  // Senza password: basta il gettone. L'ultima parte serve solo a far riconoscere il tipo a VLC.
  app.route<{ Params: { gettone: string } }>({ method: ['GET', 'HEAD'], url: ROTTA_VIDEO, handler: async (req, rep) => {
    const g = gettoni.get(req.params.gettone)
    if (!g || g.fino < Date.now()) throw new ErroreDati('Collegamento scaduto: riapri l\'episodio dall\'app', 404)
    const { p, size } = await percorsoDi(g.file)
    rep.headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'Content-Type': TIPI[extname(p).toLowerCase()] ?? 'application/octet-stream' })
    const x = parte(req.headers.range, size)
    if (x === null) return rep.code(416).header('Content-Range', `bytes */${size}`).send()
    if (x) rep.code(206).header('Content-Range', `bytes ${x.da}-${x.a}/${size}`)
    rep.header('Content-Length', x ? x.a - x.da + 1 : size)
    if (req.method === 'HEAD') return rep.send()
    return rep.send(createReadStream(p, { ...(x && { start: x.da, end: x.a }), highWaterMark: 256 * 1024 }))
  } })
}

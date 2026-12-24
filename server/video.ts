import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { Transform, pipeline, type Readable } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import { ritrova } from './archivio.ts'
import { apriContenitore, rattoppa, type Audio, type Contenitore, type Sottotitolo, type Toppa } from './contenitore.ts'
import type { DB } from './db.ts'
import type { Disco, Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { massimoVideo } from './catalogo.ts'
import { creaPosti } from './posti.ts'
import { leggiPreferenze } from './preferenze.ts'
import { creaSottotitoli } from './sottotitoli.ts'

/*
 * Video del NAS guardati dal telefono o da un altro computer, nell'app o in VLC.
 * VLC non conosce la password: riceve un indirizzo casuale che vale per un solo file e per poche ore.
 * Gli ospiti guardano solo nel browser: il loro indirizzo vale insieme alla loro sessione, quindi chi esce o viene bloccato perde anche i video.
 * Ogni ospite guarda un video per volta, l'ultimo aperto: così passa dal PC al telefono senza chiudere nulla.
 */

const DURATA = 12 * 3_600_000
export const ROTTA_VIDEO = '/api/video/:gettone/:nome'
export const ROTTA_SOTTOTITOLI = '/api/video/:gettone/sottotitoli/:indice'

/** Che cosa si può scegliere in un video. Il titolo della traccia va solo all'amministratore: può contenere il nome del file. */
export interface Tracce { audio: (Omit<Audio, 'titolo' | 'codec'> & { titolo?: string })[]; sottotitoli: (Omit<Sottotitolo, 'titolo' | 'codec'> & { titolo?: string })[] }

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

function rattoppo(toppe: Toppa[], da: number) {
  let pos = da
  return new Transform({ highWaterMark: 256 * 1024, transform(pezzo: Buffer, _c, fatto) { const qui = pos; pos += pezzo.length; fatto(null, rattoppa(pezzo, qui, toppe)) } })
}

export function rotteVideo(app: FastifyInstance, db: DB, disco: Disco) {
  /** `sostituito`: l'ospite ha aperto un altro video. `flussi`: come interrompere ciò che si sta inviando. */
  const gettoni = new Map<string, { file: number; fino: number; ospite: number | null; sostituito: boolean; flussi: Set<() => void>; dentro: Contenitore | null }>()
  const sottotitoli = creaSottotitoli()
  const posti = creaPosti(() => massimoVideo(db))
  const pieno = () => {
    const n = massimoVideo(db)
    return new ErroreDati(`${n === 1 ? 'C\'è già un video aperto' : `Ci sono già ${n} video aperti`} in questo momento: riprova tra qualche minuto`, 409)
  }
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

  /** Tracce del file. Si rileggono se il file è cambiato mentre lo si guarda. */
  const dentroDi = async (g: { dentro: Contenitore | null }, p: string, size: number) => {
    if (g.dentro?.byte === size) return g.dentro
    const fh = await open(p)
    try { return g.dentro = await apriContenitore(fh, size, extname(p).toLowerCase()) } finally { await fh.close() }
  }
  const tracceDi = (file: number, c: Contenitore, ospite: number | null): Tracce => {
    const { valore } = db.prepare('SELECT valore FROM lingua_indicata WHERE file_id = ?').get(file) as { valore: string } | undefined ?? { valore: '' }
    const indicate = new Map(valore.split(',').map((x) => x.split(':')).map(([i, l]) => [Number(i), l]))
    const senza = <T extends { codec: string; titolo: string }>({ codec: _, titolo, ...x }: T) => ({ ...x, ...(ospite === null && titolo && { titolo }) })
    return { audio: c.audio.map(senza), sottotitoli: c.sottotitoli.map((s) => senza({ ...s, lingua: s.lingua === 'und' && indicate.get(s.indice) || s.lingua })) }
  }

  const collega = async (file: number, ospite: number | null) => {
    const { p, size } = await percorsoDi(file)
    // Se non si leggono le tracce il video si guarda lo stesso.
    const dentro = await dentroDi({ dentro: null }, p, size).catch(() => null)
    const ora = Date.now()
    for (const [k, g] of gettoni) if (g.fino < ora) gettoni.delete(k)
    if (gettoni.size > 500) gettoni.delete(gettoni.keys().next().value!)
    const gettone = randomBytes(24).toString('base64url')
    if (ospite !== null) {
      if (!posti.prendi(ospite, gettone)) throw pieno()
      for (const g of gettoni.values()) if (g.ospite === ospite) { g.sostituito = true; for (const ferma of g.flussi) ferma() }
    }
    gettoni.set(gettone, { file, fino: ora + DURATA, ospite, sostituito: false, flussi: new Set(), dentro })
    const nome = basename(p)
    const chiuso = db.prepare("SELECT 1 FROM problema_web WHERE file_id = ? AND esito = 'chiuso'").get(file)
    // Il nome vero non va nell'indirizzo: sopra i 100 caratteri il server lo rifiuta. Resta il tipo, che serve a VLC.
    return { nome, url: `/api/video/${gettone}/video${extname(p).toLowerCase()}`, ...(chiuso && { impossibile: true }), ...(dentro && { tracce: tracceDi(file, dentro, ospite) }) }
  }
  app.post<{ Params: { id: number }; Querystring: { anime?: number } }>('/api/file/:id/collegamento', {
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } }, querystring: { type: 'object', properties: { anime: { type: 'integer' } } } },
  }, async (r) => {
    const preferenze = r.query.anime === undefined ? null : leggiPreferenze(db, null, r.query.anime)
    return { ...await collega(r.params.id, null), ...(preferenze && { preferenze }) }
  })

  /** Il collegamento vale ancora, ed è di chi lo usa. */
  const valido = (gettone: string, chi: number | null) => {
    const g = gettoni.get(gettone)
    if (!g || g.fino < Date.now() || (g.ospite !== null && g.ospite !== chi)) throw new ErroreDati('Collegamento scaduto: riapri l\'episodio dall\'app', 404)
    if (g.sostituito) throw new ErroreDati('Hai aperto un video da un\'altra parte: per continuare qui, chiudi e riapri', 409)
    return g
  }

  // Senza password: all'amministratore basta il gettone. L'ultima parte serve solo a far riconoscere il tipo a VLC.
  app.route<{ Params: { gettone: string }; Querystring: { audio?: number } }>({ schema: { querystring: { type: 'object', properties: { audio: { type: 'integer', minimum: 0, maximum: 99 } } } }, method: ['GET', 'HEAD'], url: ROTTA_VIDEO, handler: async (req, rep) => {
    const g = valido(req.params.gettone, req.ospite)
    const { ospite } = g, { gettone } = req.params
    if (ospite !== null && !posti.prendi(ospite, gettone)) throw pieno()
    const { p, size } = await percorsoDi(g.file)
    rep.headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'Content-Type': TIPI[extname(p).toLowerCase()] ?? 'application/octet-stream' })
    const x = parte(req.headers.range, size)
    if (x === null) return rep.code(416).header('Content-Range', `bytes */${size}`).send()
    if (x) rep.code(206).header('Content-Range', `bytes ${x.da}-${x.a}/${size}`)
    rep.header('Content-Length', x ? x.a - x.da + 1 : size)
    if (req.method === 'HEAD') return rep.send()
    let file: Readable = createReadStream(p, { ...(x && { start: x.da, end: x.a }), highWaterMark: 256 * 1024 })
    // Il browser suona la prima traccia che conosce: le altre gli si nascondono.
    const c = req.query.audio === undefined ? null : await dentroDi(g, p, size).catch(() => null)
    const toppe = c?.audio[req.query.audio!] ? c.toppe(req.query.audio!) : []
    if (toppe.length) file = pipeline(file, rattoppo(toppe, x?.da ?? 0), () => {})
    if (ospite === null) return rep.send(file)
    // Un film può essere una sola richiesta lunga ore: chi viene bloccato, o passa a un altro dispositivo, perde anche quella.
    const ferma = () => { rep.raw.destroy() }
    const smetti = req.finche(ferma)
    g.flussi.add(ferma)
    rep.raw.once('close', () => { smetti(); g.flussi.delete(ferma) })
    // Finché il video scorre il posto resta suo; in pausa nulla si muove e dopo un po' si libera.
    const conta = new Transform({ highWaterMark: 256 * 1024, transform(pezzo, _c, fatto) { if (posti.prendi(ospite, gettone)) fatto(null, pezzo); else ferma() } })
    return rep.send(pipeline(file, conta, () => {}))
  } })
  app.get<{ Params: { gettone: string; indice: number }; Querystring: { da?: number } }>(ROTTA_SOTTOTITOLI, {
    schema: {
      params: { type: 'object', properties: { gettone: { type: 'string' }, indice: { type: 'integer', minimum: 0, maximum: 99 } } },
      querystring: { type: 'object', properties: { da: { type: 'number', minimum: 0, maximum: 1e6 } } },
    },
  }, async (req, rep) => {
    const g = valido(req.params.gettone, req.ospite)
    const { p, size } = await percorsoDi(g.file)
    const c = await dentroDi(g, p, size)
    if (!c?.sottotitoli[req.params.indice]?.testo) throw new ErroreDati('Questi sottotitoli non si possono mostrare nel browser', 404)
    rep.header('Cache-Control', 'private, no-store')
    return sottotitoli.chiedi(g.file, c, p, req.params.indice, req.query.da ?? 0).catch(() => { throw new ErroreDati('Non riesco a leggere i sottotitoli di questo file', 500) })
  })
  const gettoneDi = (url: string) => /^\/api\/video\/([\w-]+)\//.exec(url)?.[1] ?? ''
  return {
    collega,
    /** L'ospite ha chiuso il lettore: il posto è subito libero. */
    chiuso(ospite: number, url: string) { posti.lascia(ospite, gettoneDi(url)) },
  }
}

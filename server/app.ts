import Fastify from 'fastify'
import statici from '@fastify/static'
import { avanzamenti } from './insieme.ts'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { aggiornaSchede, cercaPerId, cercaPerTitolo, salvaMedia, type CercaPerId } from './anilist.ts'
import {
  STATI, passo, segnaSpeciale, creaVisione, eliminaVisione, leggiLista, leggiScheda, modificaInsieme, modificaVisione, ripristina,
  type Modifica, type Posizione, type Stato,
} from './lista.ts'
import {
  abbina, annullaAbbinamento, apriFile, cercaFile, collegaFile, completaAbbinamenti, conFile, fileDi, leggiArchivio, inEsclusiva, scansiona, scansionaTutto,
} from './archivio.ts'
import { discoDiretto, type Avvia, type Disco, type Radici } from './disco.ts'
import type { Ponte } from './ponte.ts'
import { rottePreferenze } from './preferenze.ts'
import { ROTTA_SOTTOTITOLI, ROTTA_VIDEO, rotteVideo } from './video.ts'
import { conSpeciali } from './speciali.ts'
import { conRipresa, creaRiproduzione, numeroDi, type Riproduzione } from './riproduzione.ts'
import { creaArchiviazione, type Archiviazione, type Destinazione } from './archiviazione.ts'
import { conUscite, creaUscite, type Uscite } from './uscite.ts'
import { TIPI, cartelleAltri, creaAltri, elencoOpere, type Altri, type Scelta, type Tipo } from './altri.ts'
import { creaTesti, impostaSinossi, impostaTmdb, testiDi, type Testo } from './tmdb.ts'
import { ignoraMancante, leggiMancanti, serieDi } from './serie.ts'
import { annullaRinomina, anteprima, rinomina } from './rinomina.ts'
import { annullaVideo, anteprimaVideo, lottoVideo, rinominaVideo } from './rinominaVideo.ts'
import { creaRiordino, type Scelte } from './riordino.ts'
import { impostaTitoliEpisodi, titoliIncollati } from './titoliEpisodi.ts'
import { impostaTitolo } from './titoli.ts'
import { impostaDominio, leggiSiti } from './siti.ts'
import { proteggi, type Accesso } from './accesso.ts'
import { rotteOspiti } from './ospiti.ts'
import { conProblemi, problemiDi, rotteCatalogo, visibilita, sulNas } from './catalogo.ts'
import { stato as statoProblemi } from './compatibilita.ts'
import type { Elenco } from './elenco.ts'
import { LINGUE, conTracce, tracceDi } from './lingue.ts'
import { impostaAnno, leggiStatistiche } from './statistiche.ts'
import type { Sincro } from './sincro.ts'
import { CAMPI, applica, confronta, type Campo } from './confronto.ts'

const params = { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } as const
const amiciSchema = { type: 'array', items: { type: 'integer' } } as const
const statoSchema = { type: 'string', enum: [...STATI] } as const
const corpoNome = {
  type: 'object', required: ['nome'],
  properties: { nome: { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' } },
} as const

const data = { type: ['integer', 'null'] } as const

type Id = { Params: { id: number } }

/** Script e dati solo da qui; le copertine arrivano da AniList e TMDB. */
const POLITICA = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

export function creaApp(db: DB, o: { dist: string; hostAmmessi: string[]; radici?: Radici; disco?: Disco; ponte?: Ponte; cerca?: CercaPerId; avvia?: Avvia; dopoAggiunta?: (animeId: number) => Promise<unknown>; testi?: Testo; altri?: Altri; accesso?: Accesso; uscite?: Uscite; riproduzione?: Riproduzione; archiviazione?: Archiviazione; sincro?: Sincro; elenco?: Elenco; proxy?: string; hostHttps?: string; ospiti?: boolean; primaDiRiordinare?: () => Promise<unknown> }) {
  const cerca = o.cerca ?? cercaPerId
  const testi = o.testi ?? creaTesti(db, { cerca })
  const altri = o.altri ?? creaAltri(db, { cerca })
  const uscite = o.uscite ?? creaUscite(db)
  const riproduzione = o.riproduzione ?? creaRiproduzione(db, (v, e) => archiviazione.dopoVisto(v, e))
  const ammessi = new Set(o.hostAmmessi)
  if (o.hostHttps) ammessi.add(o.hostHttps)
  const disco = o.disco ?? discoDiretto(o.radici!, o.avvia, async (s) => riproduzione.registra(s))
  const riordino = creaRiordino(db, disco, o.primaDiRiordinare)
  const archiviazione = o.archiviazione ?? creaArchiviazione(db, disco, { riordino })
  const app = Fastify({ bodyLimit: 20 * 1024 * 1024, trustProxy: o.proxy ?? false })

  // Anche con la password, rifiuta le richieste provenienti da altri siti aperti nel browser.
  app.addHook('onRequest', async (req, rep) => {
    rep.headers({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': POLITICA, 'X-Robots-Tag': 'noindex, nofollow' })
    const origine = req.headers.origin
    const hostOrigine = origine === undefined ? null : URL.parse(origine)?.hostname ?? ''
    if (!ammessi.has(req.hostname) || (hostOrigine !== null && !ammessi.has(hostOrigine))) {
      return rep.code(403).send({ errore: 'Origine non ammessa' })
    }
    // Da Internet solo cifrato: se la porta del router punta direttamente qui, non si arriva nemmeno alla password.
    if (req.hostname === o.hostHttps && req.protocol !== 'https') {
      return rep.code(403).send({ errore: 'Da fuori casa si entra solo in HTTPS: la porta del router deve puntare alla 8443 del NAS' })
    }
  })

  const { amicoEliminato } = proteggi(app, o.accesso, new Set([...o.ponte?.libere ?? [], ROTTA_VIDEO, ROTTA_SOTTOTITOLI]), db, o.ospiti)
  rotteCatalogo(app, db)
  rotteOspiti(app, db, rotteVideo(app, db, disco))
  rottePreferenze(app, db)
  if (o.ponte) {
    o.ponte.rotte(app, (luogo, e) => inEsclusiva(async () => {
      await scansiona(db, luogo, async () => { if (!e.file) throw new Error(e.errore ?? 'elenco non ricevuto'); return e.file })
      completaAbbinamenti(db)
    }), riproduzione.registra)
  } else app.get('/api/aiutante', async () => ({ serve: false, nome: null, collegato: false }))

  app.setErrorHandler((e: Error & { validation?: unknown; statusCode?: number }, req, rep) => {
    if (e instanceof ErroreDati) return rep.code(e.codice).send({ errore: e.message })
    if (e.validation) return rep.code(400).send({ errore: `Dati non validi: ${e.message}` })
    if (e.message.includes('UNIQUE constraint failed: amico')) {
      return rep.code(409).send({ errore: 'Esiste già un amico con questo nome' })
    }
    console.error(e)
    const codice = e.statusCode ?? 500
    // Un errore imprevisto può nominare cartelle e file: solo l'amministratore lo legge per intero.
    const riservato = codice >= 500 && /^\/api\/(ospite|accesso|video)\b/.test(req.routeOptions.url ?? '')
    return rep.code(codice).send({ errore: riservato ? 'Qualcosa non ha funzionato. Riprova tra poco' : e.message })
  })

  app.addContentTypeParser(['text/xml', 'application/xml'], { parseAs: 'string' }, (_req, corpo, fatto) => fatto(null, corpo))

  app.get('/api/lista', async () => {
    const cartelle = cartelleAltri(db)
    return {
      visioni: conTracce(db, conSpeciali(db, conProblemi(db, conRipresa(db, conFile(db, conUscite(db, leggiLista(db))))))).map((v) => ({ ...v, cartelle: cartelle.get(v.anime_id) ?? [] })),
      amici: db.prepare('SELECT id, nome FROM amico ORDER BY nome COLLATE NOCASE').all(),
      automatico: riproduzione.ultimo(),
      spostato: archiviazione.ultimo(),
      anilist: o.sincro?.avviso() ?? null,
      altri: true,
      // Una scheda aperta da giorni userebbe ancora la pagina vecchia: così se ne accorge.
      pagina: /\/assets\/index-[\w-]+\.js/.exec(await readFile(join(o.dist, 'index.html'), 'utf8').catch(() => ''))?.[0] ?? null,
    }
  })

  app.get('/api/uscite', async () => ({ siti: uscite.stato() }))
  app.post('/api/uscite/aggiorna', async () => {
    await uscite.aggiorna()
    return { siti: uscite.stato() }
  })
  app.put<{ Params: { id: string }; Body: { indirizzo: string } }>('/api/siti/:id', {
    schema: { params: { type: 'object', properties: { id: { type: 'string' } } }, body: { type: 'object', required: ['indirizzo'], properties: { indirizzo: { type: 'string', maxLength: 2000 } } } },
  }, async (r) => {
    impostaDominio(db, r.params.id, r.body.indirizzo)
    return { siti: uscite.stato() }
  })

  app.get<Id>('/api/anime/:id', { schema: { params } }, async (r) => ({
    ...leggiScheda(db, r.params.id), ...testiDi(db, r.params.id), incollati: titoliIncollati(db, r.params.id), serie: serieDi(db, r.params.id), ...fileDi(db, r.params.id, disco.scrivibili), sulNas: sulNas(db, r.params.id), problemi: problemiDi(db, r.params.id), tracce: tracceDi(db, r.params.id), archivia: archiviazione.di(r.params.id), siti: leggiSiti(db),
    ospiti: o.ospiti ? visibilita(db, r.params.id) : null, insieme: o.ospiti ? avanzamenti(db, r.params.id) : null,
  }))

  app.get<{ Querystring: { q?: string } }>('/api/cerca', async (r) => {
    const q = r.query.q?.trim()
    return q ? cercaPerTitolo(q) : []
  })

  app.post<{ Body: { anilistId: number; stato: Stato; amici?: number[] } }>('/api/anime', {
    schema: {
      body: {
        type: 'object', required: ['anilistId', 'stato'],
        properties: { anilistId: { type: 'integer' }, stato: statoSchema, amici: amiciSchema },
      },
    },
  }, async (r) => {
    const gia = db.prepare('SELECT v.id FROM visione v JOIN anime a ON a.id = v.anime_id WHERE a.anilist_id = ?').get(r.body.anilistId)
    if (gia) throw new ErroreDati('Questo anime è già nella lista', 409)
    const [m] = await cerca('id_in', [r.body.anilistId])
    if (!m) throw new ErroreDati('Anime non trovato su AniList', 404)
    const animeId = salvaMedia(db, m)
    const id = creaVisione(db, animeId, r.body)
    completaAbbinamenti(db)
    // Di solito bastano pochi istanti; altrimenti titolo e testi italiani arrivano al caricamento successivo.
    if (o.dopoAggiunta) await Promise.race([o.dopoAggiunta(animeId), new Promise((r) => setTimeout(r, 4000))])
    return { id, animeId }
  })

  app.post<Id & { Body: { rewatch: boolean; amici?: number[] } }>('/api/anime/:id/visioni', {
    schema: {
      params,
      body: { type: 'object', required: ['rewatch'], properties: { rewatch: { type: 'boolean' }, amici: amiciSchema } },
    },
  }, async (r) => ({ id: creaVisione(db, r.params.id, { stato: 'in_corso', ...r.body }) }))

  app.patch<Id & { Body: Modifica }>('/api/visioni/:id', {
    schema: {
      params,
      body: {
        type: 'object', additionalProperties: false,
        properties: {
          stato: statoSchema,
          episodio: { type: 'integer', minimum: 0 },
          voto: { type: ['integer', 'null'], minimum: 1, maximum: 10 },
          note: { type: 'string', maxLength: 5000 },
          lingue: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LINGUE] } },
          amici: amiciSchema,
        },
      },
    },
  }, async (r) => {
    modificaVisione(db, r.params.id, r.body)
    return { ok: true }
  })

  // `episodio`: si segna proprio l'episodio, anche se prima ci sarebbe uno speciale.
  app.post<Id & { Body: { delta: 1 | -1; episodio?: boolean } }>('/api/visioni/:id/avanza', {
    schema: { params, body: { type: 'object', required: ['delta'], properties: { delta: { type: 'integer', enum: [1, -1] }, episodio: { type: 'boolean' } } } },
  }, async (r) => ({ ok: true, ...passo(db, r.params.id, r.body.delta, r.body.episodio) }))
  app.post<Id & { Body: { speciale: number; visto: boolean } }>('/api/visioni/:id/speciale', {
    schema: { params, body: { type: 'object', required: ['speciale', 'visto'], additionalProperties: false, properties: { speciale: { type: 'integer', minimum: 1 }, visto: { type: 'boolean' } } } },
  }, async (r) => {
    segnaSpeciale(db, r.params.id, r.body.speciale, r.body.visto)
    return { ok: true }
  })

  app.put<Id & { Body: Posizione }>('/api/visioni/:id/posizione', {
    schema: {
      params,
      body: {
        type: 'object', required: ['stato', 'episodio', 'iniziata_il', 'finita_il', 'vista_il'],
        properties: {
          stato: statoSchema, episodio: { type: 'integer', minimum: 0 }, iniziata_il: data, finita_il: data, vista_il: data,
        },
      },
    },
  }, async (r) => {
    ripristina(db, r.params.id, r.body)
    return { ok: true }
  })

  app.get<{ Querystring: { altri?: boolean } }>('/api/statistiche', { schema: { querystring: { type: 'object', properties: { altri: { type: 'boolean' } } } } }, async (r) => leggiStatistiche(db, r.query.altri))
  /** Più voci insieme: per esempio tutti i film già visti. */
  app.patch<{ Body: { visioni: number[]; stato: Stato } }>('/api/visioni', {
    schema: {
      body: { type: 'object', required: ['visioni', 'stato'], additionalProperties: false, properties: { visioni: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 2000 }, stato: statoSchema } },
    },
  }, async (r) => ({ prima: modificaInsieme(db, r.body.visioni, r.body.stato) }))
  app.put<{ Body: { visioni: (Posizione & { id: number })[] } }>('/api/visioni/posizioni', {
    schema: {
      body: {
        type: 'object', required: ['visioni'],
        properties: { visioni: { type: 'array', maxItems: 2000, items: { type: 'object', required: ['id', 'stato', 'episodio', 'iniziata_il', 'finita_il', 'vista_il'],
          properties: { id: { type: 'integer' }, stato: statoSchema, episodio: { type: 'integer', minimum: 0 }, iniziata_il: data, finita_il: data, vista_il: data } } } },
      },
    },
  }, async (r) => {
    for (const { id, ...p } of r.body.visioni) ripristina(db, id, p)
    return { ok: true }
  })
  app.put<{ Body: { visioni: number[]; anno: number | null } }>('/api/statistiche/anno', {
    schema: {
      body: {
        type: 'object', required: ['visioni', 'anno'],
        properties: { visioni: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 2000 }, anno: { type: ['integer', 'null'], minimum: 1960 } },
      },
    },
  }, async (r) => ({ aggiornate: impostaAnno(db, r.body.visioni, r.body.anno) }))

  // Posizione del video guardato nell'app; `visto` quando l'episodio è stato segnato.
  app.post<Id & { Body: { episodio?: number; speciale?: number; secondi: number; durata: number } }>('/api/visioni/:id/video', {
    bodyLimit: 4096,
    schema: {
      params,
      body: {
        type: 'object', required: ['secondi', 'durata'], oneOf: [{ required: ['episodio'] }, { required: ['speciale'] }],
        properties: { episodio: { type: 'integer', minimum: 1 }, speciale: { type: 'integer', minimum: 1 }, secondi: { type: 'number', minimum: 0, maximum: 1e6 }, durata: { type: 'number', minimum: 1, maximum: 1e6 } },
      },
    },
  }, async (r) => {
    const { speciale, secondi, durata } = r.body
    const episodio = numeroDi(r.body)!
    riproduzione.registra({ visione: r.params.id, episodio, secondi, durata })
    if (speciale) return { visto: riproduzione.specialeVisto(r.params.id, speciale)?.visto ?? false }
    const v = db.prepare('SELECT episodio FROM visione WHERE id = ?').get(r.params.id) as { episodio: number } | undefined
    return { visto: v !== undefined && v.episodio >= episodio }
  })

  app.delete<Id>('/api/visioni/:id', { schema: { params } }, async (r) => {
    eliminaVisione(db, r.params.id)
    return { ok: true }
  })

  app.post<{ Body: { nome: string } }>('/api/amici', { schema: { body: corpoNome } }, async (r) =>
    db.prepare('INSERT INTO amico (nome) VALUES (?) RETURNING id, nome').get(r.body.nome.trim()))

  app.patch<Id & { Body: { nome: string } }>('/api/amici/:id', { schema: { params, body: corpoNome } }, async (r) => {
    db.prepare('UPDATE amico SET nome = ? WHERE id = ?').run(r.body.nome.trim(), r.params.id)
    return { ok: true }
  })

  app.delete<Id>('/api/amici/:id', { schema: { params } }, async (r) => {
    db.prepare('DELETE FROM amico WHERE id = ?').run(r.params.id)
    amicoEliminato()
    return { ok: true }
  })

  app.post<{ Body: string }>('/api/confronta', async (r) => {
    if (typeof r.body !== 'string') throw new ErroreDati('Invia un file XML')
    return confronta(db, r.body)
  })

  app.post<{ Body: { xml: string; campi: { malId: number; campo: Campo }[]; nuovi: number[] } }>('/api/applica', {
    schema: {
      body: {
        type: 'object', required: ['xml', 'campi', 'nuovi'],
        properties: {
          xml: { type: 'string' },
          campi: {
            type: 'array',
            items: {
              type: 'object', required: ['malId', 'campo'],
              properties: { malId: { type: 'integer' }, campo: { type: 'string', enum: [...CAMPI] } },
            },
          },
          nuovi: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  }, async (r) => applica(db, r.body.xml, r.body, cerca))

  app.get('/api/archivio', async () => leggiArchivio(db, disco.percorsi))

  app.post('/api/archivio/scansiona', async () => {
    await scansionaTutto(db, disco)
    return leggiArchivio(db, disco.percorsi)
  })

  app.put<{ Body: { scelte: { gruppo: string; animeId: number | null }[] } }>('/api/archivio/abbinamenti', {
    schema: {
      body: {
        type: 'object', required: ['scelte'],
        properties: {
          scelte: {
            type: 'array',
            items: {
              type: 'object', required: ['gruppo', 'animeId'],
              properties: { gruppo: { type: 'string' }, animeId: { type: ['integer', 'null'] } },
            },
          },
        },
      },
    },
  }, async (r) => {
    abbina(db, r.body.scelte)
    return leggiArchivio(db, disco.percorsi)
  })

  app.post<{ Body: { gruppo: string } }>('/api/archivio/annulla', {
    schema: { body: { type: 'object', required: ['gruppo'], properties: { gruppo: { type: 'string' } } } },
  }, async (r) => {
    annullaAbbinamento(db, r.body.gruppo)
    return leggiArchivio(db, disco.percorsi)
  })

  app.get<Id & { Querystring: { serie: string; etichette: boolean } }>('/api/anime/:id/rinomina', {
    schema: {
      params,
      querystring: { type: 'object', properties: { serie: { type: 'string', maxLength: 150, default: '' }, etichette: { type: 'boolean', default: true } } },
    },
  }, async (r) => anteprima(db, disco, r.params.id, r.query))

  app.post<Id & { Body: { file: { id: number; nome: string }[] } }>('/api/anime/:id/rinomina', {
    schema: {
      params,
      body: {
        type: 'object', required: ['file'],
        properties: {
          file: {
            type: 'array', minItems: 1, maxItems: 5000,
            items: { type: 'object', required: ['id', 'nome'], properties: { id: { type: 'integer' }, nome: { type: 'string', maxLength: 240 } } },
          },
        },
      },
    },
  }, async (r) => rinomina(db, disco, r.params.id, r.body.file))

  app.post<Id>('/api/rinomina/:id/annulla', { schema: { params } }, async (r) => (lottoVideo(db, r.params.id) ? annullaVideo : annullaRinomina)(db, disco, r.params.id))

  // Film e serie nelle cartelle aggiuntive.
  app.get<Id & { Querystring: { serie: string; dividi: boolean } }>('/api/anime/:id/rinomina-video', {
    schema: { params, querystring: { type: 'object', properties: { serie: { type: 'string', maxLength: 150, default: '' }, dividi: { type: 'boolean', default: false } } } },
  }, async (r) => anteprimaVideo(db, disco, r.params.id, r.query))

  app.post<Id & { Body: { file: { id: number; nome: string }[]; dividi: boolean } }>('/api/anime/:id/rinomina-video', {
    schema: {
      params,
      body: {
        type: 'object', required: ['file'],
        properties: {
          dividi: { type: 'boolean', default: false },
          file: { type: 'array', maxItems: 5000, items: { type: 'object', required: ['id', 'nome'], properties: { id: { type: 'integer' }, nome: { type: 'string', maxLength: 240 } } } },
        },
      },
    },
  }, async (r) => rinominaVideo(db, disco, r.params.id, r.body))

  const riordinabile = {
    body: {
      type: 'object', required: ['cartella'],
      properties: {
        cartella: { type: 'string', minLength: 1, maxLength: 300 }, serie: { type: 'string', maxLength: 150 }, etichette: { type: 'boolean' }, firma: { type: 'string', maxLength: 64 },
        voci: { type: 'object', maxProperties: 500, propertyNames: { pattern: '^\\d+$' }, additionalProperties: { anyOf: [{ type: 'integer', minimum: 1, maximum: 99 }, { type: 'string', enum: ['extra', 'fermo'] }] } },
      },
    },
  }
  app.get('/api/riordino', async () => riordino.elenco())
  app.post<{ Body: Scelte & { cartella: string } }>('/api/riordino/anteprima', { schema: riordinabile }, async (r) => riordino.anteprima(r.body.cartella, r.body))
  app.post<{ Body: Scelte & { cartella: string; firma?: string } }>('/api/riordino', { schema: { body: { ...riordinabile.body, required: ['cartella', 'firma'] } } }, async (r) => riordino.riordina(r.body.cartella, r.body))
  app.post<Id>('/api/riordino/:id/annulla', { schema: { params } }, async (r) => riordino.annulla(r.params.id))

  app.get<Id & { Querystring: { cartella?: string; serie?: string; etichette?: boolean } }>('/api/anime/:id/archivia', {
    schema: {
      params,
      querystring: { type: 'object', properties: { cartella: { type: 'string', maxLength: 300 }, serie: { type: 'string', maxLength: 150 }, etichette: { type: 'boolean' } } },
    },
  }, async (r) => archiviazione.anteprima(r.params.id, r.query))

  app.put<Id & { Body: Destinazione & { sposta: boolean; nonVisti?: boolean; riordina?: boolean } }>('/api/anime/:id/archivia', {
    schema: {
      params,
      body: {
        type: 'object', required: ['cartella', 'serie', 'etichette', 'auto', 'sposta'],
        properties: { cartella: { type: 'string', maxLength: 300 }, serie: { type: 'string', maxLength: 150 }, etichette: { type: 'boolean' }, auto: { type: 'boolean' }, sposta: { type: 'boolean' }, nonVisti: { type: 'boolean' }, riordina: { type: 'boolean' } },
      },
    },
  }, async (r) => archiviazione.imposta(r.params.id, r.body))

  app.get('/api/spostamenti', async () => ({ righe: archiviazione.tutti() }))
  for (const azione of ['annulla', 'riprova', 'lascia'] as const) {
    app.post<Id>(`/api/spostamenti/:id/${azione}`, { schema: { params } }, async (r) => {
      archiviazione[azione](r.params.id)
      return { ok: true }
    })
  }

  app.get<{ Querystring: { q: string } }>('/api/file', {
    schema: { querystring: { type: 'object', required: ['q'], properties: { q: { type: 'string', maxLength: 300 } } } },
  }, async (r) => cercaFile(db, r.query.q))

  app.put<Id & { Body: { animeId: number | null; episodio: number | null } }>('/api/file/:id/anime', {
    schema: {
      params,
      body: {
        type: 'object', required: ['animeId', 'episodio'],
        properties: { animeId: { type: ['integer', 'null'] }, episodio: { type: ['integer', 'null'], minimum: 1, maximum: 5000 } },
      },
    },
  }, async (r) => ({ episodio: collegaFile(db, r.params.id, r.body) }))

  app.post<Id & { Body: { come: 'video' | 'cartella'; visione?: number; episodio?: number; speciale?: number } }>('/api/file/:id/apri', {
    schema: { params, body: { type: 'object', required: ['come'], properties: { come: { type: 'string', enum: ['video', 'cartella'] }, visione: { type: 'integer' }, episodio: { type: 'integer', minimum: 1 }, speciale: { type: 'integer', minimum: 1 } } } },
  }, async (r) => {
    const { come, visione } = r.body, episodio = numeroDi(r.body)
    const segui = visione && episodio ? { visione, episodio, inizio: riproduzione.inizio(visione, episodio) } : undefined
    return { ok: true, seguito: await apriFile(db, disco, r.params.id, come, segui) }
  })

  app.put<Id & { Body: { titolo: string } }>('/api/anime/:id/titolo', {
    schema: { params, body: { type: 'object', required: ['titolo'], properties: { titolo: { type: 'string', maxLength: 300 } } } },
  }, async (r) => {
    leggiScheda(db, r.params.id)
    impostaTitolo(db, r.params.id, r.body.titolo)
    return { ok: true }
  })

  app.put<Id & { Body: { testo: string } }>('/api/anime/:id/sinossi', {
    schema: { params, body: { type: 'object', required: ['testo'], properties: { testo: { type: 'string', maxLength: 10000 } } } },
  }, async (r) => {
    leggiScheda(db, r.params.id)
    impostaSinossi(db, r.params.id, r.body.testo)
    return { ok: true }
  })

  app.put<Id & { Body: { url: string; primo: number | null } }>('/api/anime/:id/tmdb', {
    schema: {
      params,
      body: {
        type: 'object', required: ['url', 'primo'],
        properties: { url: { type: 'string', maxLength: 500 }, primo: { type: ['integer', 'null'], minimum: 1, maximum: 5000 } },
      },
    },
  }, async (r) => {
    leggiScheda(db, r.params.id)
    impostaTmdb(db, r.params.id, r.body)
    await testi.uno(r.params.id)
    return { episodi: (testiDi(db, r.params.id).episodi).length }
  })

  app.put<Id & { Body: { testo: string; primo: number | null } }>('/api/anime/:id/titoli-episodi', {
    schema: {
      params,
      body: {
        type: 'object', required: ['testo', 'primo'],
        properties: { testo: { type: 'string', maxLength: 1_000_000 }, primo: { type: ['integer', 'null'], minimum: 1, maximum: 5000 } },
      },
    },
  }, async (r) => ({ titoli: impostaTitoliEpisodi(db, r.params.id, r.body) }))

  // ---------- Altri video ----------
  const statoAltri = () => ({
    ricerca: altri.stato(), opere: elencoOpere(db),
    radici: disco.altre.map((nome) => {
      const s = db.prepare('SELECT letta_il, errore FROM scansione WHERE luogo = ?').get(`@${nome}`) as { letta_il: number | null; errore: string | null } | undefined
      return { nome, scrivibile: disco.scrivibili.includes(nome), letta_il: s?.letta_il ?? null, errore: s?.errore ?? null }
    }),
  })
  const tipoSchema = { type: 'string', enum: [...TIPI] } as const
  const tmdbSchema = { type: 'object', required: ['tipo', 'id'], properties: { tipo: { type: 'string', enum: ['tv', 'movie'] }, id: { type: 'integer' } } } as const
  const chiavi = { type: 'array', items: { type: 'string', maxLength: 1000 }, maxItems: 5000 } as const
  const testoLibero = { type: 'string', maxLength: 300 } as const
  app.get('/api/altri', async () => statoAltri())
  app.get('/api/altri/stato', async () => altri.stato())
  app.post('/api/altri/scansiona', async () => { await scansionaTutto(db, disco); return statoAltri() })
  app.post<{ Body: { chiavi?: string[] } }>('/api/altri/cerca', { schema: { body: { type: 'object', properties: { chiavi } } } }, async (r) => {
    if (!altri.stato().chiave) throw new ErroreDati('Prima aggiungi la chiave TMDB da Impostazioni')
    void altri.cerca(r.body.chiavi)
    await new Promise((ok) => setTimeout(ok, 50))
    return altri.stato()
  })
  app.get<{ Querystring: { q: string; tipo: 'tv' | 'movie' } }>('/api/altri/trova', {
    schema: { querystring: { type: 'object', required: ['q', 'tipo'], properties: { q: testoLibero, tipo: { type: 'string', enum: ['tv', 'movie'] } } } },
  }, async (r) => (r.query.q.trim() ? altri.cercaTesto(r.query.q.trim(), r.query.tipo) : []))
  app.post<{ Body: { scelte: Scelta[] } }>('/api/altri/conferma', {
    schema: {
      body: {
        type: 'object', required: ['scelte'],
        properties: { scelte: { type: 'array', minItems: 1, maxItems: 2000, items: { type: 'object', required: ['chiave', 'come'], properties: {
          chiave: { type: 'string', maxLength: 1000 }, come: { type: 'string', enum: ['tmdb', 'mano', 'anime', 'scheda'] }, tipo: tipoSchema, tmdb: tmdbSchema,
          titolo: testoLibero, animeId: { type: 'integer' }, anilistId: { type: 'integer' },
        } } } },
      },
    },
  }, async (r) => altri.conferma(r.body.scelte))
  app.post<{ Body: { chiavi: string[]; come: 'dopo' | 'ignorata' | 'cercata' } }>('/api/altri/segna', {
    schema: { body: { type: 'object', required: ['chiavi', 'come'], properties: { chiavi, come: { type: 'string', enum: ['dopo', 'ignorata', 'cercata'] } } } },
  }, async (r) => { altri.segna(r.body.chiavi, r.body.come); return { ok: true } })
  app.post<{ Body: { gruppi: string[]; si: boolean } }>('/api/altri/gruppi', {
    schema: { body: { type: 'object', required: ['gruppi', 'si'], properties: { gruppi: chiavi, si: { type: 'boolean' } } } },
  }, async (r) => { altri.gruppi(r.body.gruppi, r.body.si); return leggiArchivio(db, disco.percorsi) })
  app.post<{ Body: { tipo: Tipo; titolo?: string; serie?: boolean; tmdb?: { tipo: 'tv' | 'movie'; id: number }; stato: Stato } }>('/api/altri', {
    schema: { body: { type: 'object', required: ['tipo', 'stato'], properties: { tipo: tipoSchema, titolo: testoLibero, serie: { type: 'boolean' }, tmdb: tmdbSchema, stato: statoSchema } } },
  }, async (r) => altri.crea(r.body))
  app.patch<Id & { Body: Parameters<Altri['modifica']>[1] }>('/api/altri/:id', {
    schema: {
      params,
      body: { type: 'object', additionalProperties: false, properties: {
        tipo: tipoSchema, titolo: testoLibero, anno: { type: ['integer', 'null'], minimum: 1880, maximum: 2100 }, copertina: { type: ['string', 'null'], maxLength: 1000 }, sinossi: { type: 'string', maxLength: 10000 },
        stagioni: { type: 'array', maxItems: 100, items: { type: 'object', required: ['numero', 'episodi'], properties: { numero: { type: 'integer', minimum: 1, maximum: 100 }, episodi: { type: ['integer', 'null'], minimum: 0, maximum: 2000 } } } },
      } },
    },
  }, async (r) => { altri.modifica(r.params.id, r.body); return { ok: true } })
  app.put<Id & { Body: { url: string } }>('/api/altri/:id/tmdb', {
    schema: { params, body: { type: 'object', required: ['url'], properties: { url: { type: 'string', maxLength: 500 } } } },
  }, async (r) => { await altri.collegaTmdb(r.params.id, r.body.url); return { ok: true } })
  app.post<Id>('/api/altri/:id/scollega', { schema: { params } }, async (r) => { altri.scollega(r.params.id); return { ok: true } })

  app.get('/api/mancanti', async () => leggiMancanti(db))

  app.put<Id & { Body: { ignorato: boolean } }>('/api/mancanti/:id', {
    schema: { params, body: { type: 'object', required: ['ignorato'], properties: { ignorato: { type: 'boolean' } } } },
  }, async (r) => {
    ignoraMancante(db, r.params.id, r.body.ignorato)
    return { ok: true }
  })

  // ---------- Video che nel browser non vanno ----------
  app.get('/api/compatibilita', async () => o.elenco?.stato() ?? { ...statoProblemi(db), errore: null })

  // La chiave resta sul server: al browser si dice solo se c'è.
  app.get('/api/impostazioni', async () => ({
    tmdb: testi.stato(),
    ...db.prepare(`SELECT (SELECT count(*) FROM anime WHERE tipo = 'anime') AS anime,
      (SELECT count(*) FROM tmdb t JOIN anime a ON a.id = t.anime_id WHERE a.tipo = 'anime' AND COALESCE(sinossi_scelta, t.sinossi) IS NOT NULL) AS conSinossi,
      (SELECT count(DISTINCT anime_id) FROM episodio WHERE anime_id IN (SELECT id FROM anime WHERE tipo = 'anime')) AS conEpisodi`).get(),
  }))

  app.put<{ Body: { chiave: string } }>('/api/impostazioni/tmdb', {
    schema: { body: { type: 'object', required: ['chiave'], properties: { chiave: { type: 'string', maxLength: 1000 } } } },
  }, async (r) => {
    await testi.impostaChiave(r.body.chiave)
    return { ok: true }
  })

  app.post('/api/impostazioni/tmdb/aggiorna', async () => {
    testi.aggiorna().catch((e) => console.error('Testi italiani non aggiornati:', e.message))
    await Promise.resolve()
    return { ok: true }
  })

  // Il codice di AniList resta sul server, come la chiave TMDB.
  if (o.sincro) {
    const s = o.sincro
    const siNo = { type: 'boolean' } as const
    app.get('/api/anilist', async () => s.stato())
    app.put<{ Body: { codice: string } }>('/api/anilist/codice', {
      schema: { body: { type: 'object', required: ['codice'], properties: { codice: { type: 'string', maxLength: 5000 } } } },
    }, async (r) => {
      await s.collega(r.body.codice)
      void s.sincronizza()
      return s.stato()
    })
    app.delete('/api/anilist', async () => { s.scollega(); return s.stato() })
    app.get('/api/anilist/anteprima', async () => s.anteprima())
    app.post<{ Body: { nuovi: number[]; voti: boolean; privato: boolean } }>('/api/anilist/avvia', {
      schema: {
        body: {
          type: 'object', required: ['nuovi', 'voti', 'privato'],
          properties: { nuovi: { type: 'array', items: { type: 'integer' }, maxItems: 5000 }, voti: siNo, privato: siNo },
        },
      },
    }, async (r) => { await s.avvia(r.body); return s.stato() })
    app.put<{ Body: { voti?: boolean; privato?: boolean } }>('/api/anilist/opzioni', {
      schema: { body: { type: 'object', properties: { voti: siNo, privato: siNo } } },
    }, async (r) => { await s.imposta(r.body); return s.stato() })
    app.post<{ Body: { molte: boolean } }>('/api/anilist/sincronizza', {
      schema: { body: { type: 'object', required: ['molte'], properties: { molte: siNo } } },
    }, async (r) => { void s.sincronizza(r.body.molte); return s.stato() })
    app.post<Id & { Body: { come: 'elimina' | 'rimetti' } }>('/api/anilist/voci/:id', {
      schema: { params, body: { type: 'object', required: ['come'], properties: { come: { type: 'string', enum: ['elimina', 'rimetti'] } } } },
    }, async (r) => { await s.risolvi(r.params.id, r.body.come); return s.stato() })
  }

  app.post('/api/aggiorna', async () => ({ aggiornate: await aggiornaSchede(db, cerca, 0) }))

  if (existsSync(o.dist)) app.register(statici, { root: o.dist })
  return app
}

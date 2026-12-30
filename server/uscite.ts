import { XMLParser } from 'fast-xml-parser'
import { transazione, type DB } from './db.ts'
import { leggiSiti } from './siti.ts'
import { TITOLO } from './titoli.ts'

/*
 * Nuovi episodi, dai feed RSS dei siti (AnimeUnity non ne ha: si legge l'elenco JSON della sua pagina iniziale).
 * Il feed dice solo il nome della serie: l'ID AniList si legge una volta sola dalla sua pagina, così l'abbinamento è esatto.
 */

export type Scarica = (url: string) => Promise<{ testo: string; url: string }>
export interface VoceFeed { serie: string; pagina: string; episodio: number; nome: string; dub: boolean; uscito: number }
export interface Nuovo { episodio: number; dub: boolean; uscito_il: number; siti: { nome: string; url: string }[] }

const GIORNO = 86_400_000
/** Dopo una settimana il segnale si toglie da solo: resta il conteggio degli episodi da vedere. */
const FRESCO = 7 * GIORNO
const RIPROVA = 6 * 3_600_000

interface EpisodioUnity { id: number; language: string; is_hidden: boolean; episode: { number: string; anime: { id: number; slug: string; title: string } } }

/** Sub e doppiato hanno la stessa pagina: il parametro li tiene distinti. La data non c'è, quindi vale quella della prima lettura. */
function leggiUnity(testo: string): VoceFeed[] {
  let dati: EpisodioUnity[]
  try { dati = JSON.parse(testo).data } catch { throw new Error("l'elenco non è leggibile") }
  if (!Array.isArray(dati)) throw new Error("l'elenco non è leggibile")
  return dati.flatMap((x) => {
    const a = x?.episode?.anime
    const episodio = numeroEpisodio(String(x?.episode?.number))
    if (!a || x.is_hidden || !episodio || !['jpn', 'chn', 'kor', 'ita'].includes(x.language)) return []
    if (![a.id, x.id].every(Number.isInteger) || !/^[\w.-]+$/.test(a.slug)) return []
    const dub = x.language === 'ita'
    const pagina = `/anime/${a.id}-${a.slug}`
    return [{ serie: pagina + (dub ? '?lingua=ita' : ''), pagina: `${pagina}/${x.id}`, episodio, nome: String(a.title), dub, uscito: Date.now() }]
  })
}

const FEED: Record<string, { rotta: string; tutto?: (testo: string) => VoceFeed[]; leggi?: (x: Record<string, unknown>) => { serie?: string; numero: string } }> = {
  animeworld: {
    rotta: '/rss/episodes',
    leggi: (x) => ({ serie: /^\/play\/[\w.-]+/.exec(percorso(x.link))?.[0], numero: String(x['episode:number'] ?? '') }),
  },
  animesaturn: {
    rotta: '/rss/episodes',
    leggi: (x) => {
      const nome = /^\/episode\/([\w.-]+)\//.exec(percorso(x.link))?.[1]
      return { serie: nome && `/anime/${nome}`, numero: / - Episodio ([\d.,-]+)$/.exec(String(x.title))?.[1] ?? '' }
    },
  },
  animeunity: { rotta: '/api/home/latest-episodes?per_page=20&page=1', tutto: leggiUnity },
}
const percorso = (u: unknown) => URL.parse(String(u))?.pathname ?? ''
/** "11-12" è un doppio episodio: vale l'ultimo. Gli intermedi come 9.5 non contano nell'avanzamento. */
const numeroEpisodio = (n: string) => /^\d+(-\d+)?$/.test(n) ? Number(n.split('-').at(-1)) : 0

const scaricaDavvero: Scarica = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'anime-list/1.0' }, signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new Error(`risposta ${r.status}`)
  return { testo: await r.text(), url: r.url }
}

const xml = new XMLParser({ parseTagValue: false, isArray: (n) => n === 'item' })

export function leggiFeed(sito: string, testo: string): VoceFeed[] {
  const { tutto, leggi } = FEED[sito]
  if (tutto) return tutto(testo)
  const canale = xml.parse(testo)?.rss?.channel
  if (!canale) throw new Error('il feed non è leggibile')
  return ((canale.item ?? []) as Record<string, unknown>[]).flatMap((x) => {
    const { serie, numero } = leggi!(x)
    const uscito = Date.parse(String(x.pubDate))
    const episodio = numeroEpisodio(numero)
    if (!serie || !episodio || Number.isNaN(uscito)) return []
    const nome = String(x['anime:name'] ?? x.category ?? x.title)
    return [{ serie, pagina: percorso(x.link), episodio, nome, dub: String(x['anime:dub']) === 'true' || /\(ITA\)/i.test(nome), uscito }]
  })
}

/** La pagina "ultimi episodi" di AnimeWorld: arriva più indietro del feed, ma non dice quando sono usciti. */
export function leggiAggiornati(html: string, uscito: number): VoceFeed[] {
  return html.split('<div class="item">').slice(1).flatMap((x) => {
    const [, serie, id] = /href="(\/play\/[\w.-]+)\/([\w-]+)"/.exec(x) ?? []
    const episodio = numeroEpisodio(/class="ep">\s*Ep ([\d.,-]+)/.exec(x)?.[1] ?? '')
    if (!id || !episodio) return []
    return [{ serie, pagina: `${serie}/${id}`, episodio, nome: / alt="([^"]*)"/.exec(x)?.[1] ?? serie, dub: x.includes('class="dub"'), uscito }]
  })
}

export function leggiId(html: string): { anilist: number | null; mal: number | null } {
  const id = (r: RegExp) => { const m = r.exec(html)?.[1]; return m ? Number(m) : null }
  return { anilist: id(/anilist\.co\/anime\/(\d+)/), mal: id(/myanimelist\.net\/anime\/(\d+)/) }
}

export function creaUscite(db: DB, { scarica = scaricaDavvero, pausa = 1500 }: { scarica?: Scarica; pausa?: number } = {}) {
  const stato = new Map<string, { letto_il: number | null; errore: string | null }>()
  let inCorso: Promise<void> | null = null
  /** Finché l'app è spenta il feed scorre: all'avvio, e quando non si riaggancia alle voci già lette, si recupera il resto. */
  let recuperato = false

  function registra(id: string, voci: VoceFeed[]) {
    const ora = Date.now()
    transazione(db, () => {
      const s = db.prepare('INSERT INTO serie_sito (sito, serie, nome, dub) VALUES (?,?,?,?) ON CONFLICT(sito, serie) DO UPDATE SET nome=excluded.nome, dub=excluded.dub')
      const u = db.prepare('INSERT INTO uscita (sito, serie, episodio, pagina, uscito_il) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING')
      for (const v of voci) {
        s.run(id, v.serie, v.nome, Number(v.dub))
        u.run(id, v.serie, v.episodio, v.pagina, Math.min(v.uscito, ora))
      }
    })
  }

  async function recupera(id: string, base: string, uscito: number) {
    for (let p = 1; p <= 3; p++) {
      const voci = leggiAggiornati((await scarica(`${base}/updated?page=${p}`)).testo, uscito)
      if (!voci.length) throw new Error('pagina non leggibile')
      registra(id, voci)
      await new Promise((ok) => setTimeout(ok, pausa))
    }
  }

  async function sito(id: string, nome: string, base: string) {
    const r = await scarica(base + FEED[id].rotta)
    const voci = leggiFeed(id, r.testo)
    // I siti cambiano spesso dominio: si segue solo se il nome resta lo stesso e il feed c'è.
    const host = URL.parse(r.url)?.hostname
    if (host && host !== new URL(base).hostname && host.split('.').at(-2) === id) {
      db.prepare('INSERT INTO sito (id, dominio) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET dominio=excluded.dominio').run(id, host)
      base = `https://${host}`
    }
    const nota = db.prepare('SELECT 1 FROM uscita WHERE sito = ? AND serie = ? AND episodio = ?')
    if (id === 'animeworld' && !voci.some((v) => nota.get(id, v.serie, v.episodio))) recuperato = false
    registra(id, voci)
    if (id === 'animeworld' && !recuperato && voci.length) {
      // Sono usciti prima della voce più vecchia del feed. Se la pagina non si legge il feed vale comunque, e si riprova al giro dopo.
      try { await recupera(id, base, Math.min(...voci.map((v) => v.uscito))); recuperato = true } catch { /* al prossimo giro */ }
    }
    const ora = Date.now()
    const ignote = db.prepare('SELECT serie FROM serie_sito WHERE sito = ? AND anilist_id IS NULL AND mal_id IS NULL AND provata_il < ?').all(id, ora - RIPROVA) as { serie: string }[]
    let guasti = 0
    for (const { serie } of ignote) {
      if (guasti === 3) throw new Error(`${nome} non mostra le pagine delle serie`)
      try {
        const { anilist, mal } = leggiId((await scarica(base + serie)).testo)
        db.prepare('UPDATE serie_sito SET anilist_id = ?, mal_id = ?, provata_il = ? WHERE sito = ? AND serie = ?').run(anilist, mal, Date.now(), id, serie)
        guasti = 0
      } catch {
        guasti++
        db.prepare('UPDATE serie_sito SET provata_il = ? WHERE sito = ? AND serie = ?').run(Date.now(), id, serie)
      }
      await new Promise((ok) => setTimeout(ok, pausa))
    }
  }

  return {
    aggiorna(): Promise<void> {
      inCorso ??= Promise.all(leggiSiti(db).filter((s) => s.id in FEED).map((s) => sito(s.id, s.nome, s.base).then(
        () => { stato.set(s.id, { letto_il: Date.now(), errore: null }) },
        (e: Error) => { stato.set(s.id, { letto_il: stato.get(s.id)?.letto_il ?? null, errore: e.message }) },
      ))).then(() => { db.prepare('DELETE FROM uscita WHERE uscito_il < ?').run(Date.now() - 60 * GIORNO) }).finally(() => { inCorso = null })
      return inCorso
    },
    stato: () => leggiSiti(db).filter((s) => s.id in FEED).map((s) => ({ id: s.id, nome: s.nome, dominio: new URL(s.base).hostname, letto_il: null, errore: null, ...stato.get(s.id) })),
  }
}
export type Uscite = ReturnType<typeof creaUscite>

interface Riga { anime_id: number; episodio: number; dub: number; uscito_il: number; sito: string; pagina: string }

/** Aggiunge a ogni visione l'ultimo episodio uscito da poco e non ancora visto, nelle lingue in cui la si guarda: con sottotitolato e doppiato insieme vale il primo che esce. */
/** L'ultimo episodio sottotitolato visto sui siti: il calendario di AniList può essere in ritardo. */
export const ultimoSuiSiti = (db: DB, animeId: number) => (db.prepare(`SELECT max(u.episodio) AS n
  FROM uscita u JOIN serie_sito s ON s.sito = u.sito AND s.serie = u.serie JOIN anime a ON a.anilist_id = s.anilist_id OR (s.anilist_id IS NULL AND a.mal_id = s.mal_id)
  WHERE a.id = ? AND s.dub = 0 AND (a.episodi IS NULL OR u.episodio <= a.episodi)`).get(animeId) as { n: number | null }).n

export function conUscite<V extends {
  anime_id: number; stato: string; episodio: number; lingue: string[]
  anime: { episodi: number | null; usciti: number | null; stato_uscita: string | null }
}>(db: DB, visioni: V[], ora = Date.now()): (V & { nuovo: Nuovo | null })[] {
  const siti = new Map(leggiSiti(db).map((s) => [s.id as string, s]))
  // AnimeWorld è il sito principale, gli altri sono di riserva.
  const ordine = [...siti.keys()]
  const righe = new Map<number, Riga[]>()
  for (const r of db.prepare(`SELECT a.id AS anime_id, u.episodio, s.dub, u.uscito_il, u.sito, u.pagina
    FROM uscita u JOIN serie_sito s ON s.sito = u.sito AND s.serie = u.serie
    JOIN anime a ON a.anilist_id = s.anilist_id OR (s.anilist_id IS NULL AND a.mal_id = s.mal_id)
    ORDER BY u.episodio DESC, u.uscito_il`).all() as unknown as Riga[]) righe.set(r.anime_id, [...(righe.get(r.anime_id) ?? []), r])

  return visioni.map((v) => {
    const ita = v.lingue.includes('ita')
    const versioni = ita && v.lingue.length === 1 ? [true] : ita ? [false, true] : [false]
    // Una numerazione oltre il totale appartiene a un'altra stagione unita sul sito.
    const valide = (righe.get(v.anime_id) ?? []).filter((r) => versioni.includes(Boolean(r.dub)) && (v.anime.episodi === null || r.episodio <= v.anime.episodi))
    const sub = valide.find((r) => !r.dub)
    // Il calendario di AniList può essere in ritardo rispetto al sito.
    const usciti = sub ? Math.max(v.anime.usciti ?? 0, sub.episodio) : v.anime.usciti
    const anime = { ...v.anime, usciti }
    // Un vecchio episodio ricaricato di una serie finita non è una novità; il doppiaggio invece arriva anche dopo anni.
    const vecchio = v.anime.stato_uscita === 'FINISHED' && sub?.episodio !== v.anime.episodi
    const [ultima] = vecchio ? valide.filter((r) => r.dub) : valide
    const dub = Boolean(ultima?.dub)
    if (!ultima || v.stato !== 'in_corso' || ultima.episodio <= v.episodio || ora - ultima.uscito_il > FRESCO) return { ...v, anime, nuovo: null }
    return {
      ...v, anime,
      nuovo: {
        episodio: ultima.episodio, dub, uscito_il: ultima.uscito_il,
        siti: valide.filter((r) => r.episodio === ultima.episodio && r.dub === ultima.dub).sort((a, b) => ordine.indexOf(a.sito) - ordine.indexOf(b.sito))
          .map((r) => ({ nome: siti.get(r.sito)!.nome, url: siti.get(r.sito)!.base + r.pagina })),
      },
    }
  })
}

/** Prepara un solo avviso per tutto ciò che non è ancora stato segnalato. `fatto` si chiama quando è arrivato. */
export function daAvvisare(db: DB, visioni: { anime_id: number; nuovo: Nuovo | null }[]): { titolo: string; testo: string; fatto: () => void } | null {
  const gia = db.prepare('SELECT 1 FROM avviso WHERE anime_id = ? AND episodio = ? AND dub = ?')
  const nuovi = new Map(visioni.flatMap((v) => v.nuovo && !gia.get(v.anime_id, v.nuovo.episodio, Number(v.nuovo.dub))
    ? [[`${v.anime_id}|${v.nuovo.dub}`, { id: v.anime_id, ...v.nuovo }] as const] : []))
  if (!nuovi.size) return null
  const nome = db.prepare(`SELECT ${TITOLO} AS titolo FROM anime a WHERE a.id = ?`)
  const righe = [...nuovi.values()].sort((a, b) => b.uscito_il - a.uscito_il)
    .map((n) => ({ ...n, titolo: (nome.get(n.id) as { titolo: string }).titolo }))
  return {
    titolo: righe.length === 1 ? righe[0].titolo : `${righe.length} nuovi episodi`,
    testo: righe.length === 1 ? `È uscito l'episodio ${righe[0].episodio}${righe[0].dub ? ' in italiano' : ''}`
      : righe.slice(0, 3).map((r) => `${r.titolo}: ep. ${r.episodio}`).join('\n') + (righe.length > 3 ? `\ne altri ${righe.length - 3}` : ''),
    fatto: () => {
      const i = db.prepare('INSERT OR IGNORE INTO avviso (anime_id, episodio, dub, il) VALUES (?,?,?,?)')
      for (const r of righe) i.run(r.id, r.episodio, Number(r.dub), Date.now())
    },
  }
}

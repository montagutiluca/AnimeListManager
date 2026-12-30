import { basename, dirname, extname, join } from 'node:path'
import { transazione, type DB } from './db.ts'
import { chiaveGruppo, inEsclusiva } from './archivio.ts'
import type { Disco, Luogo } from './disco.ts'
import { titoliIncollati } from './titoliEpisodi.ts'
import { ErroreDati } from './errori.ts'
import { dividiTitolo, leggiPercorso, pezziNome, VIDEO } from './nomi.ts'
import { leggiStagioni, stagioneDi } from './stagioniVideo.ts'
import { TITOLO } from './titoli.ts'

/*
 * Rinomina dei file collegati. Cambia solo il nome: mai la cartella, mai sopra un file esistente.
 * Ogni modifica viene scritta nel registro prima di toccare il disco, così si può sempre annullare.
 */

interface File {
  id: number; luogo: Luogo; percorso: string; gruppo: string; episodio: number | null; extra: number
  /** Episodio dell'anime a cui il file è collegato: in un file collegato da solo può non essere quello scritto nel nome. */
  collegato: number
  da: number; scarto: number; singolo: number; titolo: string | null; inglese: number | null
  /** Solo per le serie che non sono anime, che hanno più stagioni nella stessa scheda. */
  stagione: number | null
}

const fileDellAnime = (db: DB, animeId: number): File[] => {
  const stagioni = leggiStagioni(db, animeId).get(animeId) ?? []
  const file = db.prepare(`SELECT f.id, f.luogo, f.percorso, f.gruppo, f.episodio, f.extra, b.episodio AS collegato, b.da, b.scarto, b.singolo,
    COALESCE(c.titolo, e.titolo) AS titolo, c.titolo IS NULL AND e.titolo_en AS inglese
  FROM collegamento b JOIN file f ON f.id = b.file_id AND (b.singolo OR f.episodio IS NOT NULL)
  LEFT JOIN episodio e ON e.anime_id = b.anime_id AND e.numero = b.episodio
  LEFT JOIN titolo_episodio c ON c.anime_id = b.anime_id AND c.numero = b.episodio
  WHERE b.anime_id = ? AND substr(f.percorso, 1, 1) <> '@' ORDER BY f.luogo DESC, f.episodio, f.percorso`).all(animeId) as unknown as File[]
  // Il numero di stagione si scrive solo se il file è numerato dentro la sua stagione, non di seguito.
  return file.map((f) => {
    const sua = stagioni.length > 1 ? stagioneDi(stagioni, f.collegato) : undefined
    return { ...f, stagione: sua && f.episodio === f.collegato - sua.primo + 1 ? sua.numero : null }
  })
}

/** Toglie ciò che Windows non ammette in un nome. */
export const pulito = (s: string) => s.replace(/\s*:\s*/g, ' - ').replace(/["“”]/g, "'").replace(/[\\/|]/g, '-').replace(/[<>?*\x00-\x1f]/g, '')
  .replace(/\s+/g, ' ').trim()

/** Nome della serie nei file già scritti come "Serie - 01 - Titolo": quello si tiene. */
function serieOrdinata(f: File): string | null {
  const p = pezziNome(basename(f.percorso))!
  return /\S - $/.test(p.prima) && !p.prima.includes('_') && p.serie ? p.serie : null
}

const proponi = (disco: Disco, f: File, predefinito: string, serie: string, etichette: boolean) =>
  componi(disco, f, pezziNome(basename(f.percorso)), serieOrdinata(f) ?? predefinito, serie, etichette)

function componi(disco: Disco, f: File, pezzi: ReturnType<typeof pezziNome>, predefinito: string, serie: string, etichette: boolean): string {
  const letti = pezzi ?? { stagione: null, cifre: '', etichette: [], fino: 0, titolo: '' }
  const p = { ...letti, stagione: letti.stagione ?? f.stagione }
  // "65-66": i numeri in più restano, e resta il titolo già scritto perché quello di un episodio solo non basta.
  const altri = pezzi ? pezzi.fino - Number(pezzi.cifre) : 0
  let nome = pulito(serie) || pulito(predefinito)
  if (p.stagione !== null) nome = dividiTitolo(nome).base || nome
  const numero = (p.stagione !== null ? `${p.stagione}x` : '') + Array.from({ length: altri + 1 }, (_, i) => String(f.episodio! + i).padStart(Math.max(2, p.cifre.length), '0')).join('-')
  const coda = etichette ? p.etichette.map((e) => ` [${e}]`).join('') : ''
  const inizio = `${nome} - ${numero}`
  const testo = altri ? p.titolo : f.titolo
  const titolo = testo ? ` - ${pulito(testo)}` : ''
  // Windows non apre volentieri percorsi oltre 259 caratteri: se serve si accorcia il titolo, tra una parola e l'altra.
  const spazio = Math.min(180, 253 - disco.percorsi[f.luogo].length - dirname(f.percorso).length) - inizio.length - coda.length
  const corto = titolo.length <= spazio ? titolo : titolo.slice(0, Math.max(0, spazio)).replace(/[\s,.;-]*\s\S*$/, '')
  return inizio + corto + coda
}

/** Un file collegato da solo a un altro episodio prende quel numero. Il titolo che ha già resta: era giusto, sbagliato era il numero. */
function rinumera(disco: Disco, f: File, predefinito: string, serie: string, etichette: boolean): string {
  const attuale = basename(f.percorso, extname(f.percorso))
  const p = pezziNome(basename(f.percorso))
  const titolo = (p ? p.titolo : / - (.*\p{L}{2}.*)$/u.exec(attuale.replace(/^.*?(?= - )/, ''))?.[1]) || f.titolo
  return componi(disco, { ...f, episodio: f.collegato, titolo }, p, (p && serieOrdinata(f)) || predefinito, serie, etichette)
}

/** Motivo per cui il nuovo nome non si può usare, oppure null. `vicini` sono i nomi presenti nella cartella. */
function controlla(db: DB, disco: Disco, f: File, nome: string, vicini: string[]): string | null {
  const file = basename(f.percorso)
  const est = extname(file)
  if (!nome || nome !== nome.trim()) return 'Il nome è vuoto o ha spazi ai lati'
  if (/[<>:"/\\|?*\x00-\x1f]/.test(nome)) return 'Il nome contiene caratteri non ammessi: < > : " / \\ | ? *'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(nome) || /^[@$.]/.test(nome)) return 'Questo nome non è ammesso'
  const nuovo = join(dirname(f.percorso), nome + est)
  if ((nome + est).length > 240 || disco.percorsi[f.luogo].length + 1 + nuovo.length > 259) return 'Il nome è troppo lungo'
  if (!vicini.includes(file)) return 'Il file non c\'è più: rileggi le cartelle'
  const occupati = new Set(vicini.map((v) => v.toLowerCase()))
  for (const [da, a] of coppie(file, nome, vicini)) {
    if (a.toLowerCase() !== da.toLowerCase() && occupati.has(a.toLowerCase())) return `Esiste già un file chiamato "${a}"`
  }
  const l = leggiPercorso(nuovo)
  const numeri = f.singolo ? [f.episodio, f.collegato] : [f.episodio]
  if (!l || !l.riepilogo && !numeri.includes(l.episodio) || Number(l.extra) !== f.extra) return 'Con questo nome l\'app non riconoscerebbe più il numero dell\'episodio'
  const gruppo = chiaveGruppo(f.luogo, l)
  // Un file collegato da solo si porta dietro il collegamento, qualunque nome abbia.
  if (gruppo !== f.gruppo && !f.singolo) {
    const regole = db.prepare('SELECT da, a, anime_id, scarto FROM abbinamento WHERE gruppo = ?').all(gruppo) as { da: number; a: number; anime_id: number; scarto: number }[]
    if (regole.length) {
      const mio = db.prepare('SELECT anime_id FROM abbinamento WHERE gruppo = ? AND da = ?').get(f.gruppo, f.da) as { anime_id: number } | undefined
      if (!regole.some((r) => f.episodio! >= r.da && f.episodio! <= r.a && r.anime_id === mio?.anime_id && r.scarto === f.scarto)) {
        return 'Questo nome è già usato da un\'altra serie della stessa cartella'
      }
    } else if (db.prepare('SELECT 1 FROM file WHERE gruppo = ?').get(gruppo)) return 'Ci sono altri file con questo nome ancora da collegare'
  }
  return null
}

/** Il video e i file che lo accompagnano (sottotitoli, locandine) con lo stesso nome. */
export function coppie(file: string, nome: string, vicini: string[]): [string, string][] {
  const radice = file.slice(0, file.length - extname(file).length)
  return [[file, nome + extname(file)],
    ...vicini.filter((v) => v !== file && v.startsWith(`${radice}.`) && !VIDEO.test(v)).map((v): [string, string] => [v, nome + v.slice(radice.length)])]
}

export async function leggiVicini(disco: Disco, file: { luogo: Luogo; percorso: string }[]) {
  const cartelle = new Map<string, string[]>()
  const chiave = (f: { luogo: Luogo; percorso: string }) => `${f.luogo}|${dirname(f.percorso)}`
  await Promise.all([...new Map(file.map((f) => [chiave(f), f]))].map(async ([c, f]) => {
    cartelle.set(c, await disco.cartella(f.luogo, dirname(f.percorso)))
  }))
  return (f: { luogo: Luogo; percorso: string }) => cartelle.get(chiave(f))!
}

export const insolito = (p: ReturnType<typeof pezziNome>) => (p?.intermedio ? 'È un episodio intermedio, per esempio 9.5: scrivi il nome a mano'
  : p?.doppio && p.fino === Number(p.cifre) ? 'Il file contiene più episodi: scrivi il nome a mano' : null)

interface Riga {
  id: number; luogo: Luogo; attuale: string; nuovo: string; estensione: string; accompagna: number; blocco: string | null
  nota: 'titolo' | 'senza' | 'inglese' | 'numero' | null
}

export async function anteprima(db: DB, disco: Disco, animeId: number, o: { serie: string; etichette: boolean }) {
  const anime = db.prepare(`SELECT ${TITOLO} AS titolo, episodi FROM anime a WHERE id = ?`).get(animeId) as { titolo: string; episodi: number | null } | undefined
  if (!anime) throw new ErroreDati('Anime non trovato', 404)
  const file = fileDellAnime(db, animeId)
  const vicini = await leggiVicini(disco, file)
  let aPosto = 0
  // I file nuovi prendono il nome usato dagli altri dello stesso gruppo.
  const usati = new Map<string, string>()
  for (const f of file.filter((f) => !f.singolo)) { const s = serieOrdinata(f); if (s && !usati.has(f.gruppo)) usati.set(f.gruppo, s) }
  const righe = file.flatMap((f): Riga[] => {
    const attuale = basename(f.percorso)
    // Film e speciali hanno nomi propri. Negli altri casi il collegamento dice qual è il numero giusto.
    if (f.singolo && !f.extra && anime.episodi !== 1) {
      if (f.episodio === f.collegato) { aPosto++; return [] }
      const nuovo = rinumera(disco, f, usati.get(f.gruppo) ?? usati.values().next().value ?? anime.titolo, o.serie, o.etichette)
      return [{
        id: f.id, luogo: f.luogo, attuale, nuovo, estensione: extname(attuale), accompagna: coppie(attuale, nuovo, vicini(f)).length - 1,
        blocco: insolito(pezziNome(attuale)) ?? controlla(db, disco, f, nuovo, vicini(f)), nota: 'numero',
      }]
    }
    if (f.singolo) {
      return [{
        id: f.id, luogo: f.luogo, attuale, nuovo: basename(attuale, extname(attuale)), estensione: extname(attuale), accompagna: 0,
        blocco: 'È un film o uno speciale collegato da solo: se vuoi, scrivi il nome a mano', nota: null,
      }]
    }
    const p = pezziNome(attuale)!
    const nuovo = proponi(disco, f, usati.get(f.gruppo) ?? anime.titolo, o.serie, o.etichette)
    if (nuovo + extname(attuale) === attuale) { aPosto++; return [] }
    const blocco = insolito(p) ?? controlla(db, disco, f, nuovo, vicini(f))
    return [{
      id: f.id, luogo: f.luogo, attuale, nuovo, estensione: extname(attuale), accompagna: coppie(attuale, nuovo, vicini(f)).length - 1, blocco,
      nota: p.titolo ? 'titolo' : !f.titolo ? 'senza' : f.inglese ? 'inglese' : null,
    }]
  })
  const u = db.prepare(`SELECT r.lotto, r.fatta_il AS quando, count(*) AS file FROM rinomina r WHERE r.anime_id = ? AND r.annullata = 0
    AND substr(r.da, 1, 1) <> '@' AND r.lotto NOT IN (SELECT lotto FROM riordino) AND EXISTS (SELECT 1 FROM file f WHERE f.luogo = r.luogo AND f.percorso = r.a)
    GROUP BY r.lotto ORDER BY r.lotto DESC LIMIT 1`).get(animeId) as { lotto: number; quando: number; file: number } | undefined
  return { righe, aPosto, incollati: titoliIncollati(db, animeId), ultima: u ?? null }
}

export const motivo = (e: unknown) => {
  const c = (e as NodeJS.ErrnoException).code
  if (c === 'EBUSY') return 'Il file è in uso: chiudi il video e riprova'
  if (c === 'EPERM' || c === 'EACCES') return 'Windows non permette di rinominarlo: il file è in uso o la cartella è in sola lettura'
  return (e as Error).message
}

/** Aggiorna l'elenco dei file mantenendo l'id e, se il gruppo cambia, il collegamento all'anime. */
function aggiornaFile(db: DB, luogo: Luogo, da: string, a: string) {
  const l = leggiPercorso(a)
  const f = db.prepare('SELECT id, gruppo FROM file WHERE luogo = ? AND percorso = ?').get(luogo, da) as { id: number; gruppo: string } | undefined
  if (!l || !f) return
  const gruppo = chiaveGruppo(luogo, l)
  const singolo = db.prepare('UPDATE OR REPLACE file_singolo SET percorso = ? WHERE luogo = ? AND percorso = ?').run(a, luogo, da).changes > 0
  if (!singolo && gruppo !== f.gruppo && !db.prepare('SELECT 1 FROM abbinamento WHERE gruppo = ?').get(gruppo)) {
    // Le regole del vecchio gruppo restano: i prossimi episodi scaricati continuano a collegarsi da soli.
    db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) SELECT ?, da, a, anime_id, scarto FROM abbinamento WHERE gruppo = ?').run(gruppo, f.gruppo)
  }
  db.prepare('UPDATE file SET percorso=?, gruppo=?, nome=?, cartella=?, stagione=?, extra=?, episodio=?, riepilogo=?, fino=? WHERE id=?')
    .run(a, gruppo, l.nome, l.cartella, l.stagione, l.extra ? 1 : 0, l.episodio, l.riepilogo ? 1 : 0, l.fino, f.id)
}

export function rinomina(db: DB, disco: Disco, animeId: number, scelte: { id: number; nome: string }[]) {
  return inEsclusiva(async () => {
    const lotto = (db.prepare('SELECT COALESCE(max(lotto), 0) + 1 AS n FROM rinomina').get() as { n: number }).n
    const errori: { nome: string; motivo: string }[] = []
    let fatti = 0
    for (const s of scelte) {
      // Si rilegge ogni volta: il file precedente può aver cambiato la situazione.
      const f = fileDellAnime(db, animeId).find((x) => x.id === s.id)
      if (!f) { errori.push({ nome: s.nome, motivo: 'Il file non è più collegato a questo anime' }); continue }
      const cartella = dirname(f.percorso)
      const vicini = (await leggiVicini(disco, [f]))(f)
      const blocco = controlla(db, disco, f, s.nome, vicini)
      if (blocco) { errori.push({ nome: basename(f.percorso), motivo: blocco }); continue }
      const fatte: { id: number | bigint; da: string; a: string }[] = []
      try {
        for (const [vecchio, nuovo] of coppie(basename(f.percorso), s.nome, vicini)) {
          if (vecchio === nuovo) continue
          const da = join(cartella, vecchio)
          const a = join(cartella, nuovo)
          const { lastInsertRowid: id } = db.prepare('INSERT INTO rinomina (lotto, anime_id, luogo, da, a, fatta_il) VALUES (?,?,?,?,?,?)')
            .run(lotto, animeId, f.luogo, da, a, Date.now())
          try {
            await disco.sposta(f.luogo, da, a)
          } catch (e) {
            // Se non si sa com'è finita, la riga resta: serve per annullare.
            if ((e as NodeJS.ErrnoException).code !== 'INCERTO') db.prepare('DELETE FROM rinomina WHERE id = ?').run(id)
            throw e
          }
          fatte.push({ id, da, a })
        }
        transazione(db, () => aggiornaFile(db, f.luogo, f.percorso, join(cartella, s.nome + extname(f.percorso))))
        fatti++
      } catch (e) {
        errori.push({ nome: basename(f.percorso), motivo: motivo(e) })
        // Video e sottotitoli cambiano insieme o per niente. Se non si riesce a tornare indietro, resta nel registro.
        for (const x of fatte.reverse()) {
          await disco.sposta(f.luogo, x.a, x.da).then(() => db.prepare('DELETE FROM rinomina WHERE id = ?').run(x.id), () => {})
        }
      }
    }
    return { lotto: fatti ? lotto : null, fatti, errori }
  })
}

export function annullaRinomina(db: DB, disco: Disco, lotto: number) {
  return inEsclusiva(async () => {
    const righe = db.prepare('SELECT id, luogo, da, a FROM rinomina WHERE lotto = ? AND annullata = 0 ORDER BY id DESC').all(lotto) as
      { id: number; luogo: Luogo; da: string; a: string }[]
    if (!righe.length) throw new ErroreDati('Non c\'è niente da annullare', 404)
    const errori: { nome: string; motivo: string }[] = []
    let fatti = 0
    for (const r of righe) {
      try {
        await disco.sposta(r.luogo, r.a, r.da)
        transazione(db, () => {
          db.prepare('UPDATE rinomina SET annullata = 1 WHERE id = ?').run(r.id)
          aggiornaFile(db, r.luogo, r.a, r.da)
        })
        if (VIDEO.test(r.da)) fatti++
      } catch (e) {
        errori.push({ nome: basename(r.a), motivo: motivo(e) })
      }
    }
    return { fatti, errori }
  })
}

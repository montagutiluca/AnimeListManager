import { basename, dirname, extname, join } from 'node:path'
import { leggi, ricalcola } from './altri.ts'
import { inEsclusiva } from './archivio.ts'
import { transazione, type DB } from './db.ts'
import { nomeAltra, type Disco } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { cartellaStagione, dentroStagione, leggiFilm, titoloScritto, type Video } from './nomiVideo.ts'
import { canonico } from './nomi.ts'
import { coppie, leggiVicini, motivo, pulito } from './rinomina.ts'
import { nomeStagione } from './riordino.ts'
import { TITOLO } from './titoli.ts'

/*
 * Rinomina di film e serie nelle cartelle aggiuntive ("@Film", "@Telefilm"), solo se l'utente le ha rese scrivibili.
 * Serie: "Serie - 5x01 - Titolo"; film: "Titolo (anno)". Ogni passo si scrive nel registro prima di toccare il disco, così si può annullare.
 */

interface File { id: number; percorso: string; episodio: number; fino: number; singolo: number; v: Video }
interface Scheda { titolo: string; anno: number | null; serie: boolean; file: File[] }
interface Cartella { da: string; a: string; blocco: string | null }

const IN_ORDINE = /^(\S.*?) - [1-9]\d?x\d{2,3}(?:-\d{2,3})* - \S/
/** "Episodio 4" non è un titolo. */
const GENERICO = /^(episodio|episode|puntata)\s*\d+$/i
const piu = <T>(l: T[]) => [...l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1])[0]?.[0]
const senzaEst = (f: string) => basename(f, extname(f))

function leggiSchedaVideo(db: DB, disco: Disco, animeId: number): Scheda {
  const a = db.prepare(`SELECT ${TITOLO} AS titolo, anno, tipo, formato FROM anime a WHERE id = ?`).get(animeId) as { titolo: string; anno: number | null; tipo: string; formato: string } | undefined
  if (!a) throw new ErroreDati('Scheda non trovata', 404)
  if (a.tipo === 'amatoriale') throw new ErroreDati('I video personali non si rinominano', 403)
  const tutti = db.prepare(`SELECT f.id, f.percorso, c.episodio, c.fino, c.singolo FROM collegamento_tutti c JOIN file f ON f.id = c.file_id
    WHERE c.anime_id = ? AND f.luogo = 'archivio' AND substr(f.percorso, 1, 1) = '@' ORDER BY f.stagione, f.episodio, f.percorso`).all(animeId) as unknown as Omit<File, 'v'>[]
  const suoi = tutti.filter((f) => disco.scrivibili.includes(nomeAltra(f.percorso)))
  if (tutti.length && !suoi.length) throw new ErroreDati('Questi file sono in sola lettura', 403)
  return { titolo: a.titolo, anno: a.anno, serie: a.formato === 'TV', file: suoi.flatMap((f) => { const v = leggi(f.percorso); return v ? [{ ...f, v }] : [] }) }
}

// ---------- Nomi ----------

function nomeSerie(f: File, serie: string, titoli: Map<number, { titolo: string; inglese: boolean }>) {
  const { stagione, episodio, fino } = f.v
  const numero = `${stagione}x${Array.from({ length: fino! - episodio! + 1 }, (_, i) => String(episodio! + i).padStart(2, '0')).join('-')}`
  const suoi = Array.from({ length: f.fino - f.episodio + 1 }, (_, i) => titoli.get(f.episodio + i))
  const tmdb = suoi.every((t) => t) ? suoi.map((t) => t!.titolo).join(' + ') : ''
  const scrivi = (nome: string, t: string) => {
    const inizio = `${nome} - ${numero}`
    const coda = t && ` - ${pulito(t)}`
    // Il titolo si accorcia tra una parola e l'altra: Windows non apre volentieri percorsi lunghi.
    const spazio = Math.max(0, Math.min(180, 225 - dirname(f.percorso).length) - inizio.length)
    return inizio + (coda.length <= spazio ? coda : coda.slice(0, spazio).replace(/[\s,.;-]*\s\S*$/, ''))
  }
  const attuale = senzaEst(f.percorso)
  const scritto = titoloScritto(f.percorso)
  const ordinato = IN_ORDINE.exec(attuale)
  // I nomi già in ordine non si toccano, a meno di cambiare il nome della serie.
  const nuovo = ordinato && (!serie || ordinato[1] === serie) ? attuale.trim() : scrivi(serie || ordinato?.[1] || '', scritto || tmdb)
  const conTmdb = tmdb && scritto && canonico(tmdb) !== canonico(scritto) ? scrivi(serie || ordinato?.[1] || '', tmdb) : null
  return { nuovo, tmdb: conTmdb, nota: scritto ? null : !tmdb ? 'senza' as const : suoi.some((t) => t!.inglese) ? 'inglese' as const : null }
}

const numeriDi = (s: string) => new Set([...s.replace(/\b(19|20)\d\d\b|\b\d{3,4}p\b/g, ' ').matchAll(/\d+/g)].map((m) => Number(m[0])))
function nomeFilm(f: File, titolo: string, anno: number | null, scelto: boolean) {
  const attuale = senzaEst(f.percorso), nuovo = `${titolo}${anno ? ` (${anno})` : ''}`
  const restano = numeriDi(titolo)
  const nota = scelto ? null : canonico(leggiFilm(attuale).titolo) !== canonico(titolo) ? 'titolo' as const
    // "Kung Fu Panda - 01": il numero serve a tenere in ordine la saga.
    : [...numeriDi(attuale)].some((n) => !restano.has(n)) ? 'numero' as const : null
  return { nuovo, tmdb: null, nota }
}

/** Perché il nome non si può usare. `presenti`: nomi nella cartella d'arrivo; `vicini`: in quella di partenza. */
function controlla(db: DB, f: File, nome: string, dove: string, vicini: string[], presenti: string[]): string | null {
  const file = basename(f.percorso), est = extname(file), stessa = dove === dirname(f.percorso)
  if (!nome || nome !== nome.trim()) return 'Il nome è vuoto o ha spazi ai lati'
  if (/[<>:"/\\|?*\x00-\x1f]/.test(nome)) return 'Il nome contiene caratteri non ammessi: < > : " / \\ | ? *'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(nome) || /^[@$.]/.test(nome)) return 'Questo nome non è ammesso'
  const nuovo = join(dove, nome + est)
  // I sottotitoli aggiungono la lingua: si lascia un po' di spazio.
  if (nome.length > 230 || Buffer.byteLength(nome) > 240 || nuovo.length > 245) return 'Il nome è troppo lungo'
  if (!vicini.includes(file)) return 'Il file non c\'è più: rileggi le cartelle'
  const occupati = new Set(presenti.map((v) => v.toLowerCase()))
  for (const [da, a] of coppie(file, nome, vicini)) if (!(stessa && a.toLowerCase() === da.toLowerCase()) && occupati.has(a.toLowerCase())) return `Esiste già un file chiamato "${a}"`
  const v = leggi(nuovo)
  if (!v || v.serie !== f.v.serie || v.stagione !== f.v.stagione || v.episodio !== f.v.episodio || v.fino !== f.v.fino || v.speciale !== f.v.speciale) {
    return f.v.serie ? 'Con questo nome l\'app non riconoscerebbe più stagione ed episodio' : 'Con questo nome l\'app lo scambierebbe per un episodio'
  }
  const [prima, dopo] = [gruppoDi(f.percorso, f.v), gruppoDi(nuovo, v)]
  if (prima !== dopo && !f.singolo) {
    const suo = db.prepare('SELECT anime_id FROM abbinamento WHERE gruppo = ?')
    const altro = suo.get(dopo) as { anime_id: number } | undefined
    if (altro ? altro.anime_id !== (suo.get(prima) as { anime_id: number } | undefined)?.anime_id : db.prepare('SELECT 1 FROM file WHERE gruppo = ?').get(dopo)) return 'Questo nome è già usato da un\'altra serie'
  }
  return null
}

// ---------- Anteprima ----------

/** "Serie 04" -> "Stagione 04": si rinomina la cartella intera, con tutto ciò che contiene. */
async function cartelleDi(disco: Disco, file: File[]): Promise<Cartella[]> {
  const mosse: Cartella[] = []
  for (const da of new Set(file.map((f) => dirname(f.percorso)))) {
    const n = cartellaStagione(da)
    if (n === null || !file.every((f) => dirname(f.percorso) !== da || f.v.stagione === n)) continue
    const a = join(dirname(da), nomeStagione(n))
    if (basename(a) === basename(da)) continue
    const accanto = (await disco.cartella('archivio', dirname(da))).map((x) => x.toLowerCase())
    const doppia = mosse.some((m) => m.a === a) || a.toLowerCase() !== da.toLowerCase() && accanto.includes(basename(a).toLowerCase())
    mosse.push({ da, a, blocco: doppia ? `Esiste già una cartella «${basename(a)}»: i file restano in «${basename(da)}»` : null })
  }
  return mosse
}

/** I file sciolti vanno nella cartella della loro stagione; chi ne ha già una resta dov'è. */
const destinazione = (f: File, dividi: boolean) => {
  const qui = dirname(f.percorso)
  return dividi && f.v.serie && f.v.stagione > 0 && !dentroStagione(qui) ? join(qui, nomeStagione(f.v.stagione)) : qui
}

export async function anteprimaVideo(db: DB, disco: Disco, animeId: number, o: { serie: string; dividi: boolean }) {
  const s = leggiSchedaVideo(db, disco, animeId)
  const dividi = o.dividi && s.serie
  const titoli = new Map((db.prepare(`SELECT e.numero, COALESCE(c.titolo, e.titolo) AS titolo, c.titolo IS NULL AND e.titolo_en AS inglese FROM episodio e
    LEFT JOIN titolo_episodio c ON c.anime_id = e.anime_id AND c.numero = e.numero WHERE e.anime_id = ?`).all(animeId) as { numero: number; titolo: string | null; inglese: number | null }[])
    .flatMap((t) => (t.titolo && !GENERICO.test(t.titolo) ? [[t.numero, { titolo: t.titolo, inglese: Boolean(t.inglese) }] as const] : [])))
  const scelta = pulito(o.serie)
  // Se una parte dei file è già in ordine, gli altri prendono lo stesso nome.
  const usata = scelta || piu(s.file.flatMap((f) => IN_ORDINE.exec(senzaEst(f.percorso))?.[1] ?? [])) || pulito(s.titolo)
  const cartelle = dividi ? await cartelleDi(disco, s.file) : []
  const vicini = await leggiVicini(disco, s.file.flatMap((f) => [f.percorso, join(destinazione(f, dividi), 'x')].map((percorso) => ({ luogo: 'archivio' as const, percorso }))))
  const di = (percorso: string) => vicini({ luogo: 'archivio', percorso })
  const righe = s.file.map((f) => {
    const attuale = basename(f.percorso), est = extname(attuale), dove = destinazione(f, dividi)
    const speciale = f.v.serie && (f.v.speciale || f.v.episodio === null)
    const n = speciale ? { nuovo: senzaEst(attuale), tmdb: null, nota: null }
      : f.v.serie ? nomeSerie(f, scelta || (IN_ORDINE.test(senzaEst(attuale)) ? '' : usata), titoli)
      : nomeFilm(f, scelta || pulito(s.titolo), s.anno, Boolean(scelta))
    const aPosto = !speciale && n.nuovo === senzaEst(attuale) && dove === dirname(f.percorso)
    const blocco = speciale ? 'È uno speciale o un episodio senza numero: se vuoi, scrivi il nome a mano'
      : aPosto ? null : controlla(db, f, n.nuovo, dove, di(f.percorso), di(join(dove, 'x')))
    return { id: f.id, attuale, ...n, estensione: est, accompagna: coppie(attuale, n.nuovo, di(f.percorso)).length - 1, blocco, aPosto, cartella: dove === dirname(f.percorso) ? null : basename(dove), arrivo: join(dove, n.nuovo + est).toLowerCase() }
  })
  const quante = righe.reduce((m, r) => m.set(r.arrivo, (m.get(r.arrivo) ?? 0) + 1), new Map<string, number>())
  return {
    serie: s.serie, usata, ultima: ultimaDi(db, animeId),
    cartelle: cartelle.map((c) => ({ da: basename(c.da), a: basename(c.a), blocco: c.blocco, file: s.file.filter((f) => dirname(f.percorso) === c.da).length })),
    righe: righe.map(({ arrivo, ...r }) => ({ ...r, blocco: r.blocco ?? (!r.aPosto && quante.get(arrivo)! > 1 ? 'Due file avrebbero lo stesso nome: distinguili a mano, per esempio con la qualità' : null) })),
  }
}

/** L'ultima rinomina ancora valida: file e cartelle devono essere dove li ha messi. */
function ultimaDi(db: DB, animeId: number) {
  const righe = db.prepare(`SELECT lotto, fatta_il AS quando, a FROM rinomina WHERE anime_id = ? AND annullata = 0 AND substr(da, 1, 1) = '@'
    AND lotto = (SELECT max(lotto) FROM rinomina WHERE anime_id = ? AND annullata = 0 AND substr(da, 1, 1) = '@')`).all(animeId, animeId) as { lotto: number; quando: number; a: string }[]
  const file = righe.filter((r) => db.prepare("SELECT 1 FROM file WHERE luogo = 'archivio' AND percorso = ?").get(r.a)).length
  const cartelle = righe.filter((r) => dentroDi(db, r.a).length).length
  return file + cartelle ? { lotto: righe[0].lotto, quando: righe[0].quando, file, cartelle } : null
}

// ---------- Collegamenti ----------

const gruppoDi = (percorso: string, v: Video) => ['archivio', `@${nomeAltra(percorso)}`, v.chiave, v.stagione].join('|')

/** Il file mantiene id, avvisi, lingue e collegamento. */
function segue(db: DB, da: string, a: string) {
  const f = db.prepare("SELECT id, gruppo FROM file WHERE luogo = 'archivio' AND percorso = ?").get(da) as { id: number; gruppo: string } | undefined
  const v = leggi(a)
  if (!f || !v) return
  const gruppo = gruppoDi(a, v)
  db.prepare("UPDATE OR REPLACE file_singolo SET percorso = ? WHERE luogo = 'archivio' AND percorso = ?").run(a, da)
  if (gruppo !== f.gruppo && !db.prepare('SELECT 1 FROM abbinamento WHERE gruppo = ?').get(gruppo)) {
    db.prepare('INSERT INTO abbinamento (gruppo, da, a, anime_id, scarto) SELECT ?, da, a, anime_id, scarto FROM abbinamento WHERE gruppo = ?').run(gruppo, f.gruppo)
  }
  db.prepare("DELETE FROM file WHERE luogo = 'archivio' AND percorso = ? AND id <> ?").run(a, f.id)
  db.prepare('UPDATE file SET percorso=?, gruppo=?, nome=?, stagione=?, episodio=?, riepilogo=?, fino=? WHERE id=?').run(a, gruppo, v.titolo, v.stagione, v.episodio, v.speciale ? 1 : 0, v.fino, f.id)
}

const dentroDi = (db: DB, cartella: string) => (db.prepare("SELECT percorso FROM file WHERE luogo = 'archivio' AND substr(percorso, 1, length(?)) = ?").all(join(cartella, 'x').slice(0, -1), join(cartella, 'x').slice(0, -1)) as { percorso: string }[]).map((r) => r.percorso)
const segueTutto = (db: DB, da: string, a: string) => transazione(db, () => {
  const dentro = dentroDi(db, da)
  if (dentro.length) for (const p of dentro) segue(db, p, a + p.slice(da.length))
  else segue(db, da, a)
})

// ---------- Esecuzione ----------

export function rinominaVideo(db: DB, disco: Disco, animeId: number, o: { file: { id: number; nome: string }[]; dividi: boolean }) {
  return inEsclusiva(async () => {
    const s = leggiSchedaVideo(db, disco, animeId)
    const dividi = o.dividi && s.serie
    const lotto = (db.prepare('SELECT COALESCE(max(lotto), 0) + 1 AS n FROM rinomina').get() as { n: number }).n
    const errori: { nome: string; motivo: string }[] = []
    const sposta = async (da: string, a: string) => {
      const { lastInsertRowid: id } = db.prepare("INSERT INTO rinomina (lotto, anime_id, luogo, da, a, fatta_il) VALUES (?,?,'archivio',?,?,?)").run(lotto, animeId, da, a, Date.now())
      try { await disco.sposta('archivio', da, a) } catch (e) { db.prepare('DELETE FROM rinomina WHERE id = ?').run(id); throw e }
      return { id, da, a }
    }
    let fatti = 0, cartelle = 0
    // Prima le cartelle: così annullando si torna indietro nell'ordine giusto.
    if (dividi) for (const c of await cartelleDi(disco, s.file)) {
      if (c.blocco) continue
      try { await sposta(c.da, c.a); segueTutto(db, c.da, c.a); cartelle++ } catch (e) { errori.push({ nome: basename(c.da), motivo: motivo(e) }) }
    }
    for (const x of o.file) {
      // Si rilegge ogni volta: il file precedente può aver cambiato la situazione.
      const f = leggiSchedaVideo(db, disco, animeId).file.find((y) => y.id === x.id)
      if (!f) { errori.push({ nome: x.nome, motivo: 'Il file non è più collegato a questa scheda' }); continue }
      const qui = dirname(f.percorso), dove = destinazione(f, dividi), file = basename(f.percorso)
      const fatte: { id: number | bigint; da: string; a: string }[] = []
      try {
        const vicini = await disco.cartella('archivio', qui)
        const blocco = controlla(db, f, x.nome, dove, vicini, dove === qui ? vicini : await disco.cartella('archivio', dove))
        if (blocco) { errori.push({ nome: file, motivo: blocco }); continue }
        for (const [v, n] of coppie(file, x.nome, vicini)) if (v !== n || dove !== qui) fatte.push(await sposta(join(qui, v), join(dove, n)))
        if (!fatte.length) continue
        segueTutto(db, f.percorso, join(dove, x.nome + extname(file)))
        fatti++
      } catch (e) {
        errori.push({ nome: file, motivo: motivo(e) })
        // Video e sottotitoli cambiano insieme o per niente. Se non si riesce a tornare indietro, resta nel registro.
        for (const y of fatte.reverse()) await disco.sposta('archivio', y.a, y.da).then(() => db.prepare('DELETE FROM rinomina WHERE id = ?').run(y.id), () => {})
      }
    }
    if (s.serie) transazione(db, () => ricalcola(db, animeId))
    return { lotto: fatti + cartelle ? lotto : null, fatti, cartelle, errori }
  })
}

/** Vero se il lotto riguarda le cartelle aggiuntive. */
export const lottoVideo = (db: DB, lotto: number) => Boolean(db.prepare("SELECT 1 FROM rinomina WHERE lotto = ? AND substr(da, 1, 1) = '@'").get(lotto))

export function annullaVideo(db: DB, disco: Disco, lotto: number) {
  return inEsclusiva(async () => {
    const righe = db.prepare('SELECT id, anime_id, da, a FROM rinomina WHERE lotto = ? AND annullata = 0 ORDER BY id DESC').all(lotto) as { id: number; anime_id: number; da: string; a: string }[]
    if (!righe.length) throw new ErroreDati('Non c\'è niente da annullare', 404)
    const errori: { nome: string; motivo: string }[] = []
    let fatti = 0, cartelle = 0
    for (const r of righe) {
      try {
        const cartella = dentroDi(db, r.a).length > 0
        await disco.sposta('archivio', r.a, r.da)
        segueTutto(db, r.a, r.da)
        db.prepare('UPDATE rinomina SET annullata = 1 WHERE id = ?').run(r.id)
        if (cartella) cartelle++
        else if (leggi(r.da)) fatti++
      } catch (e) { errori.push({ nome: basename(r.a), motivo: motivo(e) }) }
    }
    // Le cartelle di stagione create dalla divisione, solo se sono rimaste vuote.
    for (const c of new Set(righe.filter((r) => dirname(r.a) !== dirname(r.da)).map((r) => dirname(r.a)))) await disco.togliVuota?.(c)
    if (db.prepare("SELECT 1 FROM anime WHERE id = ? AND formato = 'TV'").get(righe[0].anime_id)) transazione(db, () => ricalcola(db, righe[0].anime_id))
    return { fatti, cartelle, errori }
  })
}

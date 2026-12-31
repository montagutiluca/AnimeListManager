import { tipiAmmessi } from './ammessi.ts'
import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { calcola, type Posizione, type Stato } from './lista.ts'
import { restano, togliOltre } from './speciali.ts'
import { BLOCCO } from './statistiche.ts'

/*
 * Titoli guardati insieme: quando l'amministratore va avanti, chi era indietro lo segue e non torna mai indietro da solo.
 * Chi guarda che cosa lo dice "Con chi lo guardi" (visione_amico). Riguarda solo gli amici con un accesso:
 * per gli altri, che sono semplici nomi, non si scrive nulla.
 */

/** Più episodi segnati a poca distanza sono la stessa serata: un avviso solo, che si annulla in una volta. */
const SERATA = 12 * 3_600_000
/** Dopo due settimane l'avviso non serve più. */
const RECENTE = 14 * 24 * 3_600_000

const CAMPI = 'stato, episodio, iniziata_il, finita_il, vista_il'
interface Voce extends Posizione { id: number }
interface Visione extends Posizione { id: number; anime_id: number; rewatch: number }
interface Segno { id: number; visione: number; il: number; prima: string; dopo: string }

const posizione = ({ stato, episodio, iniziata_il, finita_il, vista_il }: Posizione): Posizione => ({ stato, episodio, iniziata_il, finita_il, vista_il })
const NUOVA: Posizione = { stato: 'da_guardare', episodio: 0, iniziata_il: null, finita_il: null, vista_il: null }

export const scrivi = (db: DB, id: number, p: Posizione) =>
  db.prepare('UPDATE ospite_visione SET stato=?, episodio=?, iniziata_il=?, finita_il=?, vista_il=? WHERE id=?').run(p.stato, p.episodio, p.iniziata_il, p.finita_il, p.vista_il, id)

/** Diario: chi torna indietro toglie anche le date. */
export function annota(db: DB, id: number, prima: number, dopo: number, ora: number, origine: 'sua' | 'insieme' = 'sua') {
  if (dopo > prima && dopo - prima <= BLOCCO) db.prepare('INSERT INTO ospite_visto (ospite_visione_id, da, a, il, origine) VALUES (?,?,?,?,?)').run(id, prima + 1, dopo, ora, origine)
  if (dopo < prima) {
    db.prepare('DELETE FROM ospite_visto WHERE ospite_visione_id = ? AND da > ?').run(id, dopo)
    db.prepare('UPDATE ospite_visto SET a = ? WHERE ospite_visione_id = ? AND a > ?').run(dopo, id, dopo)
  }
}

const cerca = (db: DB, amico: number, animeId: number) =>
  db.prepare(`SELECT id, ${CAMPI} FROM ospite_visione WHERE amico_id = ? AND anime_id = ?`).get(amico, animeId) as Voce | undefined
const leggiVisione = (db: DB, id: number) =>
  db.prepare(`SELECT id, anime_id, rewatch, ${CAMPI} FROM visione WHERE id = ?`).get(id) as Visione | undefined

/** La voce nasce dove si trova l'amministratore. `visione_id`: arriva da qui, non l'ha scelta l'ospite. */
function crea(db: DB, amico: number, v: Visione, p: Posizione): Voce {
  const { id } = db.prepare(`INSERT INTO ospite_visione (amico_id, anime_id, visione_id, ${CAMPI}, creata_il) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`)
    .get(amico, v.anime_id, v.id, p.stato, p.episodio, p.iniziata_il, p.finita_il, p.vista_il, Date.now()) as { id: number }
  // Alla pari anche con gli speciali.
  if (p.episodio && p.episodio === v.episodio) db.prepare(`INSERT INTO ospite_speciale (ospite_visione_id, chiave, visto_il, il, origine)
    SELECT ?, chiave, visto_il, visto_il, 'insieme' FROM speciale_visione WHERE visione_id = ? AND visto_il IS NOT NULL`).run(id, v.id)
  return { id, ...posizione(p) }
}

/** Titoli insieme di un ospite, con la visione dell'amministratore. Quelli nascosti o di un tipo spento non ci sono. */
export function insiemi(db: DB, amico: number, animeId?: number): Map<number, Visione> {
  const tipi = tipiAmmessi(db)
  const righe = db.prepare(`SELECT v.id, v.anime_id, v.rewatch, ${CAMPI.split(', ').map((c) => `v.${c}`).join(', ')}
    FROM visione_amico x JOIN visione v ON v.id = x.visione_id JOIN anime a ON a.id = v.anime_id
    WHERE x.amico_id = ? AND a.tipo IN (${tipi.map(() => '?').join(',')}) AND NOT EXISTS (SELECT 1 FROM catalogo_nascosto n WHERE n.anime_id = a.id)
      ${animeId === undefined ? '' : 'AND a.id = ?'}
    ORDER BY v.rewatch, v.episodio DESC, v.id DESC`).all(amico, ...tipi, ...(animeId === undefined ? [] : [animeId])) as unknown as Visione[]
  const m = new Map<number, Visione>()
  for (const v of righe) if (!m.has(v.anime_id)) m.set(v.anime_id, v)
  const gia = new Set((db.prepare('SELECT anime_id FROM ospite_visione WHERE amico_id = ?').all(amico) as { anime_id: number }[]).map((r) => r.anime_id))
  const mancano = [...m.values()].filter((v) => !gia.has(v.anime_id))
  // Scelti prima che l'amico avesse un accesso.
  if (mancano.length) transazione(db, () => { for (const v of mancano) crea(db, amico, v, v.rewatch ? NUOVA : v) })
  return new Map([...m].sort(([, a], [, b]) => (b.vista_il ?? 0) - (a.vista_il ?? 0) || b.id - a.id))
}

/** Amici con un accesso che guardano questa visione. */
const amiciDi = (db: DB, visione: number) => (db.prepare(`SELECT x.amico_id AS id FROM visione_amico x JOIN ospite_chiave c ON c.amico_id = x.amico_id
  WHERE x.visione_id = ?`).all(visione) as { id: number }[]).map((r) => r.id)

/** Da chiamare dopo ogni modifica dell'amministratore. `amiciPrima`: chi c'era già, se possono essere cambiati. */
export function dopoModifica(db: DB, visione: number, prima: Posizione, amiciPrima?: number[]) {
  const v = leggiVisione(db, visione)
  if (!v || v.rewatch) return
  const avanti = v.episodio > prima.episodio || (v.stato === 'completato' && prima.stato !== 'completato')
  if (!avanti && !amiciPrima) return
  const { tipo, episodi, nascosto } = db.prepare('SELECT tipo, episodi, EXISTS (SELECT 1 FROM catalogo_nascosto n WHERE n.anime_id = a.id) AS nascosto FROM anime a WHERE id = ?')
    .get(v.anime_id) as { tipo: string; episodi: number | null; nascosto: number }
  if (nascosto || !tipiAmmessi(db).includes(tipo)) return
  for (const amico of amiciDi(db, visione)) {
    const nuovo = amiciPrima !== undefined && !amiciPrima.includes(amico)
    const gia = cerca(db, amico, v.anime_id)
    // Chi viene scelto adesso nasce già alla pari, senza avvisi.
    if (nuovo && !gia) crea(db, amico, v, v)
    else if (nuovo || avanti) raggiungi(db, gia ?? crea(db, amico, v, prima), v, episodi)
  }
}

/** Uno speciale visto insieme, oppure annullato (`visto` null): in quel caso si toglie solo a chi l'aveva avuto da qui. */
export function specialeInsieme(db: DB, visione: number, chiave: string, visto: number | null) {
  const v = leggiVisione(db, visione)
  if (!v || v.rewatch) return
  const { tipo, nascosto } = db.prepare('SELECT tipo, EXISTS (SELECT 1 FROM catalogo_nascosto n WHERE n.anime_id = a.id) AS nascosto FROM anime a WHERE id = ?').get(v.anime_id) as { tipo: string; nascosto: number }
  if (visto !== null && (nascosto || !tipiAmmessi(db).includes(tipo))) return
  for (const amico of amiciDi(db, visione)) {
    const voce = cerca(db, amico, v.anime_id)
    if (!voce) continue
    if (visto === null) db.prepare(`DELETE FROM ospite_speciale WHERE ospite_visione_id = ?1 AND chiave = ?2 AND origine = 'insieme'
      AND visto_il = (SELECT visto_il FROM speciale_visione WHERE visione_id = ?3 AND chiave = ?2)`).run(voce.id, chiave, visione)
    else db.prepare(`INSERT INTO ospite_speciale (ospite_visione_id, chiave, visto_il, il, origine) VALUES (?1,?2,?3,?3,'insieme')
      ON CONFLICT(ospite_visione_id, chiave) DO UPDATE SET secondi=0, durata=0, visto_il=?3, il=?3, origine='insieme' WHERE visto_il IS NULL`).run(voce.id, chiave, visto)
  }
}

function raggiungi(db: DB, voce: Voce, v: Visione, totale: number | null) {
  if (voce.stato === 'completato') return
  const finita = v.stato === 'completato'
  const episodio = Math.min(finita && totale !== null ? totale : Math.max(voce.episodio, v.episodio), totale ?? Infinity)
  if (!finita && episodio <= voce.episodio) return
  const ora = Date.now()
  const dopo = posizione(calcola(voce, finita ? { stato: 'completato', episodio } : { episodio }, totale, ora, () => restano(db, 'ospite', voce.id, v.anime_id)))
  scrivi(db, voce.id, dopo)
  annota(db, voce.id, voce.episodio, dopo.episodio, ora, 'insieme')
  db.prepare('INSERT INTO ospite_insieme (ospite_visione_id, visione_id, prima, dopo, il) VALUES (?,?,?,?,?)').run(voce.id, v.id, JSON.stringify(posizione(voce)), JSON.stringify(dopo), ora)
}

interface Segnato { id: number; visione: number; il: number; prima: Posizione; dopo: Posizione }
/** Gli avanzamenti automatici, dal più recente. Vuoto se da allora l'ospite ha toccato qualcosa. */
function segni(db: DB, voce: Voce): Segnato[] {
  const righe = db.prepare('SELECT id, visione_id AS visione, il, prima, dopo FROM ospite_insieme WHERE ospite_visione_id = ? ORDER BY id DESC').all(voce.id) as unknown as Segno[]
  if (righe[0] && db.prepare('SELECT 1 FROM ospite_ripresa WHERE ospite_visione_id = ? AND il >= ?').get(voce.id, righe[0].il)) return []
  const r: Segnato[] = []
  let attesa = JSON.stringify(posizione(voce))
  for (const s of righe) {
    if (s.dopo !== attesa) break
    r.push({ ...s, prima: JSON.parse(s.prima), dopo: JSON.parse(s.dopo) })
    attesa = s.prima
  }
  return r
}

function rimetti(db: DB, voce: Voce, s: Segnato) {
  const { anime_id } = db.prepare('SELECT anime_id FROM ospite_visione WHERE id = ?').get(voce.id) as { anime_id: number }
  if (s.prima.episodio < voce.episodio) togliOltre(db, 'ospite', voce.id, anime_id, s.prima.episodio)
  scrivi(db, voce.id, s.prima)
  annota(db, voce.id, voce.episodio, s.prima.episodio, Date.now())
  db.prepare('DELETE FROM ospite_insieme WHERE ospite_visione_id = ? AND id >= ?').run(voce.id, s.id)
}

/** Da chiamare quando l'amministratore annulla: torna indietro solo chi era avanzato da solo e non ha toccato nulla. */
export function dopoAnnulla(db: DB, visione: number, p: Posizione) {
  const voci = db.prepare(`SELECT id, ${CAMPI} FROM ospite_visione WHERE id IN (SELECT ospite_visione_id FROM ospite_insieme WHERE visione_id = ?)`).all(visione) as unknown as Voce[]
  for (const voce of voci) {
    let primo: Segnato | undefined
    for (const s of segni(db, voce)) {
      if (s.visione !== visione || !(s.dopo.episodio > p.episodio || (s.dopo.stato === 'completato' && p.stato !== 'completato'))) break
      primo = s
    }
    if (primo) rimetti(db, voce, primo)
  }
}

/** Gli episodi dell'ultima serata insieme, dal primo segnato. */
function serata(db: DB, voce: Voce): Segnato[] {
  const tutti = segni(db, voce)
  if (!tutti.length || Date.now() - tutti[0].il > RECENTE) return []
  const fine = tutti.findIndex((s, i) => i > 0 && tutti[i - 1].il - s.il > SERATA)
  return fine < 0 ? tutti : tutti.slice(0, fine)
}

/** Per l'avviso "segnato dall'ultima visione insieme". */
export function segnato(db: DB, amico: number, animeId: number): { da: number; a: number } | null {
  const voce = cerca(db, amico, animeId)
  const primo = voce && serata(db, voce).at(-1)
  return primo ? { da: Math.min(primo.prima.episodio + 1, voce.episodio), a: voce.episodio } : null
}

/** "Non l'ho visto": tutto torna com'era prima dell'ultima visione insieme. */
export function nonVisto(db: DB, amico: number, animeId: number) {
  transazione(db, () => {
    const voce = cerca(db, amico, animeId)
    const primo = voce && serata(db, voce).at(-1)
    if (!primo) throw new ErroreDati('Intanto il tuo avanzamento è cambiato: correggilo dalla scheda', 409)
    rimetti(db, voce, primo)
    db.prepare("DELETE FROM ospite_speciale WHERE ospite_visione_id = ? AND origine = 'insieme' AND visto_il >= ?").run(voce.id, primo.il)
  })
}

/** Da chiamare quando un amico non guarda più una visione, o prima di eliminarla: una voce mai toccata, nata da qui, non serve più. */
export function dopoRitiro(db: DB, visione: number, amici?: number[]) {
  db.prepare(`DELETE FROM ospite_visione WHERE visione_id = ?1 AND (?2 IS NULL OR amico_id IN (SELECT value FROM json_each(?2)))
    AND stato = 'da_guardare' AND episodio = 0 AND voto IS NULL AND note = '' AND NOT EXISTS (SELECT 1 FROM ospite_ripresa r WHERE r.ospite_visione_id = ospite_visione.id)
    AND NOT EXISTS (SELECT 1 FROM ospite_speciale s WHERE s.ospite_visione_id = ospite_visione.id AND s.origine = 'sua')`)
    .run(visione, amici ? JSON.stringify(amici) : null)
}

/** Per la scheda dell'amministratore: a che punto sono gli amici con cui guarda il titolo. Mai le note. */
export function avanzamenti(db: DB, animeId: number) {
  const amici = db.prepare(`SELECT DISTINCT a.id AS amico, a.nome FROM visione_amico x JOIN visione v ON v.id = x.visione_id JOIN amico a ON a.id = x.amico_id
    JOIN ospite_chiave c ON c.amico_id = a.id WHERE v.anime_id = ? ORDER BY a.nome COLLATE NOCASE`).all(animeId) as { amico: number; nome: string }[]
  return amici.filter(({ amico }) => insiemi(db, amico, animeId).size).map((a) =>
    ({ ...a, ...db.prepare('SELECT stato, episodio, voto FROM ospite_visione WHERE amico_id = ? AND anime_id = ?').get(a.amico, animeId) as { stato: Stato; episodio: number; voto: number | null } }))
}

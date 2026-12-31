import { leggiTitoli, presenti, visibili } from './catalogo.ts'
import { transazione, type DB } from './db.ts'
import { ErroreDati } from './errori.ts'
import { annota, insiemi, scrivi, segnato } from './insieme.ts'
import { calcola, type Modifica, type Posizione, type Stato } from './lista.ts'
import { MARGINE, MINIMO } from './riproduzione.ts'
import { leggiPunti, prossimoSpeciale, puntoDi, restano, salvaPunto, scriviVisto, sulNasDi, togliOltre, togliPunto, trovaSpeciale } from './speciali.ts'
import { SOGLIA } from './vlc.ts'

/*
 * Lista di un ospite. Stesse regole di quella dell'amministratore, in tabelle separate.
 * Ogni funzione riceve l'ospite dalla sessione: non esiste un modo per chiedere la lista di un altro.
 */

interface Riga extends Posizione { id: number; anime_id: number; voto: number | null; note: string }
const CAMPI = 'id, anime_id, stato, episodio, voto, note, iniziata_il, finita_il, vista_il'

const cerca = (db: DB, ospite: number, animeId: number) =>
  db.prepare(`SELECT ${CAMPI}, in_lista FROM ospite_visione WHERE amico_id = ? AND anime_id = ?`).get(ospite, animeId) as (Riga & { in_lista: number }) | undefined
function trova(db: DB, ospite: number, animeId: number): Riga {
  const v = cerca(db, ospite, animeId)
  if (!v?.in_lista) throw new ErroreDati('Questo titolo non è nella tua lista', 404)
  return v
}
const totale = (db: DB, animeId: number) => (db.prepare('SELECT episodi FROM anime WHERE id = ?').get(animeId) as { episodi: number | null }).episodi

/** Le voci di un ospite, come le vede lui. `tutte`: anche quelle tolte dalla lista. */
export function leggiVoci(db: DB, ospite: number, animeId?: number, tutte = false) {
  const righe = db.prepare(`SELECT ${CAMPI}, in_lista FROM ospite_visione WHERE amico_id = ?1 ${tutte ? '' : 'AND in_lista = 1'} ${animeId === undefined ? '' : 'AND anime_id = ?2'}
    ORDER BY COALESCE((SELECT r.il FROM ospite_ripresa r WHERE r.ospite_visione_id = ospite_visione.id), vista_il, creata_il) DESC, id DESC`)
    .all(...(animeId === undefined ? [ospite] : [ospite, animeId])) as unknown as (Riga & { in_lista: number })[]
  const visti = visibili(db, animeId)
  const episodi = presenti(db, righe.map((r) => r.anime_id).filter((id) => visti.has(id)))
  const riprese = new Map((db.prepare(`SELECT r.ospite_visione_id AS id, r.episodio, r.secondi, r.durata FROM ospite_ripresa r
    JOIN ospite_visione v ON v.id = r.ospite_visione_id WHERE v.amico_id = ?`).all(ospite) as { id: number; episodio: number; secondi: number; durata: number }[]).map((r) => [r.id, r]))
  const speciali = sulNasDi(db, animeId), punti = leggiPunti(db, 'ospite'), totali = new Map((db.prepare('SELECT id, episodi FROM anime').all() as { id: number; episodi: number | null }[]).map((a) => [a.id, a.episodi]))
  return righe.map(({ id, anime_id, in_lista, ...v }) => {
    const p = v.stato === 'completato' ? undefined : episodi.get(anime_id)?.find((e) => e.numero === v.episodio + 1)
    const r = riprese.get(id)
    const suoi = visti.has(anime_id) ? speciali.get(anime_id) : undefined, mio = punti.get(id)
    // Uno che il browser non apre si salta: altrimenti non si andrebbe più avanti.
    const s = v.stato === 'completato' ? null : prossimoSpeciale(suoi?.filter((x) => x.file[0].web), mio, v.episodio, totali.get(anime_id) ?? null)
    const fermo = s && mio?.get(s.chiave)
    const episodio = r && v.stato !== 'completato' && r.episodio === v.episodio + 1 ? { secondi: r.secondi, durata: r.durata } : null
    return {
      anime_id, inLista: Boolean(in_lista), disponibile: visti.has(anime_id), web: visti.get(anime_id)?.web ?? false,
      mia: {
        ...v, ripresa: !s ? episodio : fermo?.durata ? { secondi: fermo.secondi, durata: fermo.durata } : null,
        speciali: (suoi ?? []).flatMap((x) => { const p = mio?.get(x.chiave); return p ? [{ id: x.file[0].id, ...p }] : [] }),
        prossimo: s ? { episodio: s.dopo + 0.5, fino: s.dopo + 0.5, web: true, avviso: s.file[0].avviso, speciale: { id: s.file[0].id, nome: s.titolo } }
          : p ? { episodio: p.numero, fino: p.fino, web: p.web, avviso: p.avviso } : null,
      },
    }
  })
}
/** Un titolo per l'ospite: `mia` è null se non è nella sua lista, `insieme` se non lo guarda con l'amministratore. */
export function voceDi(db: DB, ospite: number, animeId: number) {
  const insieme = conAmministratore(db, ospite, animeId).get(animeId) ?? null
  return { mia: leggiVoci(db, ospite, animeId)[0]?.mia ?? null, insieme }
}

/** A che punto è chi lo ha invitato, e che cosa è stato segnato da solo. Niente voti né note. */
function conAmministratore(db: DB, ospite: number, animeId?: number) {
  return new Map([...insiemi(db, ospite, animeId)].map(([id, v]) => [id, { stato: v.stato, episodio: v.episodio, rewatch: Boolean(v.rewatch), segnato: segnato(db, ospite, id) }]))
}

export function leggiInsieme(db: DB, ospite: number) {
  const insieme = conAmministratore(db, ospite)
  // Nell'ordine delle visioni insieme: ciò che fa l'ospite non sposta i titoli.
  const posto = new Map([...insieme.keys()].map((id, i) => [id, i]))
  const voci = leggiVoci(db, ospite, undefined, true).filter((v) => posto.has(v.anime_id)).sort((a, b) => posto.get(a.anime_id)! - posto.get(b.anime_id)!)
  const titoli = leggiTitoli(db, voci.map((v) => v.anime_id))
  return { titoli: voci.map(({ anime_id, ...v }) => ({ ...titoli.get(anime_id)!, ...v, insieme: insieme.get(anime_id)! })) }
}

export function leggiListaOspite(db: DB, ospite: number) {
  // Un titolo appena scelto dall'amministratore entra qui.
  insiemi(db, ospite)
  const voci = leggiVoci(db, ospite)
  const titoli = leggiTitoli(db, voci.map((v) => v.anime_id))
  return { titoli: voci.map(({ anime_id, ...v }) => ({ ...titoli.get(anime_id)!, ...v })) }
}

/**
 * Aggiunge un titolo del catalogo a "Da guardare". Uno tolto ci torna con voto, note ed episodio; se era completato, dall'inizio.
 * Restano com'erano i titoli già in lista (il lettore passa di qui a ogni salvataggio) e quelli "Insieme", dove l'avanzamento è condiviso.
 * `prima`: la posizione che aveva, se è cambiata: serve ad annullare.
 */
export function aggiungi(db: DB, ospite: number, animeId: number): { stato: Stato; prima: Posizione | null } {
  return transazione(db, () => {
    const v = cerca(db, ospite, animeId)
    if (!v) {
      if (!visibili(db, animeId).size) throw new ErroreDati('Titolo non trovato', 404)
      db.prepare("INSERT INTO ospite_visione (amico_id, anime_id, stato, creata_il) VALUES (?,?,'da_guardare',?)").run(ospite, animeId, Date.now())
      return { stato: 'da_guardare', prima: null }
    }
    db.prepare('UPDATE ospite_visione SET in_lista = 1, visione_id = NULL WHERE id = ?').run(v.id)
    if (v.in_lista || insiemi(db, ospite, animeId).has(animeId)) return { stato: v.stato, prima: null }
    const prima: Posizione = { stato: v.stato, episodio: v.episodio, iniziata_il: v.iniziata_il, finita_il: v.finita_il, vista_il: v.vista_il }
    // Il diario resta: quegli episodi sono stati visti davvero.
    if (v.stato === 'completato') db.prepare('DELETE FROM ospite_speciale WHERE ospite_visione_id = ?').run(v.id)
    scrivi(db, v.id, v.stato === 'completato' ? { ...prima, stato: 'da_guardare', episodio: 0, iniziata_il: null, finita_il: null } : { ...prima, stato: 'da_guardare' })
    return { stato: 'da_guardare', prima }
  })
}

export function togli(db: DB, ospite: number, animeId: number) {
  db.prepare('UPDATE ospite_visione SET in_lista = 0 WHERE id = ?').run(trova(db, ospite, animeId).id)
}

export type ModificaOspite = Pick<Modifica, 'stato' | 'episodio' | 'voto' | 'note'>
export function modifica(db: DB, ospite: number, animeId: number, m: ModificaOspite) {
  transazione(db, () => {
    const v = trova(db, ospite, animeId)
    const ora = Date.now()
    const n = calcola(v, m, totale(db, animeId), ora, () => restano(db, 'ospite', v.id, animeId))
    scrivi(db, v.id, n)
    if (n.episodio < v.episodio) togliOltre(db, 'ospite', v.id, animeId, n.episodio)
    db.prepare('UPDATE ospite_visione SET voto=?, note=? WHERE id=?').run(m.voto === undefined ? v.voto : m.voto, m.note ?? v.note, v.id)
    annota(db, v.id, v.episodio, n.episodio, ora)
  })
}

/** Annulla: rimette stato, episodio e date com'erano. */
export function ripristinaVoce(db: DB, ospite: number, animeId: number, p: Posizione) {
  transazione(db, () => {
    const v = trova(db, ospite, animeId)
    scrivi(db, v.id, p)
    if (p.episodio < v.episodio) {
      annota(db, v.id, v.episodio, p.episodio, Date.now())
      togliOltre(db, 'ospite', v.id, animeId, p.episodio)
    }
  })
}

// ---------- Lettore ----------

/** L'episodio da aprire: solo dal catalogo, solo dal NAS, solo se il browser lo legge. */
export function daAprire(db: DB, ospite: number, animeId: number, episodio: number) {
  const p = visibili(db, animeId).size ? presenti(db, [animeId]).get(animeId)?.find((e) => e.numero === episodio) : undefined
  if (!p) throw new ErroreDati('Questo episodio non è più disponibile', 404)
  if (!p.web) throw new ErroreDati('Il browser non può aprire il formato di questo video', 409)
  const v = cerca(db, ospite, animeId)
  const r = v && db.prepare('SELECT secondi FROM ospite_ripresa WHERE ospite_visione_id = ? AND episodio = ?').get(v.id, episodio) as { secondi: number } | undefined
  const conta = v?.stato !== 'completato' && episodio === (v?.episodio ?? 0) + 1
  return { file: p.file, episodio, fino: p.fino, inizio: conta && r ? Math.max(0, r.secondi - MARGINE) : 0, conta }
}

/** Uno speciale da aprire: solo se è davvero di quel titolo e gli ospiti lo vedono. */
export function specialeDaAprire(db: DB, ospite: number, animeId: number, id: number) {
  const s = trovaSpeciale(visibili(db, animeId).size ? sulNasDi(db, animeId).get(animeId) : undefined, id)
  if (!s.file[0].web) throw new ErroreDati('Il browser non può aprire il formato di questo video', 409)
  const v = cerca(db, ospite, animeId)
  const p = v && puntoDi(db, 'ospite', v.id, s.chiave)
  return { file: s.file[0].id, episodio: s.dopo + 0.5, fino: s.dopo + 0.5, inizio: p && !p.visto ? Math.max(0, p.secondi - MARGINE) : 0, conta: !p?.visto }
}

/** Uno speciale visto, o da rimettere tra quelli da vedere. */
export function segnaSpecialeOspite(db: DB, ospite: number, animeId: number, id: number, visto: boolean) {
  transazione(db, () => {
    const v = trova(db, ospite, animeId)
    const { chiave } = trovaSpeciale(sulNasDi(db, animeId).get(animeId), id)
    if (!visto) return togliPunto(db, 'ospite', v.id, chiave)
    if (puntoDi(db, 'ospite', v.id, chiave)?.visto) return
    const ora = Date.now()
    scriviVisto(db, 'ospite', v.id, chiave, ora)
    scrivi(db, v.id, { ...v, stato: v.stato === 'completato' ? v.stato : 'in_corso', iniziata_il: v.iniziata_il ?? ora, vista_il: ora })
    const t = totale(db, animeId)
    if (v.stato !== 'completato' && t !== null && v.episodio >= t && !restano(db, 'ospite', v.id, animeId)) modifica(db, ospite, animeId, { stato: 'completato' })
  })
}

/** Posizione di uno speciale: conta sempre, finché non è visto. */
export function registraSpeciale(db: DB, ospite: number, animeId: number, id: number, { secondi, durata }: { secondi: number; durata: number }): { visto: boolean } {
  return transazione(db, () => {
    if (!visibili(db, animeId).size) throw new ErroreDati('Titolo non trovato', 404)
    const { chiave } = trovaSpeciale(sulNasDi(db, animeId).get(animeId), id)
    const prima = cerca(db, ospite, animeId)
    if (prima && puntoDi(db, 'ospite', prima.id, chiave)?.visto) return { visto: true }
    if (secondi > durata || secondi < MINIMO) return { visto: false }
    // Un titolo finito e tolto dalla lista, qui, non ricomincia: si sta solo guardando uno speciale.
    if (prima && !prima.in_lista) db.prepare('UPDATE ospite_visione SET in_lista = 1, visione_id = NULL WHERE id = ?').run(prima.id)
    else aggiungi(db, ospite, animeId)
    const v = trova(db, ospite, animeId)
    if (secondi / durata >= SOGLIA) {
      segnaSpecialeOspite(db, ospite, animeId, id, true)
      return { visto: true }
    }
    if (v.stato !== 'in_corso' && v.stato !== 'completato') modifica(db, ospite, animeId, { stato: 'in_corso' })
    salvaPunto(db, 'ospite', v.id, chiave, secondi, durata)
    return { visto: false }
  })
}

/** Posizione del video. Conta solo il prossimo episodio: riguardarne uno vecchio, o saltare avanti, non cambia l'avanzamento. */
export function registra(db: DB, ospite: number, animeId: number, { episodio, secondi, durata }: { episodio: number; secondi: number; durata: number }): { visto: boolean } {
  return transazione(db, () => {
    const prima = cerca(db, ospite, animeId)
    if (!prima && !visibili(db, animeId).size) throw new ErroreDati('Titolo non trovato', 404)
    const visto = prima?.stato === 'completato' || episodio <= (prima?.episodio ?? 0)
    if (visto || episodio !== (prima?.episodio ?? 0) + 1 || secondi > durata || secondi < MINIMO) return { visto }
    aggiungi(db, ospite, animeId)
    const { id, stato } = trova(db, ospite, animeId)
    if (secondi / durata >= SOGLIA) {
      const fino = presenti(db, [animeId]).get(animeId)?.find((e) => e.numero === episodio)?.fino ?? episodio
      modifica(db, ospite, animeId, { episodio: Math.min(fino, totale(db, animeId) ?? Infinity) })
      db.prepare('DELETE FROM ospite_ripresa WHERE ospite_visione_id = ?').run(id)
      return { visto: true }
    }
    if (stato !== 'in_corso') modifica(db, ospite, animeId, { stato: 'in_corso' })
    db.prepare(`INSERT INTO ospite_ripresa (ospite_visione_id, episodio, secondi, durata, il) VALUES (?,?,?,?,?)
      ON CONFLICT(ospite_visione_id) DO UPDATE SET episodio=excluded.episodio, secondi=excluded.secondi, durata=excluded.durata, il=excluded.il`)
      .run(id, episodio, Math.floor(secondi), Math.floor(durata), Date.now())
    return { visto: false }
  })
}

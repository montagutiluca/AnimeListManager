import { stat } from 'node:fs/promises'
import { transazione, type DB } from './db.ts'
import type { Disco, Luogo } from './disco.ts'
import { ErroreDati } from './errori.ts'
import { daTracce } from './lingue.ts'

/*
 * File che nel browser non si vedono o non si sentono. Dal nome si riconosce solo il contenitore: audio e video
 * li conosce VideoOptimizer, che scrive un elenco di tutti i video. Qui lo si legge e si agganciano ai file avvisi e lingue delle tracce.
 * L'avviso sparisce da solo quando il file risulta convertito: ha cambiato estensione o dimensione.
 */

/** chiuso: non si vede; muto: si vede senza audio; forse: dipende dal browser e dal dispositivo. */
export type Esito = 'chiuso' | 'muto' | 'forse'

const MB = 2 ** 20
/** L'elenco arrotonda a un decimale di MB. */
const TOLLERANZA = 0.06 * MB

export function esitoDi(motivo: string): Esito {
  const pezzi = motivo.split(', ')
  if (pezzi.some((p) => !p.startsWith('audio ') && p !== 'video H.264 10 bit')) return 'chiuso'
  // Vorbis e Opus dentro un MKV si sentono in Chrome ed Edge, non ovunque.
  return pezzi.some((p) => p.startsWith('audio ') && !/^audio (vorbis|opus|flac)$/.test(p)) ? 'muto' : 'forse'
}

function campi(riga: string): string[] {
  // Con ";" davanti ogni campo comincia allo stesso modo, anche il primo quando è vuoto.
  return [...`;${riga}`.matchAll(/;(?:"((?:[^"]|"")*)"|([^;]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2] ?? '')
}

export function leggiCsv(testo: string): { motivo: string; percorso: string; byte: number; audio: string; sottotitoli: string; indicate: string }[] {
  const [testata, ...righe] = testo.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const nomi = campi(testata ?? '')
  const [motivo, percorso, peso, audio, sottotitoli, indicate] = ['Motivo', 'Percorso', 'Dimensione (MB)', 'Audio', 'Sottotitoli', 'Lingue indicate'].map((n) => nomi.indexOf(n))
  if (motivo < 0 || percorso < 0 || peso < 0) throw new ErroreDati('Il file non è un elenco di VideoOptimizer')
  return righe.map(campi).map((c) => ({ motivo: c[motivo] ?? '', percorso: c[percorso] ?? '', byte: Math.round(Number((c[peso] ?? '').replace(',', '.')) * MB), audio: c[audio] ?? '', sottotitoli: c[sottotitoli] ?? '', indicate: c[indicate] ?? '' }))
    .filter((r) => r.percorso && Number.isFinite(r.byte))
}

/** I nomi di Windows non distinguono maiuscole e minuscole, e il NAS usa "/". */
const chiave = (p: string) => p.replaceAll('\\', '/').normalize('NFC').toLowerCase()

/** Dal percorso visto dal PC a quello usato dall'app. */
function localizza(disco: Disco) {
  const radici: [string, Luogo, string][] = [[disco.percorsi.archivio, 'archivio', ''], [disco.percorsi.locale, 'locale', '']]
  // Film e telefilm stanno accanto alla cartella degli anime, con il loro nome.
  for (const a of disco.altre ?? []) {
    radici.push([disco.percorsi.archivio.replace(/[^\\/]+[\\/]*$/, a), 'archivio', `@${a}/`], [disco.diretto('archivio', `@${a}`) ?? '', 'archivio', `@${a}/`])
  }
  const pronte = radici.filter(([r]) => r).map(([r, luogo, prima]) => [`${chiave(r).replace(/\/+$/, '')}/`, luogo, prima] as const)
  return (percorso: string) => {
    const p = chiave(percorso)
    const r = pronte.find(([radice]) => p.startsWith(radice))
    return r ? `${r[1]}|${chiave(r[2])}${p.slice(r[0].length)}` : null
  }
}

/** Vero se il file ha ancora la dimensione dell'elenco, o se non si può sapere. */
async function uguale(disco: Disco, f: { luogo: Luogo; percorso: string; byte: number }): Promise<boolean> {
  const p = disco.diretto(f.luogo, f.percorso)
  const s = p ? await stat(p).catch(() => null) : null
  return !s || Math.abs(s.size - f.byte) <= TOLLERANZA
}
async function dividi<T extends { luogo: Luogo; percorso: string; byte: number }>(disco: Disco, file: T[]) {
  const uguali: T[] = [], cambiati: T[] = []
  for (let i = 0; i < file.length; i += 32) {
    const blocco = file.slice(i, i + 32)
    const esiti = await Promise.all(blocco.map((f) => uguale(disco, f)))
    blocco.forEach((f, n) => (esiti[n] ? uguali : cambiati).push(f))
  }
  return { uguali, cambiati }
}

export function stato(db: DB) {
  const n = Object.fromEntries((db.prepare('SELECT esito, count(*) AS n FROM problema_web GROUP BY esito').all() as { esito: Esito; n: number }[]).map((r) => [r.esito, r.n]))
  const letto = db.prepare("SELECT valore FROM impostazione WHERE chiave = 'problemi_letti'").get() as { valore: string } | undefined
  return { letto_il: letto ? Number(letto.valore) : null, chiusi: n.chiuso ?? 0, muti: n.muto ?? 0, forse: n.forse ?? 0 }
}

/** Sostituisce l'elenco di prima. `sistemati`: file già convertiti dopo l'analisi; `altrove`: file che l'app non conosce. */
export async function carica(db: DB, disco: Disco, testo: string, il = Date.now()) {
  const righe = leggiCsv(testo)
  const trova = localizza(disco)
  const noti = new Map((db.prepare('SELECT id, luogo, percorso FROM file').all() as { id: number; luogo: Luogo; percorso: string }[]).map((f) => [`${f.luogo}|${chiave(f.percorso)}`, f]))
  const trovati = righe.flatMap((r) => {
    const f = noti.get(trova(r.percorso) ?? '')
    return f ? [{ ...f, motivo: r.motivo, byte: r.byte, indicate: r.indicate, lingue: daTracce(r.audio, r.sottotitoli) }] : []
  })
  if (righe.length && !trovati.length) throw new ErroreDati('Nessun file dell\'elenco sta nelle cartelle dell\'app: rileggi le cartelle e riprova')
  const { uguali, cambiati } = await dividi(disco, trovati.filter((f) => f.motivo))
  transazione(db, () => {
    db.exec('DELETE FROM problema_web')
    const ins = db.prepare('INSERT OR REPLACE INTO problema_web (file_id, esito, motivo, byte) SELECT id, ?, ?, ? FROM file WHERE id = ?')
    for (const f of uguali) ins.run(esitoDi(f.motivo), f.motivo, f.byte, f.id)
    db.exec('DELETE FROM traccia')
    const traccia = db.prepare('INSERT OR REPLACE INTO traccia (file_id, lingue) SELECT id, ? FROM file WHERE id = ?')
    for (const f of trovati) if (f.lingue.length) traccia.run(f.lingue.join(','), f.id)
    db.exec('DELETE FROM lingua_indicata')
    const indicata = db.prepare('INSERT OR REPLACE INTO lingua_indicata (file_id, valore) SELECT id, ? FROM file WHERE id = ?')
    for (const f of trovati) if (/^\d+:[a-z]{2,3}(,\d+:[a-z]{2,3})*$/.test(f.indicate)) indicata.run(f.indicate, f.id)
    db.prepare("INSERT INTO impostazione VALUES ('problemi_letti', ?) ON CONFLICT(chiave) DO UPDATE SET valore=excluded.valore").run(String(il))
  })
  return { trovati: uguali.length, sistemati: cambiati.length, altrove: righe.length - trovati.length, ...stato(db) }
}

/** Dopo ogni lettura delle cartelle: toglie l'avviso ai file convertiti nel frattempo. */
export async function togliSistemati(db: DB, disco: Disco) {
  const { cambiati } = await dividi(disco, db.prepare('SELECT f.id, f.luogo, f.percorso, p.byte FROM problema_web p JOIN file f ON f.id = p.file_id').all() as { id: number; luogo: Luogo; percorso: string; byte: number }[])
  const via = db.prepare('DELETE FROM problema_web WHERE file_id = ?')
  transazione(db, () => { for (const f of cambiati) via.run(f.id) })
}

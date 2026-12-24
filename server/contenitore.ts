import type { FileHandle } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'

/*
 * Che cosa c'è dentro un MKV o un MP4: tracce audio e sottotitoli. Si leggono solo le intestazioni, senza programmi esterni.
 * Il browser suona sempre la prima traccia che conosce e non lascia scegliere: per farne sentire un'altra gli si mandano
 * gli stessi byte del file, con le tracce non scelte rese irriconoscibili ("toppe"). La lunghezza non cambia e il file non si tocca.
 */

export interface Audio { indice: number; codec: string; lingua: string; titolo: string; canali: number; commento: boolean; /** Il browser la sa leggere. */ web: boolean }
export interface Sottotitolo { indice: number; codec: string; lingua: string; titolo: string; /** Solo cartelli e battute straniere. */ cartelli: boolean; commento: boolean; /** false: sono immagini. */ testo: boolean }
export interface Toppa { da: number; byte: Buffer }
/** [inizio, fine, testo, in alto]: il testo ha solo <i> e </i>. */
export type Battuta = [number, number, string, 0 | 1]

export interface Contenitore {
  byte: number
  audio: Audio[]
  sottotitoli: Sottotitolo[]
  toppe(audio: number): Toppa[]
  /** Consegna le battute man mano che le trova, partendo da `vicino` (secondi) quando deve scorrere tutto il file. */
  battute(fh: FileHandle, indici: number[], vicino: number, trovata: (indice: number, b: Battuta) => void): Promise<void>
  /** false: per trovare i sottotitoli va letto tutto il file, quindi conviene cercarli tutti insieme. */
  indicizzato(indice: number): boolean
}

const CARTELLI = /\bforc|\bforz|cartell|\bsigns?\b/i
const COMMENTO = /comment/i
const MASSIMO = 64 * 2 ** 20

/** Legge a finestre: molte letture piccole e vicine diventano una sola. */
class Lettore {
  private da = 0
  private finestra = Buffer.alloc(0)
  private readonly fh: FileHandle
  readonly byte: number
  private readonly passo: number
  constructor(fh: FileHandle, byte: number, passo = 128 * 1024) { this.fh = fh; this.byte = byte; this.passo = passo }
  /** Subito, se è già nella finestra. */
  ha(pos: number, n: number): Buffer | null {
    const p = pos - this.da
    return p >= 0 && p + n <= this.finestra.length ? this.finestra.subarray(p, p + n) : null
  }
  async leggi(pos: number, n: number): Promise<Buffer> {
    if (n > MASSIMO) throw new Error('blocco troppo grande')
    const voluti = Math.max(0, Math.min(n, this.byte - pos))
    const gia = this.ha(pos, voluti)
    if (gia) return gia
    const b = Buffer.allocUnsafe(Math.min(Math.max(voluti, this.passo), Math.max(0, this.byte - pos)))
    let letti = 0
    while (letti < b.length) {
      const { bytesRead } = await this.fh.read(b, letti, b.length - letti, pos + letti)
      if (!bytesRead) break
      letti += bytesRead
    }
    this.da = pos
    this.finestra = b.subarray(0, letti)
    return this.finestra.subarray(0, voluti)
  }
}

async function aBlocchi<T>(cose: T[], insieme: number, fa: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: insieme }, async () => { while (i < cose.length) await fa(cose[i++]) }))
}

// ---------- Testo ----------
const ENTITA: Record<string, string> = { amp: '&', lt: '‹', gt: '›', nbsp: ' ', quot: '"', apos: '\'' }
/** Toglie stili e posizioni di SRT e ASS, tranne il corsivo e "in alto". */
export function pulisci(grezzo: string): { testo: string; alto: 0 | 1 } | null {
  // I disegni ASS (\p1) sono coordinate, non parole.
  if (/\{[^}]*\\p[1-9]/.test(grezzo)) return null
  const alto = /\{[^}]*\\an[789]/.test(grezzo) ? 1 : 0
  const testo = grezzo.replaceAll('\0', '').replaceAll('\r', '')
    .replace(/\{[^}]*?\\i([01])[^}]*\}/g, (_, x: string) => (x === '1' ? '\u0001' : '\u0002')).replace(/\{[^}]*\}/g, '')
    .replace(/\\N|\\n/g, '\n').replaceAll('\\h', ' ')
    .replace(/<i>/gi, '\u0001').replace(/<\/i>/gi, '\u0002').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&(amp|lt|gt|nbsp|quot|apos);/g, (_, x: string) => ENTITA[x])
    .replaceAll('<', '‹').replaceAll('>', '›').replaceAll('\u0001', '<i>').replaceAll('\u0002', '</i>')
    .split('\n').map((r) => r.trim()).filter((r) => r.replace(/<\/?i>/g, '')).join('\n')
  return testo ? { testo, alto } : null
}

// ---------- MKV ----------
/** Numero a lunghezza variabile. `grezzo`: con il segno di lunghezza, come negli identificativi. -1: lunghezza ignota. */
function numero(b: Buffer, p: number, grezzo = false): [valore: number, lungo: number] {
  let n = 1
  while (n <= 8 && !(b[p] & (0x80 >> (n - 1)))) n++
  if (n > 8 || p + n > b.length) throw new Error('intestazione non valida')
  let v = grezzo ? b[p] : b[p] & (0xff >> n)
  let tutti = (b[p] & (0xff >> n)) === 0xff >> n
  for (let i = 1; i < n; i++) { v = v * 256 + b[p + i]; tutti &&= b[p + i] === 0xff }
  return [!grezzo && tutti ? -1 : v, n]
}
function* figli(b: Buffer): Generator<{ id: number; da: number; dati: Buffer }> {
  let p = 0
  while (p < b.length - 1) {
    const [id, a] = numero(b, p, true)
    const [lungo, c] = numero(b, p + a)
    const da = p + a + c
    const fine = lungo < 0 ? b.length : Math.min(b.length, da + lungo)
    yield { id, da, dati: b.subarray(da, fine) }
    p = fine
  }
}
const intero = (b: Buffer) => { let n = 0; for (const x of b) n = n * 256 + x; return n }
const scritta = (b: Buffer) => b.toString('utf8').replace(/\0+$/, '')

interface TracciaMkv { numero: number; tipo: number; codec: string; daCodec: number; lingua: string; titolo: string; canali: number; forzata: boolean; commento: boolean; compressa: 'no' | 'zlib' | 'altro' | Buffer }
const [SEGMENTO, INDICI, INFO, TRACCE, RIMANDI, CLUSTER] = [0x18538067, 0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1c53bb6b, 0x1f43b675]

function leggiTraccia(b: Buffer, base: number): TracciaMkv {
  const t: TracciaMkv = { numero: 0, tipo: 0, codec: '', daCodec: 0, lingua: 'eng', titolo: '', canali: 2, forzata: false, commento: false, compressa: 'no' }
  for (const { id, da, dati } of figli(b)) {
    if (id === 0xd7) t.numero = intero(dati)
    else if (id === 0x83) t.tipo = intero(dati)
    else if (id === 0x86) { t.codec = scritta(dati); t.daCodec = base + da }
    else if (id === 0x22b59c) t.lingua = scritta(dati)
    else if (id === 0x536e) t.titolo = scritta(dati)
    else if (id === 0x55aa) t.forzata = intero(dati) === 1
    else if (id === 0x55af) t.commento = intero(dati) === 1
    else if (id === 0xe1) { for (const x of figli(dati)) if (x.id === 0x9f) t.canali = intero(x.dati) }
    else if (id === 0x6d80) {
      for (const e of figli(dati)) if (e.id === 0x6240) for (const x of figli(e.dati)) {
        if (x.id === 0x5035) t.compressa = 'altro'
        if (x.id !== 0x5034) continue
        const c = Object.fromEntries([...figli(x.dati)].map((y) => [y.id, y.dati])) as Record<number, Buffer | undefined>
        const algo = c[0x4254] ? intero(c[0x4254]) : 0
        t.compressa = algo === 0 ? 'zlib' : algo === 3 ? Buffer.from(c[0x4255] ?? Buffer.alloc(0)) : 'altro'
      }
    }
  }
  return t
}

async function apriMkv(fh: FileHandle, byte: number): Promise<Contenitore> {
  const l = new Lettore(fh, byte)
  const testa = async (pos: number) => {
    const b = await l.leggi(pos, 16)
    const [id, a] = numero(b, 0, true)
    const [lungo, c] = numero(b, a)
    return { id, da: pos + a + c, lungo }
  }
  const primo = await testa(0)
  if (primo.id !== 0x1a45dfa3) throw new Error('non è un MKV')
  let s = await testa(primo.da + primo.lungo)
  while (s.id !== SEGMENTO) s = await testa(s.da + s.lungo)
  const base = s.da
  const fine = s.lungo < 0 ? byte : Math.min(byte, base + s.lungo)
  const dove = new Map<number, number>()
  let scala = 1e6, primoCluster = fine
  const tracce: TracciaMkv[] = []
  const leggiTracce = async (da: number, lungo: number) => {
    const b = Buffer.from(await l.leggi(da, lungo))
    for (const x of figli(b)) if (x.id === 0xae) tracce.push(leggiTraccia(x.dati, da + x.da))
  }
  for (let pos = base; pos < fine - 1;) {
    const e = await testa(pos)
    if (e.id === CLUSTER) { primoCluster = pos; break }
    if (e.id === INDICI) {
      for (const x of figli(Buffer.from(await l.leggi(e.da, e.lungo)))) {
        if (x.id !== 0x4dbb) continue // riempitivi e somme di controllo
        const c = Object.fromEntries([...figli(x.dati)].map((y) => [y.id, y.dati])) as Record<number, Buffer | undefined>
        if (c[0x53ab] && c[0x53ac]) dove.set(intero(c[0x53ab]), base + intero(c[0x53ac]))
      }
    } else if (e.id === INFO) {
      for (const x of figli(await l.leggi(e.da, e.lungo))) if (x.id === 0x2ad7b1) scala = intero(x.dati)
    } else if (e.id === TRACCE) await leggiTracce(e.da, e.lungo)
    else if (e.id === RIMANDI) dove.set(RIMANDI, pos)
    if (e.lungo < 0) break
    pos = e.da + e.lungo
  }
  if (!tracce.length && dove.has(TRACCE)) { const e = await testa(dove.get(TRACCE)!); if (e.id === TRACCE) await leggiTracce(e.da, e.lungo) }
  if (!tracce.length) throw new Error('nessuna traccia')
  const secondi = scala / 1e9
  const suoni = tracce.filter((t) => t.tipo === 2)
  const subs = tracce.filter((t) => t.tipo === 17)

  // L'indice dice dove sono le immagini chiave e, quasi sempre, anche ogni sottotitolo.
  interface Rimando { tempo: number; cluster: number; rel: number | null; durata: number | null }
  const rimandi = new Map<number, Rimando[]>()
  const da = dove.get(RIMANDI)
  if (da !== undefined && da < byte) {
    // Un indice rovinato non impedisce di guardare: i sottotitoli si cercano scorrendo il file.
    await (async () => {
      const e = await testa(da)
      if (e.id !== RIMANDI) return
      for (const p of figli(Buffer.from(await l.leggi(e.da, e.lungo)))) {
        if (p.id !== 0xbb) continue
        let tempo = 0
        for (const x of figli(p.dati)) {
          if (x.id === 0xb3) tempo = intero(x.dati)
          if (x.id !== 0xb7) continue
          const r: Rimando = { tempo, cluster: 0, rel: null, durata: null }
          let traccia = 0
          for (const y of figli(x.dati)) {
            if (y.id === 0xf7) traccia = intero(y.dati)
            else if (y.id === 0xf1) r.cluster = base + intero(y.dati)
            else if (y.id === 0xf0) r.rel = intero(y.dati)
            else if (y.id === 0xb2) r.durata = intero(y.dati)
          }
          const suoi = rimandi.get(traccia)
          if (suoi) suoi.push(r); else rimandi.set(traccia, [r])
        }
      }
    })().catch(() => rimandi.clear())
  }
  const indicizzato = (i: number) => { const r = rimandi.get(subs[i].numero); return !!r?.length && r.every((x) => x.rel !== null) }

  const battuta = (t: TracciaMkv, blocco: Buffer, tempo: number, durata: number | null): Battuta | null => {
    const [, n] = numero(blocco, 0)
    const inizio = tempo + blocco.readInt16BE(n)
    let dati = blocco.subarray(n + 3)
    if (t.compressa === 'zlib') { try { dati = inflateSync(dati) } catch { return null } } else if (Buffer.isBuffer(t.compressa)) dati = Buffer.concat([t.compressa, dati])
    let testo = dati.toString('utf8')
    // ReadOrder, Layer, Style, Name, tre margini, Effect: il testo viene dopo l'ottava virgola.
    if (/S_TEXT\/(ASS|SSA)/.test(t.codec)) testo = /^(?:[^,]*,){8}([\s\S]*)$/.exec(testo)?.[1] ?? ''
    const p = pulisci(testo)
    return p && [inizio * secondi, durata === null ? NaN : (inizio + durata) * secondi, p.testo, p.alto]
  }
  /** Un blocco semplice o un gruppo con la durata. */
  const daElemento = (id: number, dati: Buffer, tempo: number, t: TracciaMkv, durata: number | null = null) => {
    let blocco: Buffer | null = id === 0xa3 ? dati : null
    if (id === 0xa0) for (const x of figli(dati)) { if (x.id === 0xa1) blocco = x.dati; else if (x.id === 0x9b) durata = intero(x.dati) }
    return blocco && numero(blocco, 0)[0] === t.numero ? battuta(t, blocco, tempo, durata) : null
  }

  return {
    byte,
    audio: suoni.map((t, indice) => ({ indice, codec: t.codec, lingua: t.lingua, titolo: t.titolo, canali: t.canali, commento: t.commento || COMMENTO.test(t.titolo), web: /^A_(AAC|MPEG\/L3|OPUS|VORBIS|FLAC)/.test(t.codec) })),
    sottotitoli: subs.map((t, indice) => ({ indice, codec: t.codec, lingua: t.lingua, titolo: t.titolo, cartelli: t.forzata || CARTELLI.test(t.titolo), commento: t.commento || COMMENTO.test(t.titolo), testo: /^S_TEXT\/(UTF8|ASS|SSA|ASCII)/.test(t.codec) && t.compressa !== 'altro' })),
    toppe: (scelta) => suoni.flatMap((t, i) => (i === scelta ? [] : [{ da: t.daCodec, byte: Buffer.from('X') }])),
    indicizzato,
    async battute(fh, indici, vicino, trovata) {
      if (indici.every(indicizzato)) {
        for (const i of indici) {
          const t = subs[i]
          const gruppi = new Map<number, Rimando[]>()
          for (const r of rimandi.get(t.numero)!) gruppi.set(r.cluster, [...gruppi.get(r.cluster) ?? [], r])
          await aBlocchi([...gruppi], 8, async ([pos, suoi]) => {
            const l = new Lettore(fh, byte, 4096)
            const b = await l.leggi(pos, 64)
            const [id, a] = numero(b, 0, true)
            if (id !== CLUSTER) return
            const inizio = pos + a + numero(b, a)[1]
            let tempo = 0
            for (const x of figli(b.subarray(inizio - pos))) if (x.id === 0xe7) { tempo = intero(x.dati); break }
            for (const r of suoi) {
              const e = await l.leggi(inizio + r.rel!, 16)
              const [tipo, c] = numero(e, 0, true)
              const [lungo, d] = numero(e, c)
              if ((tipo !== 0xa0 && tipo !== 0xa3) || lungo < 0) continue
              const x = daElemento(tipo, await l.leggi(inizio + r.rel! + c + d, lungo), tempo, t, r.durata)
              if (x) trovata(i, x)
            }
          })
        }
        return
      }
      const voluti = new Map(indici.map((i) => [subs[i].numero, i]))
      const l = new Lettore(fh, byte, 256 * 1024)
      const scorri = async (da: number, a: number) => {
        let pos = da, tempo = 0
        while (pos < a - 1) {
          const b = l.ha(pos, 16) ?? await l.leggi(pos, 16)
          if (b.length < 2) return
          const [id, n] = numero(b, 0, true)
          const [lungo, m] = numero(b, n)
          const dati = pos + n + m
          // Nel cluster si entra; tutto il resto si salta, tranne i blocchi che interessano.
          if (id === CLUSTER) { pos = dati; continue }
          if (lungo < 0) return
          if (id === 0xe7) tempo = intero(l.ha(dati, lungo) ?? await l.leggi(dati, lungo))
          else if (id === 0xa3 || id === 0xa0) {
            const c = l.ha(dati, 24) ?? await l.leggi(dati, 24)
            // In un gruppo il blocco sta davanti: senza leggerlo tutto si vede di che traccia è.
            let p = 0
            if (id === 0xa0 && c[0] === 0xa1) p = 1 + numero(c, 1)[1]
            const i = voluti.get(numero(c, p)[0])
            if (i !== undefined && lungo < 2 ** 20) {
              const x = daElemento(id, l.ha(dati, lungo) ?? await l.leggi(dati, lungo), tempo, subs[i])
              if (x) trovata(i, x)
            }
          }
          pos = dati + lungo
        }
      }
      const video = tracce.find((t) => t.tipo === 1)
      let parte = primoCluster
      for (const r of rimandi.get(video?.numero ?? -1) ?? []) if (r.tempo * secondi <= vicino - 30 && r.cluster > parte) parte = r.cluster
      await scorri(parte, fine)
      if (parte > primoCluster) await scorri(primoCluster, parte)
    },
  }
}

// ---------- MP4 ----------
interface Scatola { tipo: string; pos: number; da: number; a: number }
function* scatole(b: Buffer, da: number, a: number): Generator<Scatola> {
  for (let p = da; p + 8 <= a;) {
    let lungo = b.readUInt32BE(p), testa = 8
    if (lungo === 1 && p + 16 <= a) { lungo = Number(b.readBigUInt64BE(p + 8)); testa = 16 }
    if (lungo === 0) lungo = a - p
    if (lungo < testa) return
    yield { tipo: b.toString('latin1', p + 4, p + 8), pos: p, da: p + testa, a: Math.min(a, p + lungo) }
    p += lungo
  }
}
const trova = (b: Buffer, s: Scatola | undefined, ...via: string[]): Scatola | undefined => {
  for (const tipo of via) s = s && [...scatole(b, s.da, s.a)].find((x) => x.tipo === tipo)
  return s
}
/** La lingua sono tre lettere da cinque bit. */
const linguaMp4 = (n: number) => (n < 0x400 || n === 0x7fff ? 'und' : String.fromCharCode(...[10, 5, 0].map((k) => ((n >> k) & 31) + 0x60)))

async function apriMp4(fh: FileHandle, byte: number): Promise<Contenitore> {
  const l = new Lettore(fh, byte)
  let base = -1, b = Buffer.alloc(0)
  for (let pos = 0; pos + 8 <= byte;) {
    const h = await l.leggi(pos, 16)
    let lungo = h.readUInt32BE(0)
    if (lungo === 1) lungo = Number(h.readBigUInt64BE(8))
    if (lungo === 0) lungo = byte - pos
    if (lungo < 8) break
    if (h.toString('latin1', 4, 8) === 'moov') { base = pos; b = Buffer.from(await l.leggi(pos, lungo)); break }
    pos += lungo
  }
  if (base < 0) throw new Error('non è un MP4')
  const moov = [...scatole(b, 0, b.length)][0]
  const mvhd = trova(b, moov, 'mvhd')
  const scalaFilm = mvhd ? b.readUInt32BE(mvhd.da + (b[mvhd.da] === 1 ? 20 : 12)) : 1000
  const tracce = [...scatole(b, moov.da, moov.a)].filter((x) => x.tipo === 'trak').flatMap((trak) => {
    const tkhd = trova(b, trak, 'tkhd'), mdhd = trova(b, trak, 'mdia', 'mdhd'), hdlr = trova(b, trak, 'mdia', 'hdlr'), stbl = trova(b, trak, 'mdia', 'minf', 'stbl')
    const stsd = trova(b, stbl, 'stsd')
    if (!tkhd || !mdhd || !hdlr || !stbl || !stsd) return []
    const v1 = b[mdhd.da] === 1
    const voce = [...scatole(b, stsd.da + 8, stsd.a)][0]
    return [{ trak, tkhd, stbl, voce, tipo: b.toString('latin1', hdlr.da + 8, hdlr.da + 12), scala: b.readUInt32BE(mdhd.da + (v1 ? 20 : 12)) || 1, lingua: linguaMp4(b.readUInt16BE(mdhd.da + (v1 ? 32 : 20))) }]
  })
  type Traccia = (typeof tracce)[number]
  const suoni = tracce.filter((t) => t.tipo === 'soun')
  const subs = tracce.filter((t) => ['sbtl', 'subt', 'subp'].includes(t.tipo) || (t.tipo === 'text' && t.voce?.tipo === 'tx3g'))
  const webMp4 = (t: Traccia) => {
    if (t.voce?.tipo === 'Opus' || t.voce?.tipo === 'fLaC' || t.voce?.tipo === '.mp3') return true
    if (t.voce?.tipo !== 'mp4a') return false
    // Dentro "mp4a" il tipo vero sta nel descrittore: 0x40, 0x66-0x68 = AAC, 0x69 e 0x6b = MP3.
    const e = b.indexOf('esds', t.voce.da, 'latin1')
    const d = e > 0 && e < t.voce.a ? b.indexOf(4, e + 8 + 4) : -1
    if (d < 0 || d >= t.voce.a) return true
    let p = d + 1
    while (b[p] & 0x80) p++
    return [0x40, 0x66, 0x67, 0x68, 0x69, 0x6b].includes(b[p + 1])
  }
  const tabella = (s: Scatola | undefined) => (s ? { n: b.readUInt32BE(s.da + 4), da: s.da + 8 } : { n: 0, da: 0 })
  const campioni = (t: Traccia) => {
    const [stts, stsc, stco, co64] = ['stts', 'stsc', 'stco', 'co64'].map((x) => trova(b, t.stbl, x))
    const stsz = trova(b, t.stbl, 'stsz')
    if (!stts || !stsc || !stsz || !(stco ?? co64)) return []
    const fisso = b.readUInt32BE(stsz.da + 4), quanti = b.readUInt32BE(stsz.da + 8)
    if (quanti > 200_000) return []
    const pezzi = tabella(stco ?? co64), regole = tabella(stsc), durate = tabella(stts)
    // Un montaggio può spostare l'inizio della traccia rispetto al video.
    let sposta = 0
    const elst = trova(b, t.trak, 'edts', 'elst')
    if (elst) {
      const v1 = b[elst.da] === 1, e = tabella(elst)
      for (let i = 0, p = e.da; i < e.n; i++, p += v1 ? 20 : 12) {
        const lungo = v1 ? Number(b.readBigUInt64BE(p)) : b.readUInt32BE(p)
        const dal = v1 ? Number(b.readBigInt64BE(p + 8)) : b.readInt32BE(p + 4)
        if (dal >= 0) { sposta -= dal / t.scala; break }
        sposta += lungo / scalaFilm
      }
    }
    const out: { pos: number; lungo: number; da: number; a: number }[] = []
    let k = 0, tempo = 0, gruppo = 0, usati = 0, regola = 0
    for (let c = 0; c < pezzi.n && k < quanti; c++) {
      while (regola + 1 < regole.n && b.readUInt32BE(regole.da + (regola + 1) * 12) <= c + 1) regola++
      let pos = stco ? b.readUInt32BE(pezzi.da + c * 4) : Number(b.readBigUInt64BE(pezzi.da + c * 8))
      for (let i = b.readUInt32BE(regole.da + regola * 12 + 4); i > 0 && k < quanti; i--, k++) {
        const lungo = fisso || b.readUInt32BE(stsz.da + 12 + k * 4)
        while (gruppo < durate.n && usati >= b.readUInt32BE(durate.da + gruppo * 8)) { gruppo++; usati = 0 }
        const d = gruppo < durate.n ? b.readUInt32BE(durate.da + gruppo * 8 + 4) : 0
        usati++
        out.push({ pos, lungo, da: tempo / t.scala + sposta, a: (tempo + d) / t.scala + sposta })
        tempo += d
        pos += lungo
      }
    }
    return out
  }
  return {
    byte,
    audio: suoni.map((t, indice) => ({ indice, codec: t.voce?.tipo ?? '', lingua: t.lingua, titolo: '', canali: t.voce ? b.readUInt16BE(t.voce.da + 16) : 2, commento: false, web: webMp4(t) })),
    sottotitoli: subs.map((t, indice) => ({ indice, codec: t.voce?.tipo ?? '', lingua: t.lingua, titolo: '', cartelli: t.voce?.tipo === 'tx3g' && (b.readUInt32BE(t.voce.da + 8) & 0x80000000) !== 0, commento: false, testo: t.voce?.tipo === 'tx3g' })),
    toppe: (scelta) => suoni.flatMap((t, i) => {
      if (i !== scelta) return [{ da: base + t.trak.pos + 4, byte: Buffer.from('free') }]
      // Le tracce dopo la prima sono spesso spente: il browser le sceglierebbe senza farle sentire.
      return [{ da: base + t.tkhd.da + 3, byte: Buffer.from([b[t.tkhd.da + 3] | 3]) }]
    }),
    indicizzato: () => true,
    async battute(fh, indici, _vicino, trovata) {
      for (const i of indici) {
        await aBlocchi(campioni(subs[i]).filter((c) => c.lungo > 2 && c.lungo < 2 ** 20), 8, async (c) => {
          const d = await new Lettore(fh, byte, c.lungo).leggi(c.pos, c.lungo)
          if (d.length < 2) return
          const p = pulisci(d.toString('utf8', 2, 2 + d.readUInt16BE(0)))
          if (p) trovata(i, [c.da, c.a, p.testo, p.alto])
        })
      }
    },
  }
}

/** null: formato non previsto, o file rovinato. Il video si guarda lo stesso, senza scelte. */
export async function apriContenitore(fh: FileHandle, byte: number, estensione: string): Promise<Contenitore | null> {
  const apri = /^\.(mkv|webm)$/.test(estensione) ? apriMkv : /^\.(mp4|m4v|mov)$/.test(estensione) ? apriMp4 : null
  return apri ? apri(fh, byte).catch(() => null) : null
}

/** Applica le toppe a un pezzo di file che comincia in `pos`. */
export function rattoppa(pezzo: Buffer, pos: number, toppe: Toppa[]): Buffer {
  let out = pezzo
  for (const t of toppe) {
    const da = Math.max(pos, t.da), a = Math.min(pos + pezzo.length, t.da + t.byte.length)
    if (da >= a) continue
    if (out === pezzo) out = Buffer.from(pezzo)
    t.byte.copy(out, da - pos, da - t.da, a - t.da)
  }
  return out
}

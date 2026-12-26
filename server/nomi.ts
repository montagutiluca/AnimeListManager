/** Riconoscimento dei nomi: da un percorso a serie, stagione ed episodio, e confronto tra titoli. Funzioni pure. */

export const VIDEO = /\.(mp4|mkv|avi|ts|m4v|webm|mov|wmv|ogm)$/i
const EXTRA = /\b(film|movie|the movie|oav|ova|specials?|extra|musical)\b/i
const STAGIONE = /\b(?:stagione|serie|season)\s*0*(\d{1,2})\b/i

/** File che accompagnano un video con lo stesso nome. */
export const COMPAGNO = /\.(srt|ass|ssa|sub|idx|vtt|nfo|jpe?g|png|txt)$/i

export interface Letto {
  /** Cartella della serie, vuota per i file sciolti. */
  cartella: string
  nome: string
  stagione: number
  extra: boolean
  episodio: number | null
  /** "13R": riepilogo o speciale da vedere dopo l'episodio 13, senza numero proprio. */
  riepilogo: boolean
  /** "65-66": ultimo episodio contenuto nello stesso file. Uguale a `episodio` se è uno solo. */
  fino: number | null
}

const ROMANI: Record<string, number> = { II: 2, III: 3, IV: 4, V: 5, VI: 6 }

/** Separa la stagione dal titolo: "Overlord III", "LasTame2", "Season 2", "2nd Season Part 2". */
export function dividiTitolo(titolo: string): { base: string; stagione: number; parte: number } {
  let base = titolo.replace(/\((?:ITA?|TV|\d{4})\)/gi, ' ').trim()
  let stagione = 1
  let parte = 1
  base = base.replace(/[\s:,-]*\b(?:part|cour|parte)\s*(\d)\s*$/i, (_, n) => { parte = Number(n); return '' })
  const segni: [RegExp, (m: RegExpExecArray) => number][] = [
    [/[\s:,-]*\b(\d)(?:st|nd|rd|th)\s+season\b/i, (m) => Number(m[1])],
    [/[\s:,-]*\b(?:stagione|season)\s*0*(\d{1,2})\b/i, (m) => Number(m[1])],
    [/\s(II|III|IV|V|VI)$/, (m) => ROMANI[m[1]]],
    [/(?<!\bNo\.?\s?|\d|\/|\blevel\s?|\blvl\s?)\s?([2-9])$/i, (m) => Number(m[1])],
  ]
  for (const [re, n] of segni) {
    const m = re.exec(base)
    if (!m || !base.slice(0, m.index).trim()) continue
    stagione = n(m)
    base = base.slice(0, m.index) + base.slice(m.index + m[0].length)
    break
  }
  return { base: base.trim(), stagione, parte }
}

type Trovato = { nome: string; stagione?: number; episodio: number; extra?: boolean; cifre?: string; fine?: number }

function leggiNome(s: string): Trovato | null {
  const prove: [RegExp, (m: RegExpExecArray) => Trovato][] = [
    [/^(.*?)[\s.-]*\bS(\d{1,2})\s*E(\d{1,4})\b/i, (m) => ({ nome: m[1], stagione: +m[2], episodio: +m[3] })],
    [/^(.*?)[\s-]*\b(\d{1,2})x(\d{1,4})(?!\d)/i, (m) => ({ nome: m[1], stagione: +m[2], episodio: +m[3] })],
    [/^(.*?)[\s-]*\b(oav|ova|specials?|movie|extra)\s*[-.]?\s*(\d{1,3})\b/i, (m) => ({ nome: `${m[1]} ${m[2]}`, episodio: +m[3], extra: true })],
    [/^(.*?)[\s-]*\b(?:ep|episodio|lesson)[\s.]*(\d{1,4})\b/i, (m) => ({ nome: m[1], episodio: +m[2] })],
    [/^(.*?)[\s-]*\bE(\d{2,4})\b/, (m) => ({ nome: m[1], episodio: +m[2] })],
    [/^(.+?)\s*-\s*(\d{1,4})[a-cR]?(?=\s*(?:[-–[.]|$))/, (m) => ({ nome: m[1], episodio: +m[2] })],
    [/^(\d{1,4})[a-cR]?\s*(?:\[\d+\]\s*)?[-.]/, (m) => ({ nome: '', episodio: +m[1] })],
    [/^(.+?)\s*-\s*(\d{2,4})\b/, (m) => ({ nome: m[1], episodio: +m[2] })],
    [/^(.*\D)(\d{2,4})\s*-/, (m) => ({ nome: m[1], episodio: +m[2] })],
    [/^(.+\D)(\d{1,3})$/, (m) => ({ nome: m[1], episodio: +m[2] })],
  ]
  for (const [re, f] of prove) {
    const m = re.exec(s)
    if (m) return { ...f(m), cifre: m.at(-1)!, fine: m[0].length }
  }
  return null
}

/** Numeri che proseguono subito dopo il primo, senza spazi: "65-66", "87-88-89", "099+100". Altrove è un titolo: "02 - 3-400". */
function altriEpisodi(s: string, t: Trovato): { fino: number; fine: number } {
  let fine = s.lastIndexOf(t.cifre!, t.fine! - 1) + t.cifre!.length
  let fino = t.episodio
  for (;;) {
    const m = /^[-+&](?:E|ep\.?)?(\d{1,4})(?=[\s\-+&.[(\])]|$)/i.exec(s.slice(fine))
    if (!m || Number(m[1]) !== fino + 1) return { fino, fine }
    fino++
    fine += m[0].length
  }
}

const pulisci = (s: string) => s.replace(/[\s._-]+$/, '').replace(/^[\s._-]+/, '').replace(/\s+/g, ' ')

const ETICHETTE: [string, RegExp][] = [
  ['SUB ITA', /\bSUB[\s-]?ITA\b/i], ['ITA', /\bITA\b/], ['FHD', /\b(FHD|FULL HD|1080p)\b/i], ['HD', /\b(HD|720p)\b/], ['SD', /\bSD\b/], ['JP', /\b(JP|JAP)\b/], ['Filler', /\bFiller\b/],
]

/** Scompone il nome di un file già riconosciuto, per poterlo riscrivere senza perdere informazioni. */
export function pezziNome(file: string) {
  const s = file.replace(VIDEO, '').replace(/\.(avi|mp4|mkv)(-\d+)?$/i, '').replace(/_/g, ' ')
  const t = leggiNome(s)
  if (!t) return null
  const etichette: string[] = []
  const { fino, fine } = altriEpisodi(s, t)
  let resto = s.slice(Math.max(t.fine!, fine))
  let intero = s
  for (const [nome, re] of ETICHETTE) {
    if (!re.test(intero)) continue
    etichette.push(nome)
    intero = intero.replace(re, ' ')
    resto = resto.replace(re, ' ')
  }
  const titolo = pulisci(resto.replace(/[([]\s*[)\]]/g, ' ').replace(/^[a-c](?=\s*-)/, ''))
  return {
    prima: file.slice(0, t.fine).slice(0, -t.cifre!.length).replace(/\s+$/, ' ').replace(/\d+x$/, ''),
    serie: pulisci(t.nome), stagione: t.stagione ?? null, cifre: t.cifre!, etichette,
    titolo: /\p{L}{2}/u.test(titolo) ? titolo : '',
    /** Il titolo com'è scritto, con tutti i suoi segni: "3-400", "-Creed-", "Re_Born…". */
    scritto: (/ /.test(file) && resto === s.slice(Math.max(t.fine!, fine)) ? file.slice(Math.max(t.fine!, fine), s.length) : resto)
      .replace(/[([]\s*[)\]]/g, ' ').replace(/^[a-c](?=\s*-)/, '').replace(/^[\s._-]+/, '').replace(/\s+/g, ' ').trim(),
    intermedio: /^\.\d/.test(s.slice(t.fine)),
    fino,
    doppio: fino > t.episodio || new RegExp(`^[\\s\\])]*[-+&_e,][\\s[(]*0*${t.episodio + 1}(?!\\d)`, 'i').test(s.slice(t.fine)),
  }
}

/** `percorso` è relativo alla cartella principale. Null se non è un video. */
export function leggiPercorso(percorso: string): Letto | null {
  if (!VIDEO.test(percorso)) return null
  const pezzi = percorso.split(/[\\/]/)
  const file = pezzi.pop()!.replace(VIDEO, '').replace(/\.(avi|mp4|mkv)(-\d+)?$/i, '').replace(/_/g, ' ')
  // Le cartelle alfabetiche del NAS (A-D, E-H) non fanno parte del nome.
  if (/^[A-Z0-9]-[A-Z0-9]$/i.test(pezzi[0] ?? '')) pezzi.shift()
  const cartella = pezzi[0] ?? ''
  const sotto = pezzi.slice(1)
  const t = leggiNome(file)
  const extra = Boolean(t?.extra) || sotto.some((p) => EXTRA.test(p)) || (!t && sotto.length === 0 && EXTRA.test(file))
  if (!t) return { cartella, nome: pulisci(file), stagione: 1, extra, episodio: null, riepilogo: false, fino: null }

  let stagione = t.stagione
  for (const p of sotto) stagione ??= Number(STAGIONE.exec(p)?.[1] ?? (/^\d{1,2}$/.test(p) ? p : NaN)) || undefined
  let nome = pulisci(t.nome)
  const d = dividiTitolo(nome)
  if (stagione === undefined) {
    stagione = d.stagione
    if (d.stagione > 1) nome = d.base
  } else if (d.stagione === stagione && stagione > 1) nome = d.base
  if (!nome || /^(oav|ova|specials?|movie|extra)$/i.test(nome)) {
    nome = [cartella, ...sotto.filter((p) => !STAGIONE.test(p) && !/^\d{1,2}$/.test(p))].join(' - ')
  }
  return { cartella, nome, stagione, extra, episodio: t.episodio, fino: altriEpisodi(file, t).fino, riepilogo: /\dR$/.test(file.slice(0, t.fine)) || /^R(?![\p{L}\p{N}])/u.test(file.slice(t.fine)) }
}

/** Forma confrontabile: senza accenti, spazi e segni, con le varianti di traslitterazione unificate. */
export function canonico(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, 'and')
    .replace(/\bwo\b/g, 'o').replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/ou/g, 'o').replace(/uu/g, 'u').replace(/oo/g, 'o')
}

export type Impronta = { testo: string; coppie: Set<string> }
export function impronta(s: string): Impronta {
  const testo = canonico(s)
  const coppie = new Set<string>()
  for (let i = 0; i < testo.length - 1; i++) coppie.add(testo.slice(i, i + 2))
  return { testo, coppie }
}

/** 1 = uguali; 0,85 = uno inizia con l'altro; altrimenti quota di coppie di lettere in comune. */
export function somiglianza(a: Impronta, b: Impronta): number {
  if (!a.testo || !b.testo) return 0
  if (a.testo === b.testo) return 1
  const [corto, lungo] = a.testo.length < b.testo.length ? [a, b] : [b, a]
  if (corto.testo.length >= 6 && lungo.testo.startsWith(corto.testo)) return 0.85
  if (corto.coppie.size * 2 < lungo.coppie.size) return 0
  let comuni = 0
  for (const c of corto.coppie) if (lungo.coppie.has(c)) comuni++
  return (2 * comuni) / (a.coppie.size + b.coppie.size)
}

/** Nomi con cui cercare un gruppo: quello dei file, la cartella e le sue parti ("Inglese - Giapponese"). */
export function nomiPossibili(nome: string, cartella: string): string[] {
  const parti = [nome, cartella].flatMap((s) => [s, ...s.split(/\s+[-–]\s+|[()]/)])
  return [...new Set(parti.map((p) => p.trim()).filter((p) => canonico(p).length >= 2))]
}

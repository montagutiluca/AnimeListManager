import { canonico, VIDEO } from './nomi.ts'

/*
 * Riconoscimento dei nomi per film, telefilm e altri video che non sono anime. Funzioni pure.
 * Qui una serie sta tutta in una scheda: il nome viene dalla cartella, stagione ed episodio dal file.
 */

/** Immagini di dischi: si elencano, ma non si possono riprodurre. */
export const DISCO = /\.iso$/i

export interface Video {
  /** Uguale per tutti i file della stessa opera, in qualunque cartella stiano. */
  chiave: string
  titolo: string
  /** Altri modi in cui cercarla. */
  altri: string[]
  /** Pezzi del nome: servono per proporre qualcosa, mai per dire che la corrispondenza è esatta. */
  deboli: string[]
  anno: number | null
  serie: boolean
  stagione: number
  episodio: number | null
  fino: number | null
  /** Stagione 0, episodio 0 o "4x15 (S1)": non conta come episodio. `episodio` è quello dopo cui si guarda. */
  speciale: boolean
  /** La stagione è scritta nel nome del file, non dedotta dalla cartella. */
  certa: boolean
  genere: 'spettacolo' | 'amatoriale' | null
}

const CONTENITORE = /^([A-Z0-9]-[A-Z0-9]|[A-Z] - .*|web series|telefilm|serie tv)$/i
const SPETTACOLI = /^(comico|cabaret|teatro|opera( e musical)?|musical|concerti|spettacoli)$/i
const AMATORIALI = /^(amatorial[ei]|video personali|filmini)$/i
const QUALITA = /\b(4k|2160p|1080[pi]?|720p?|480p|full\s?hd|fhd|uhd|sd|hdtv|hd|web-?dl(?:mux)?|dl\s?mux|dvd\s?rip|bd\s?rip|br\s?rip|blu-?ray|sat\s?rip|x26[45]|h\s?26[45]|hevc|xvid|divx|ita(?=\s+eng)|conv|remux|repack|ultimate edition|extended edition|edizione estesa)\b/gi

const spazi = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s.,_–-]+|[\s,_–-]+$/g, '').trim()
/** "La.Spada.Della.Verita" -> "La Spada Della Verita"; "Dr. House" e "Titan A.E." restano. */
const senzaPunti = (s: string) => (/\s/.test(s.trim()) && !/\w\.\w{2,}\.\w/.test(s) ? s : s.replace(/\.(?=\S)/g, ' '))
const pulisciCartella = (s: string) => spazi(senzaPunti(s).replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\b(ok|gio|avi|mkv|iso)\b\s*$/i, ' ').replace(QUALITA, ' ').replace(/\b(the complete season \d+|\d+a stagione)\b/gi, ' ').replace(/\s\d-\d\s*$/, ' '))

const STAGIONE = [/\b0*(\d{1,2})\s?[aª°]\s*(?:stagione|serie)\b/i, /\b(?:stagione|serie|season|libro|book)\s*0*(\d{1,2})\b/i, /^0*(\d{1,2})(?:\s*\(.*\))?$/, /\s0*(\d{1,2})(?:\s*\(.*\)\s*(?:avi|mkv)?)?$/]
const stagioneDi = (cartelle: string[]) => {
  for (const c of [...cartelle].reverse()) for (const re of STAGIONE) {
    const m = re.exec(c)
    if (m) return Number(m[1])
  }
  return null
}

interface Numeri { prima: string; stagione: number | null; episodio: number; fino: number; /** Che cosa resta dopo i numeri. */ dopo: string }

/** Nome del file senza estensione, con gli spazi al posto dei trattini bassi. */
const nudo = (file: string) => file.replace(/\.[^.]+$/, '').replace(/\.(avi|mp4|mkv|divx)(-\d+)?$/i, '').replace(/_/g, ' ')

/** Parti del percorso dalla cartella della serie in poi. */
const daSerie = (cartella: string) => {
  const pezzi = cartella.split(/[\\/]/).slice(1)
  while (pezzi.length && CONTENITORE.test(pezzi[0])) pezzi.shift()
  return pezzi
}

/** Numero di una cartella che indica solo la stagione: "Serie 04", "Stagione 4", "04". Null per la cartella della serie e per i nomi propri. */
export function cartellaStagione(cartella: string): number | null {
  const nome = daSerie(cartella).slice(1).at(-1)?.trim() ?? ''
  const m = /^(?:stagione|serie|season)[\s.]*0*(\d{1,2})$/i.exec(nome) ?? /^0*(\d{1,2})(?:\s?[aª°]?\s*(?:stagione|serie|season))?$/i.exec(nome)
  return m ? Number(m[1]) : null
}
/** Una delle cartelle sopra i file indica già la stagione. */
export const dentroStagione = (cartella: string) => stagioneDi(daSerie(cartella).slice(1)) !== null

/** Titolo dell'episodio già scritto nel nome del file, senza qualità e lingue. Vuoto se non c'è. */
export function titoloScritto(percorso: string): string {
  const file = nudo(percorso.split(/[\\/]/).pop()!)
  let s = ((espliciti(file) ?? impliciti(file))?.dopo ?? '').replace(/\s(?:DL)?Mux by .*$/i, '')
  // "Il.pilota.1080p.WEB-DL.ITA-GRUPPO": nei nomi con i punti il titolo finisce alla prima etichetta.
  if (!/\s/.test(s) && s.includes('.')) {
    s = s.replace(/\./g, ' ')
    const fine = [s.search(QUALITA), s.search(/\b(ITA|ENG|SUBS?|MULTI)\b/), s.search(/\b(italian|pdtv|dvdmux|dlmux|ac3|aac|dts)\b/i)].filter((n) => n >= 0)
    if (fine.length) s = s.slice(0, Math.min(...fine))
  }
  s = spazi(s.replace(/[([][^)\]]*[)\]]\s*$/g, ' ').replace(QUALITA, ' ').replace(/(\s(ITA|ENG|SUB))+\s*$/, ' '))
  return /\p{L}{2}/u.test(s) ? s : ''
}

/** Stagione ed episodio scritti in modo esplicito: 1x02, S01E02, S02.E13, "02x 04", "4x. 03", AAA135s01x04. */
function espliciti(s: string): Numeri | null {
  const m = /(?<![a-z])s(\d{1,2})[\s.]*e(\d{1,3})(?!\d)/i.exec(s) ?? /(?<!\d)(\d{1,2})\s?x[\s.]*(\d{1,3})(?![\dp])/i.exec(s)
  if (!m) return null
  const stagione = Number(m[1])
  let fino = Number(m[2])
  let resto = s.slice(m.index + m[0].length)
  for (;;) {
    // "1x01-02", "1x01 e 1x02", "8x01 8x02", "S01E01E02"
    const n = /^(?:\s*(?:[-–&+,e]|ed)?\s*(?:0*(\d{1,2})x|s\d{1,2}e)|(?:[-–&+]|\s?&\s?)e?|e)0*(\d{1,3})(?![\d.])/i.exec(resto)
    if (!n || Number(n[2]) !== fino + 1 || (n[1] && Number(n[1]) !== stagione)) break
    fino++
    resto = resto.slice(n[0].length)
  }
  return { prima: s.slice(0, m.index), stagione, episodio: Number(m[2]), fino, dopo: resto }
}

/** Numeri senza stagione: valgono solo per i file che stanno in una cartella di telefilm. */
function impliciti(s: string): Numeri | null {
  const prove: [RegExp, boolean][] = [
    [/^(.*?)[\s-]+(\d)\.(\d{2})(?=\s|$)/, true],
    [/^([A-Z]{2,3})(\d{2})(\d{2})$/, true],
    [/^(.*?)[\s-]*\b(?:episodio|puntata|ep)[\s.]*(\d{1,3})\b/i, false],
    [/^(.+?)\s+-\s+(\d{1,3})(?=\s*(?:-|$))/, false],
    [/^()(\d{1,3})(?=\s*(?:[-.]|$))/, false],
    [/^(.*?)\s(\d) parte$/i, false],
  ]
  for (const [re, conStagione] of prove) {
    const m = re.exec(s)
    if (!m) continue
    const episodio = Number(m[conStagione ? 3 : 2])
    return { prima: m[1], stagione: conStagione ? Number(m[2]) : null, episodio, fino: episodio, dopo: s.slice(m[0].length) }
  }
  return null
}

/** Titolo di un film: toglie numeri d'ordine e qualità, e prepara le varianti con cui cercarlo. */
export function leggiFilm(file: string): { titolo: string; altri: string[]; deboli: string[]; anno: number | null } {
  let s = senzaPunti(file.replace(/_/g, ' ').replace(/\(\d\d\.\d\d\.\d{4}\)/, ' ')).replace(QUALITA, ' ')
  let anno: number | null = null
  s = s.replace(/[([]((?:19|20)\d\d)[)\]]/, (_, a) => { anno = Number(a); return ' ' })
  s = s.replace(/[([]\s*(?:ita(?:liano)?|fra|eng|ru|sub[\s-]?ita)?\s*[)\]]/gi, ' ').replace(/\s\.+|\.\.+\s*$/g, (x) => (x.trim().length > 1 ? '.' : ' '))
  s = spazi(s)
  const fine = /^(.{3,}?)\s((?:19|20)\d\d)$/.exec(s)
  // "Blade Runner 2049": un anno che deve ancora venire fa parte del titolo.
  const annoFinale = fine && Number(fine[2]) <= new Date().getFullYear() + 1
  if (!anno && annoFinale) { anno = Number(fine[2]); s = fine[1] }
  const titoli: string[] = []
  const deboli: string[] = []
  const metti = (...t: string[]) => { for (const x of t.map(spazi)) if (x && !titoli.includes(x)) titoli.push(x) }
  let m: RegExpExecArray | null
  if ((m = /^\d{1,2}\s*-\s*(.+)$/.exec(s))) metti(m[1])
  else if ((m = /^(.+?)[\s-]*\((\d{1,2})\)\s*(.*)$/.exec(s))) metti(`${m[1]} ${m[3]}`)
  else if ((m = /^(.+?)\s*(?:-\s*)?\b0*(\d{1,2})\s*(?:-\s*|\s(?=e\s))(.+)$/.exec(s))) { metti(`${m[1]} - ${m[3]}`, m[3], ...(Number(m[2]) > 1 ? [`${m[1]} ${Number(m[2])}`] : [])); if (Number(m[2]) < 2) deboli.push(spazi(m[1])) }
  else if ((m = /^(.+?)\s*(?:-\s*0*|\s0*)([1-9])$/.exec(s))) { metti(Number(m[2]) > 1 ? `${m[1]} ${m[2]}` : m[1]); if (Number(m[2]) > 1) deboli.push(spazi(m[1])) }
  metti(s)
  if (annoFinale) metti(fine[0])
  const [titolo] = titoli
  // "Merrie Melodies - Daffy Duck the Wizard": a volte vale solo una delle due parti.
  const parti = titolo.split(/\s+[-–]\s+/)
  if (parti.length > 1) deboli.push(...parti.filter((p) => p.length > 3))
  // "The Ark of Truth (L'arca della Verità)"
  const altro = /^(.+?)\s*\(([^)]{5,})\)$/.exec(titolo)
  if (altro) deboli.push(spazi(altro[1]), spazi(altro[2]))
  const nota = /\(live action\)/i
  if (nota.test(titolo)) deboli.push(spazi(titolo.replace(nota, ' ')))
  return { titolo, altri: titoli.slice(1), deboli: [...new Set(deboli)].filter((d) => !titoli.includes(d)), anno }
}

export interface Opzioni { /** Cartelle con video personali: mai cercati su internet. */ private?: string[] }

/** `percorso` comincia con la cartella principale, per esempio "Telefilm/A-D/Lost/Serie 01/…". Null se non è un video. */
export function leggiVideo(percorso: string, o: Opzioni = {}): Video | null {
  if (!VIDEO.test(percorso) && !DISCO.test(percorso)) return null
  const tutti = percorso.split(/[\\/]/)
  const file = nudo(tutti.pop()!)
  const dove = tutti.join('/').toLowerCase()
  const radice = tutti.shift() ?? ''
  const privata = tutti.some((p) => AMATORIALI.test(p)) || (o.private ?? []).some((p) => `${dove}/`.startsWith(`${p.toLowerCase().replace(/\/+$/, '')}/`))
  // "Comico/Jeff Dunham/Arguing with Myself": il nome di chi è in scena sta nella cartella.
  const scena = tutti.findIndex((p) => SPETTACOLI.test(p))
  const artista = scena >= 0 && tutti.length > scena + 1 ? tutti[scena + 1] : null
  const film = (titolo: string, altri: string[] = [], anno: number | null = null, deboli: string[] = []): Video => ({
    chiave: `f|${privata ? percorso.toLowerCase() : `${canonico(titolo)}|${anno ?? ''}`}`, titolo, altri: artista && !canonico(titolo).includes(canonico(artista)) ? [...altri, `${artista} - ${titolo}`] : altri, deboli, anno, serie: false, stagione: 1, episodio: null, fino: null, speciale: false, certa: false,
    genere: privata ? 'amatoriale' : scena >= 0 ? 'spettacolo' : null,
  })
  if (privata) return film(spazi(file))

  const pezzi = [...tutti]
  while (pezzi.length && CONTENITORE.test(pezzi[0])) pezzi.shift()
  const disco = DISCO.test(percorso)
  const telefilm = /telefilm|serie/i.test(radice)
  const n = espliciti(file)
  const comeFilm = () => { const f = leggiFilm(file); return film(f.titolo, f.altri, f.anno, f.deboli) }
  if (!n && !telefilm && !disco) return comeFilm()

  const cartella = pezzi[0] ?? ''
  const sotto = pezzi.slice(1)
  // "10° - I 6 della Oceanica": speciali numerati a parte.
  const fuori = n ? null : /^(\d{1,2})°/.exec(file)?.[1] ?? (/\bS\d\d[\s.]speciale\b/i.test(file) ? '99' : null)
  const num = n ?? (fuori ? { prima: '', stagione: 0, episodio: Number(fuori), fino: Number(fuori), dopo: '' } : disco || sotto.some((p) => /\bfilm\b/i.test(p)) ? null : impliciti(file))
  if (!num && !disco) return comeFilm()

  // "Star Trek/03 - Deep Space Nine/Serie 01": una cartella con più serie dentro.
  const interna = sotto.map((p) => /^\d{1,2}\s*-\s*(\D.*)$/.exec(p)?.[1]).find((p) => p && !/^(film|serie|stagione)\b/i.test(p))
  // Nei contenitori di film ("Comico/Jeff Dunham") il nome della serie è quello scritto nel file.
  const nomeFile = spazi(senzaPunti(num?.prima ?? '').replace(/^\d{1,3}(?:[.\s-]+(?=\D)|$)/, '').replace(QUALITA, ' '))
  const nomi: string[] = []
  const metti = (s: string) => { const t = pulisciCartella(s).replace(/(?<=\w{3})\.$/, ''); if (canonico(t).length > 1 && !nomi.includes(t)) nomi.push(t) }
  if (!telefilm && nomeFile) metti(nomeFile)
  else if (interna && num?.stagione !== 0) { metti(`${cartella} ${interna}`); metti(interna) }
  else metti(cartella)
  const sicuri = nomi.length
  if (nomeFile && !/^[A-Z]{2,3}\d*$/.test(nomeFile)) metti(nomeFile)
  for (const p of sotto) if (!STAGIONE.some((re) => re.test(p)) && !/^(ok|caricati|versioni.*)$/i.test(p) && !(interna && p.includes(interna))) metti(p)
  if (!sicuri && !nomi.length) nomi.push(spazi(file))
  const [titolo] = nomi
  const anno = /\(((?:19|20)\d\d)\)/.exec(cartella)?.[1]
  // "4x15 (S1) - Titolo": speciale da guardare prima del 4x15, quindi dopo il 4x14.
  const prima = n && n.episodio > 0 && /^\s*\(S\d{1,2}\)/i.test(n.dopo) ? n.episodio - 1 : null
  const stagione = num?.stagione ?? stagioneDi(sotto) ?? stagioneDi(/stagione/i.test(cartella) ? [cartella] : []) ?? (disco ? Number(/\bs0*(\d{1,2})\b/i.exec(file)?.[1] ?? 1) : 1)
  return {
    chiave: `s|${canonico(titolo)}`, titolo, altri: nomi.slice(1), deboli: [], anno: anno ? Number(anno) : null, serie: true, stagione,
    episodio: prima ?? num?.episodio ?? null, fino: prima ?? num?.fino ?? null, speciale: prima !== null || stagione === 0 || num?.episodio === 0, certa: num?.stagione != null, genere: scena >= 0 ? 'spettacolo' : null,
  }
}

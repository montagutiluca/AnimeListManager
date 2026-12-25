import type { Tracce } from '../server/video.ts'
import type { Preferenze } from '../server/preferenze.ts'
export type { Tracce, Preferenze }

/** Una scelta nel menu. `valore` è ciò che si ricorda per la serie, `no` perché non si può scegliere. */
export interface Voce { valore: string; indice: number; nome: string; no?: string }

const NOMI: Record<string, string> = { ita: 'Italiano', jpn: 'Giapponese', eng: 'Inglese', fre: 'Francese', ger: 'Tedesco', spa: 'Spagnolo', chi: 'Cinese', kor: 'Coreano', por: 'Portoghese', rus: 'Russo', ara: 'Arabo', und: 'Lingua non indicata' }
const UGUALI: Record<string, string> = { it: 'ita', ja: 'jpn', jp: 'jpn', jap: 'jpn', en: 'eng', fr: 'fre', fra: 'fre', de: 'ger', deu: 'ger', es: 'spa', zh: 'chi', zho: 'chi', ko: 'kor', pt: 'por', ru: 'rus', ar: 'ara' }

const lingua = (l: string) => {
  const c = l.toLowerCase().split('-')[0]
  return !/^[a-z]{2,3}$/.test(c) ? 'und' : UGUALI[c] ?? c
}
const nome = (l: string) => {
  if (NOMI[l]) return NOMI[l]
  try { const n = new Intl.DisplayNames('it', { type: 'language' }).of(l); return n && n !== l ? n[0].toUpperCase() + n.slice(1) : l } catch { return l }
}

export function vociAudio(t: Tracce | undefined): Voce[] {
  const voci = new Map<string, Voce>()
  let commenti = 0
  for (const a of t?.audio ?? []) {
    const l = lingua(a.lingua)
    // I commenti non si ricordano: si riaprirebbe ogni episodio con chi parla sopra.
    const chiave = a.commento ? `commento${commenti++}` : l
    if (voci.has(chiave) && (!voci.get(chiave)!.no || !a.web)) continue
    voci.set(chiave, { valore: chiave, indice: a.indice, nome: a.commento ? `${nome(l)}, commento` : nome(l), ...(!a.web && { no: 'non ascoltabile nel browser' }) })
  }
  return [...voci.values()]
}

export function vociSottotitoli(t: Tracce | undefined): Voce[] {
  const usati = new Map<string, number>()
  return (t?.sottotitoli ?? []).map((s) => {
    const l = lingua(s.lingua)
    const base = s.cartelli ? `${l}:cartelli` : l
    const n = (usati.get(base) ?? 0) + 1
    usati.set(base, n)
    return { valore: n > 1 ? `${base}:${n}` : base, indice: s.indice, nome: nome(l) + (s.cartelli ? ', solo cartelli' : s.commento ? ', commento' : '') + (n > 1 ? ` ${n}` : ''), ...(!s.testo && { no: 'sono immagini: non nel browser' }) }
  })
}

/** Che cosa si sente e si legge, dalle tracce del file e dalle scelte fatte per la serie. */
export function attuale(t: Tracce | undefined, p: Preferenze): { audio: Voce | null; sottotitoli: Voce | null } {
  const suoni = vociAudio(t).filter((v) => !v.no)
  const audio = suoni.find((v) => v.valore === p.audio) ?? suoni.sort((a, b) => a.indice - b.indice)[0] ?? null
  const testi = vociSottotitoli(t).filter((v) => !v.no)
  const scelti = p.sottotitoli?.[chiave(audio)]
  if (scelti === 'no') return { audio, sottotitoli: null }
  const cartelli = audio?.valore === 'ita' ? testi.find((v) => v.valore === 'ita:cartelli') ?? testi.find((v) => v.valore === 'und:cartelli') : undefined
  return { audio, sottotitoli: testi.find((v) => v.valore === scelti) ?? cartelli ?? null }
}
const chiave = (audio: Voce | null) => (audio && /^[a-z]+$/.test(audio.valore) ? audio.valore : 'und')

export const conAudio = (p: Preferenze, valore: string): Preferenze => ({ ...p, audio: valore })
export const conSottotitoli = (t: Tracce | undefined, p: Preferenze, valore: string): Preferenze => ({ ...p, sottotitoli: { ...p.sottotitoli, [chiave(attuale(t, p).audio)]: valore } })
/** Le scelte con il volume nuovo, null se non c'è nulla da ricordare: togliere l'audio vale solo per il momento. */
export function conVolume(p: Preferenze, volume: number, muto: boolean): Preferenze | null {
  const v = Math.round(volume * 100) / 100
  return muto || v < 0.05 || v === (p.volume ?? 1) ? null : { ...p, volume: v }
}
/** Ciò che si può ricordare: un commento vale solo per il video aperto. */
export const daRicordare = (p: Preferenze, prima: Preferenze): Preferenze => {
  const { audio, ...resto } = p
  const a = audio && !audio.startsWith('commento') ? audio : prima.audio
  return a ? { ...resto, audio: a } : resto
}

/** Quali sottotitoli accendere con un tocco solo: italiani completi, poi altri completi, poi i cartelli. */
export function accendi(t: Tracce | undefined): string | null {
  const testi = vociSottotitoli(t).filter((v) => !v.no)
  return (testi.find((v) => v.valore === 'ita') ?? testi.find((v) => !v.valore.includes('cartelli')) ?? testi[0])?.valore ?? null
}

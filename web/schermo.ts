import { createContext, useContext, useSyncExternalStore } from 'react'

export const ANDROID = /Android/i.test(navigator.userAgent)
/** Telefoni e tablet guardano sempre nell'app. */
export const TELEFONO = ANDROID || /iPhone|iPad/i.test(navigator.userAgent) || matchMedia('(hover: none) and (pointer: coarse)').matches

/*
 * Dove si aprono i video da questo computer. L'aiutante è uno solo, sul PC di casa:
 * dal portatile, fuori, il comando per VLC farebbe partire il video a casa.
 * La scelta è di questo browser, non dell'app: per questo non sta sul server.
 */
export type Schermo = 'qui' | 'vlc'
const CHIAVE = 'schermo'
const avvisa = new Set<() => void>()

export function leggiSchermo(): Schermo | null {
  if (TELEFONO) return 'qui'
  const s = localStorage.getItem(CHIAVE)
  return s === 'qui' || s === 'vlc' ? s : null
}
export function scegliSchermo(s: Schermo) {
  localStorage.setItem(CHIAVE, s)
  for (const f of avvisa) f()
}
/** Scelta fatta in una scheda: vale finché resta aperta e non cambia quella del computer. */
export const NelBrowser = createContext(false)
export function useQui() {
  const scelto = useContext(NelBrowser)
  return useSchermo() === 'qui' || scelto
}
export function useSchermo() {
  return useSyncExternalStore((f) => {
    avvisa.add(f)
    addEventListener('storage', f)
    return () => { avvisa.delete(f); removeEventListener('storage', f) }
  }, leggiSchermo)
}

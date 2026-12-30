import { useSyncExternalStore } from 'react'

export const ANDROID = /Android/i.test(navigator.userAgent)
/** Telefoni e tablet guardano sempre nell'app. */
export const TELEFONO = ANDROID || /iPhone|iPad/i.test(navigator.userAgent) || matchMedia('(hover: none) and (pointer: coarse)').matches

/*
 * I video si aprono nel browser. Qui si ricorda dove apre VLC, la riserva: l'aiutante è uno solo, sul PC di casa,
 * e dal portatile, fuori, il comando farebbe partire il video a casa. 'qui': VLC di questo dispositivo, solo file del NAS.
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
export function useSchermo() {
  return useSyncExternalStore((f) => {
    avvisa.add(f)
    addEventListener('storage', f)
    return () => { avvisa.delete(f); removeEventListener('storage', f) }
  }, leggiSchermo)
}

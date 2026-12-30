import { ANDROID } from './schermo.ts'

/** Indirizzo con cui Chrome su Android passa il video a VLC; se VLC manca, apre il Play Store. */
export function perVlc(url: string, titolo: string, secondi: number): string {
  const u = new URL(url, location.href)
  if (!ANDROID) return `vlc://${u.href}`
  const extra = [`S.title=${encodeURIComponent(titolo)}`, `B.from_start=${secondi > 0 ? 'false' : 'true'}`, ...(secondi > 0 ? [`l.position=${Math.floor(secondi * 1000)}`] : [])]
  return `intent://${u.host}${u.pathname}#Intent;scheme=${u.protocol.slice(0, -1)};action=android.intent.action.VIEW;type=video/*;package=org.videolan.vlc;${extra.join(';')};end`
}

/** Su un computer nessun indirizzo web apre VLC: si scarica una lista con dentro il video, e VLC la apre. */
export function scaricaLista(url: string, titolo: string, secondi: number) {
  const righe = ['#EXTM3U', `#EXTINF:-1,${titolo}`, ...(secondi > 0 ? [`#EXTVLCOPT:start-time=${Math.floor(secondi)}`] : []), new URL(url, location.href).href]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([righe.join('\n') + '\n'], { type: 'audio/x-mpegurl' }))
  a.download = `${titolo.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.m3u8`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

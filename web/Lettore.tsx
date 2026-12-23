import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { chiama, orologio, sigla, tratto, unico, type Visione } from './api.ts'
import { Icona } from './Icone.tsx'
import { ANDROID, TELEFONO } from './schermo.ts'

export interface Aperto { visione: number; file: number; episodio: number; fino: number; inizio: number }

/** Formati che nessun browser apre. */
const SOLO_VLC = /\.(avi|wmv|ogm|ts)$/i
const VISTO = 0.9
const OGNI = 10_000

/** Indirizzo con cui Chrome su Android passa il video a VLC; se VLC manca, apre il Play Store. */
function perVlc(url: string, titolo: string, secondi: number): string {
  const u = new URL(url, location.href)
  if (!ANDROID) return `vlc://${u.href}`
  const extra = [`S.title=${encodeURIComponent(titolo)}`, `B.from_start=${secondi > 0 ? 'false' : 'true'}`, ...(secondi > 0 ? [`l.position=${Math.floor(secondi * 1000)}`] : [])]
  return `intent://${u.host}${u.pathname}#Intent;scheme=${u.protocol.slice(0, -1)};action=android.intent.action.VIEW;type=video/*;package=org.videolan.vlc;${extra.join(';')};end`
}

/** Su un computer nessun indirizzo web apre VLC: si scarica una lista con dentro il video, e VLC la apre. */
function scaricaLista(url: string, titolo: string, secondi: number) {
  const righe = ['#EXTM3U', `#EXTINF:-1,${titolo}`, ...(secondi > 0 ? [`#EXTVLCOPT:start-time=${Math.floor(secondi)}`] : []), new URL(url, location.href).href]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([righe.join('\n') + '\n'], { type: 'audio/x-mpegurl' }))
  a.download = `${titolo.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.m3u8`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

export function Lettore({ v, aperto, chiudi, visto, passaAVlc, avanti, messaggio }: {
  v: Visione; aperto: Aperto; chiudi: () => void
  /** L'episodio è stato appena segnato visto. */
  visto: () => void
  passaAVlc: () => void
  /** Apre l'episodio dopo, se è sul NAS. */
  avanti: (() => void) | null
  messaggio: ReactNode
}) {
  const finestra = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [sorgente, setSorgente] = useState<{ nome: string; url: string } | null>(null)
  const [problema, setProblema] = useState('')
  const [impossibile, setImpossibile] = useState(false)
  const [finito, setFinito] = useState(false)
  const [punto, setPunto] = useState(aperto.inizio)
  const quale = unico(v.anime) ? '' : !v.anime.stagioni ? `${aperto.fino > aperto.episodio ? 'Episodi' : 'Episodio'} ${tratto(aperto.episodio, aperto.fino)}`
    : !Number.isInteger(aperto.episodio) ? 'Speciale' : aperto.fino > aperto.episodio ? `Episodi ${sigla(v.anime, aperto.episodio)}-${sigla(v.anime, aperto.fino)}` : `Episodio ${sigla(v.anime, aperto.episodio)}`
  const titolo = quale ? `${v.anime.titolo}, ${quale.toLowerCase()}` : v.anime.titolo
  // Si aggiornano a ogni istante: non servono al disegno.
  const s = useRef({ mandato: 0, secondi: -1, segnato: false, conta: false, prima: 0, guardati: 0, riaperto: false })

  const collega = () => chiama<{ nome: string; url: string }>('POST', `/file/${aperto.file}/collegamento`)
  useEffect(() => { finestra.current?.showModal() }, [])
  useEffect(() => {
    // Conta solo il prossimo episodio: riguardarne uno vecchio non cambia l'avanzamento.
    s.current = { mandato: 0, secondi: -1, segnato: false, conta: aperto.episodio === v.episodio + 1 && v.stato !== 'completato', prima: aperto.inizio, guardati: 0, riaperto: false }
    let vale = true
    setSorgente(null); setProblema(''); setImpossibile(false); setFinito(false); setPunto(aperto.inizio)
    collega().then((d) => { if (vale) { setSorgente(d); setImpossibile(SOLO_VLC.test(d.nome)) } }, (e) => { if (vale) setProblema((e as Error).message) })
    return () => { vale = false }
  }, [aperto.file, aperto.episodio])

  const manda = (esce = false) => {
    const e = video.current, x = s.current
    if (!e || !x.conta || x.segnato || !(e.duration > 0) || !Number.isFinite(e.duration) || Math.floor(e.currentTime) === x.secondi) return
    const oltre = e.currentTime / e.duration >= VISTO
    // Un salto involontario verso la fine non vale come visto: servono alcuni secondi guardati davvero.
    if (oltre && x.guardati < 8) return
    x.mandato = Date.now()
    x.secondi = Math.floor(e.currentTime)
    if (oltre) x.segnato = true
    const corpo = { episodio: aperto.episodio, secondi: Math.min(e.currentTime, e.duration), durata: e.duration }
    if (esce) {
      // La pagina può sparire subito: keepalive fa arrivare comunque l'ultima posizione.
      void fetch(`/api/visioni/${v.id}/video`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(visto, () => {})
      return
    }
    chiama<{ visto: boolean }>('POST', `/visioni/${v.id}/video`, corpo).then((r) => { if (r.visto) visto() }, () => { x.secondi = -1; if (oltre) x.segnato = false })
  }
  const ultimo = useRef(manda)
  ultimo.current = manda
  // Con Indietro la finestra sparisce senza chiudersi: qui il video c'è ancora e la posizione si salva.
  useLayoutEffect(() => () => ultimo.current(true), [])
  useEffect(() => {
    const esce = () => { if (document.hidden) ultimo.current(true) }
    const via = () => ultimo.current(true)
    document.addEventListener('visibilitychange', esce)
    addEventListener('pagehide', via)
    return () => { document.removeEventListener('visibilitychange', esce); removeEventListener('pagehide', via) }
  }, [])

  const scorre = () => {
    const e = video.current!, x = s.current
    const passo = e.currentTime - x.prima
    x.prima = e.currentTime
    x.guardati = passo >= 0 && passo < 3 ? x.guardati + passo : 0
    setPunto(Math.floor(e.currentTime))
    if (Date.now() - x.mandato >= OGNI) manda()
    if (x.guardati > 4 && !problema) {
      // Chrome non segnala un audio che non sa leggere: il video va avanti muto.
      const c = e as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
      if (c.webkitAudioDecodedByteCount === 0) setProblema('Questo video è senza audio, oppure il browser non sa leggerlo. In quel caso aprilo in VLC.')
      else if (!e.videoWidth) setProblema('Il browser legge l\'audio ma non le immagini di questo video. Aprilo in VLC.')
    }
  }
  const guasto = async () => {
    const e = video.current
    const codice = e?.error?.code
    // Il collegamento dura alcune ore e un riavvio del NAS lo annulla: prima di arrendersi se ne chiede uno nuovo.
    if (!s.current.riaperto) {
      s.current.riaperto = true
      const da = e?.currentTime || punto
      return void collega().then((d) => { setPunto(da); s.current.prima = da; setSorgente(d) }, (x) => setProblema((x as Error).message))
    }
    // Il browser dà lo stesso errore se il file non arriva o se non lo sa leggere: lo si chiede al server.
    const r = sorgente && await fetch(sorgente.url, { headers: { Range: 'bytes=0-0' } }).catch(() => null)
    if (!r?.ok) {
      const { errore } = r ? await r.json().catch(() => ({})) as { errore?: string } : {}
      return setProblema(errore ?? (r ? `Il NAS non ha inviato il video (errore ${r.status}).` : 'Il NAS non risponde: controlla la connessione e riprova.'))
    }
    // 2 = connessione caduta a metà: il formato va bene.
    if (codice === 2) return setProblema('La connessione si è interrotta. Chiudi e riapri: si riparte da qui.')
    setImpossibile(true)
  }
  const pronto = () => {
    const e = video.current!
    if (punto > 0 && punto < e.duration - 5) { e.currentTime = punto; s.current.prima = punto }
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: quale || v.anime.titolo, artist: v.anime.titolo, artwork: v.anime.copertina ? [{ src: v.anime.copertina }] : [] })
    e.focus()
    void e.play().catch(() => {})
  }
  const tasti = (t: KeyboardEvent) => {
    const e = video.current
    if (!e || t.ctrlKey || t.altKey || t.metaKey) return
    // Sui pulsanti e sul video lo spazio ha già il suo comando nel browser: ripeterlo lo annullerebbe.
    const suo = (t.target as HTMLElement).closest('button, a, video')
    if (t.key === 'ArrowLeft' || t.key === 'ArrowRight') e.currentTime = Math.max(0, Math.min(e.duration || 0, e.currentTime + (t.key === 'ArrowLeft' ? -10 : 10)))
    else if (t.key === ' ' && !suo) e.paused ? void e.play().catch(() => {}) : e.pause()
    else if (t.key.toLowerCase() === 'f') void (document.fullscreenElement ? document.exitFullscreen() : e.requestFullscreen()).catch(() => {})
    else return
    t.preventDefault()
  }
  const tastiera = useRef(tasti)
  tastiera.current = tasti
  // Sulla pagina intera: dopo un clic a vuoto il fuoco non è più nella finestra.
  useEffect(() => {
    const f = (t: KeyboardEvent) => tastiera.current(t)
    document.addEventListener('keydown', f)
    return () => document.removeEventListener('keydown', f)
  }, [])
  const inVlc = sorgente && (!TELEFONO
    ? <button className={impossibile ? 'primario' : ''} onClick={() => { video.current?.pause(); scaricaLista(sorgente.url, titolo, punto); passaAVlc() }}><Icona nome="play" />Scarica per VLC</button>
    : <a className={`pulsante ${impossibile ? 'primario' : ''}`} href={perVlc(sorgente.url, titolo, punto)} onClick={() => { video.current?.pause(); passaAVlc() }}><Icona nome="play" />Apri in VLC</a>
  )

  return (
    <dialog ref={finestra} className="lettore" aria-label={titolo} onClose={chiudi}>
      <div className="testata">
        <h2>{v.anime.titolo}{quale && <small>{quale}{v.anime.episodi && !v.anime.stagioni ? ` di ${v.anime.episodi}` : ''}</small>}</h2>
        <button onClick={() => finestra.current?.close()}><Icona nome="chiudi" />Chiudi</button>
      </div>
      {!sorgente && !problema && <p role="status">Preparo il video…</p>}
      {sorgente && !impossibile && (
        <video ref={video} key={sorgente.url} src={sorgente.url} controls playsInline preload="metadata" onLoadedMetadata={pronto} onTimeUpdate={scorre} onError={guasto}
          onPause={() => manda()} onPlay={() => setFinito(false)} onEnded={() => { manda(); setFinito(true) }} />
      )}
      {impossibile && (
        <p role="status">Il browser non può aprire questo formato. In VLC si vede{punto > 0 ? ` e riparte da ${orologio(punto)}` : ''}{!TELEFONO && ': apri il file che si scarica'}. Quando torni qui ti chiedo se lo hai visto.</p>
      )}
      {problema && <p role="alert" className="errore">{problema}</p>}
      <div className="azioni">
        {avanti && (finito || s.current.segnato) && <button className="primario" onClick={avanti}><Icona nome="play" piena />Episodio {sigla(v.anime, aperto.fino + 1)}</button>}
        {inVlc}
      </div>
      {!impossibile && sorgente && <p className="tenue">{!TELEFONO && 'Tasti: spazio per la pausa, frecce per andare avanti o indietro di 10 secondi, F per lo schermo intero. '}VLC serve per scegliere altre tracce audio o i sottotitoli dentro il file{!TELEFONO && ': apri il file che si scarica, su un computer con VLC installato'}.</p>}
      {messaggio}
    </dialog>
  )
}

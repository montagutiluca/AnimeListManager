import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { chiama, orologio, sigla, tratto, unico, type Dati } from './api.ts'
import type { Perche } from './dopo.ts'
import { Comandi, MISURE, Sottotitoli, type Misura, type Scelte } from './Comandi.tsx'
import { Icona } from './Icone.tsx'
import { leggeHevc, senzaImmagini } from './aiutoVideo.ts'
import { SOLO_VLC } from './guarda.ts'
import { perVlc, scaricaLista } from './vlc.ts'
import { TELEFONO } from './schermo.ts'
import { accendi, attuale, conAudio, conSottotitoli, conVolume, daRicordare, vociAudio, vociSottotitoli, type Preferenze, type Tracce } from './tracce.ts'

export interface Aperto { visione: number; file: number; episodio: number; fino: number; inizio: number; speciale?: { id: number; nome: string } }
/** `inizio` e `conta`: li dice il server a chi non li sa prima di aprire. */
export interface Collegamento { url: string; nome?: string; inizio?: number; conta?: boolean; impossibile?: boolean; tracce?: Tracce; preferenze?: Preferenze }

const VISTO = 0.9
const OGNI = 10_000
/** Con la partenza automatica, secondi per ripensarci. */
const CONTO = 8
const CONTINUA = 'lettore-continua'
/** Senza movimento i comandi spariscono. */
const SPARISCONO = 3000

export interface Avanti {
  episodio: number
  /** Viene uno speciale: il suo nome. */
  speciale?: string
  /** Perché non si può aprire; null se si può. */
  perche: Perche | null
  /** Quando esce, se si sa. */
  quando?: string
  apri: () => void
}
/** "Episodio 2x05", oppure "Speciale: Il ponte". */
const nomeDopo = (anime: Dati, a: Avanti) => (a.speciale ? `Speciale: ${a.speciale}` : `Episodio ${sigla(anime, a.episodio)}`)
/** Perché l'episodio dopo non si può aprire. */
function motivo(anime: Dati, a: Avanti): string {
  const lui = `L'episodio ${sigla(anime, a.episodio)}`
  switch (a.perche) {
    case 'cerco': return 'Cerco l\'episodio successivo…'
    case 'ignoto': return 'Non riesco a sapere se c\'è un altro episodio: controlla la connessione.'
    case 'ultimo': return Number.isInteger(a.episodio) ? 'Questo è l\'ultimo episodio.' : 'Questo è l\'ultimo speciale.'
    case 'non_uscito': return `${lui} non è ancora uscito${a.quando ? `: esce ${a.quando}` : ''}.`
    case 'pc': return `${lui} è solo sul PC di casa: per vederlo qui va spostato sul NAS.`
    case 'formato': return `${lui} è in un formato che il browser non apre.`
    default: return `${lui} non è ancora sul NAS.`
  }
}

export function Lettore({ anime, aperto, collega, salvataggio, preferenze, conta, chiudi, chiuso, visto, passaAVlc, avanti, nota, messaggio }: {
  anime: Dati; aperto: Omit<Aperto, 'visione'>; chiudi: () => void
  /** Chiede l'indirizzo del video. */
  collega: () => Promise<Collegamento>
  /** Dove si manda la posizione. */
  salvataggio: string
  /** Dove si ricordano audio, sottotitoli e velocità della serie. */
  preferenze: string
  /** È il prossimo episodio: solo quello cambia l'avanzamento. */
  conta: boolean
  /** Il video non serve più. */
  chiuso?: (url: string) => void
  /** Posizione salvata; `segnato` se l'episodio risulta visto. */
  visto: (segnato: boolean) => void | Promise<void>
  /** null: si guarda solo nel browser. */
  passaAVlc: (() => void) | null
  /** L'episodio dopo. null: è un video unico. */
  avanti: Avanti | null
  nota?: string
  messaggio: ReactNode
}) {
  const finestra = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [sorgente, setSorgente] = useState<Collegamento | null>(null)
  const [problema, setProblema] = useState('')
  const [impossibile, setImpossibile] = useState(false)
  const [finito, setFinito] = useState(false)
  // Passaggio all'episodio dopo: prima si salva, poi si apre con la lista già aggiornata.
  const [passando, setPassando] = useState(false)
  const [passa, setPassa] = useState(false)
  const [detto, setDetto] = useState<{ testo: string } | null>(null)
  const [continua, setContinua] = useState(() => localStorage.getItem(CONTINUA) === 'si')
  const [conto, setConto] = useState<number | null>(null)
  const [punto, setPunto] = useState(aperto.inizio)
  const schermo = useRef<HTMLDivElement>(null)
  const [scelte, setScelte] = useState<Preferenze>({})
  // Le scelte più recenti e quelle già ricordate sul server, anche per chi le legge fuori dal disegno.
  const ultime = useRef<Preferenze>({}), ricordate = useRef<Preferenze>({})
  const [misura, setMisura] = useState<Misura>(() => MISURE.find((m) => m === localStorage.getItem('sottotitoli')) ?? 'medi')
  const [menu, setMenu] = useState(false)
  const [vivo, setVivo] = useState(true)
  const [fermo, setFermo] = useState(true)
  const [attesa, setAttesa] = useState(false)
  // Dove lo schermo intero vero non c'è (iPhone) il video riempie comunque la finestra.
  const [intero, setIntero] = useState(false)
  const quale = aperto.speciale ? `Speciale: ${aperto.speciale.nome}` : unico(anime) ? '' : !anime.stagioni ? `${aperto.fino > aperto.episodio ? 'Episodi' : 'Episodio'} ${tratto(aperto.episodio, aperto.fino)}`
    : !Number.isInteger(aperto.episodio) ? 'Speciale' : aperto.fino > aperto.episodio ? `Episodi ${sigla(anime, aperto.episodio)}-${sigla(anime, aperto.fino)}` : `Episodio ${sigla(anime, aperto.episodio)}`
  const titolo = quale ? `${anime.titolo}, ${aperto.speciale ? `speciale ${aperto.speciale.nome}` : quale.toLowerCase()}` : anime.titolo
  const unEpisodio = aperto.speciale ? 'lo speciale' : aperto.fino > aperto.episodio ? 'il file di questi episodi' : `l'episodio ${sigla(anime, aperto.episodio)}`
  // Si aggiornano a ogni istante: non servono al disegno.
  const s = useRef({ mandato: 0, secondi: -1, segnato: false, invio: Promise.resolve(false) as Promise<boolean>, insiste: false, conta: false, prima: 0, guardati: 0, riaperto: false, da: aperto.inizio, fermo: false, volume: 1, muto: false })

  useEffect(() => { finestra.current?.showModal() }, [])
  useEffect(() => {
    s.current = { mandato: 0, secondi: -1, segnato: false, invio: Promise.resolve(false), insiste: false, conta, prima: aperto.inizio, guardati: 0, riaperto: false, da: aperto.inizio, fermo: false, volume: s.current.volume, muto: s.current.muto }
    let vale = true
    setSorgente(null); setProblema(''); setImpossibile(false); setFinito(false); setPunto(aperto.inizio); setMenu(false); setAttesa(false); setPassando(false); setConto(null)
    collega().then((d) => {
      if (!vale) return chiuso?.(d.url)
      if (d.inizio !== undefined) { setPunto(d.inizio); s.current.prima = s.current.da = d.inizio }
      if (d.conta !== undefined) s.current.conta = d.conta
      // Passando all'episodio dopo vale il volume di adesso: quello appena cambiato può non essere ancora arrivato al server.
      const volume = ultime.current.volume ?? d.preferenze?.volume
      const p = { ...d.preferenze, ...(volume !== undefined && { volume }) }
      ricordate.current = ultime.current = p
      setScelte(p)
      // Il telefono ha i suoi tasti e qui non mostra il volume: abbassato dal PC non si potrebbe rialzare.
      if (volume !== undefined && !TELEFONO) s.current.volume = volume
      setSorgente(d); setImpossibile(d.impossibile || SOLO_VLC.test(d.nome ?? ''))
    }, (e) => { if (vale) setProblema((e as Error).message) })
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
    const corpo = { ...(aperto.speciale ? { speciale: aperto.speciale.id } : { episodio: aperto.episodio }), secondi: Math.min(e.currentTime, e.duration), durata: e.duration }
    if (esce) {
      // La pagina può sparire subito: keepalive fa arrivare comunque l'ultima posizione.
      void fetch(`/api${salvataggio}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(async (r) => visto(r.ok && (await r.json() as { visto: boolean }).visto)).catch(() => {})
      return
    }
    x.invio = chiama<{ visto: boolean }>('POST', salvataggio, corpo).then(async (r) => { if (r.visto) await visto(true); return r.visto }, () => { x.secondi = -1; if (oltre) x.segnato = false; return false })
  }

  // ---------- Episodio successivo ----------
  const dico = (testo: string) => { setDetto({ testo }); muovi() }
  useEffect(() => {
    if (!detto) return
    const t = setTimeout(() => setDetto(null), 7000)
    return () => clearTimeout(t)
  }, [detto])
  const vaiAvanti = async () => {
    if (!avanti || passando) return
    // A fine episodio il motivo è già scritto in mezzo al video.
    if (avanti.perche) return finito ? muovi() : dico(motivo(anime, avanti))
    const x = s.current
    setConto(null)
    setDetto(null)
    setPassando(true)
    if (x.conta) {
      manda()
      const vicino = x.segnato
      const segnato = vicino && await x.invio
      // Il video può essere cambiato, o la finestra chiusa, mentre il NAS rispondeva.
      if (s.current !== x) return
      if (vicino && !segnato && !x.insiste) {
        x.insiste = true
        setPassando(false)
        return dico(`Il NAS non risponde: ${unEpisodio} non è segnato visto. Ripremi per passare.`)
      }
      if (!segnato) dico(`${unEpisodio[0].toUpperCase()}${unEpisodio.slice(1)} non è segnato come visto${vicino ? '' : ': non hai guardato la parte finale'}.`)
    }
    setPassa(true)
  }
  // In un effetto: così `avanti` è già quello calcolato sulla lista riletta.
  useEffect(() => {
    if (!passa) return
    setPassa(false)
    if (avanti && !avanti.perche) avanti.apri()
    else setPassando(false)
  }, [passa])
  const successivo = useRef(vaiAvanti)
  successivo.current = vaiAvanti
  const pronta = avanti !== null && !avanti.perche
  useEffect(() => { setConto(finito && continua && pronta ? CONTO : null) }, [finito, continua, pronta])
  useEffect(() => {
    if (conto === null) return
    const t = setTimeout(() => { if (conto > 1) setConto(conto - 1); else void successivo.current() }, 1000)
    return () => clearTimeout(t)
  }, [conto])
  const ultimo = useRef(manda)
  ultimo.current = manda
  // Con Indietro la finestra sparisce senza chiudersi: qui il video c'è ancora e la posizione si salva.
  const url = useRef('')
  url.current = sorgente?.url ?? ''
  useLayoutEffect(() => () => { ultimo.current(true); if (url.current) chiuso?.(url.current) }, [])
  useEffect(() => {
    const esce = () => { if (document.hidden) ultimo.current(true) }
    const via = () => ultimo.current(true)
    document.addEventListener('visibilitychange', esce)
    addEventListener('pagehide', via)
    return () => { document.removeEventListener('visibilitychange', esce); removeEventListener('pagehide', via) }
  }, [])

  const { audio, sottotitoli } = attuale(sorgente?.tracce, scelte)
  const velocita = scelte.velocita ?? 1
  // La prima traccia è quella che il browser suona da sé; per le altre il server gliene lascia vedere una sola.
  const indirizzo = sorgente && sorgente.url + (audio && audio.indice > 0 ? `?audio=${audio.indice}` : '')
  const ricorda = (p: Preferenze) => {
    const e = video.current
    // Cambiare audio ricarica il video: si riparte dallo stesso punto, in pausa se lo era.
    if (e && e.readyState > 0 && attuale(sorgente?.tracce, p).audio?.indice !== audio?.indice) { s.current.da = e.currentTime; s.current.fermo = e.paused; ultimo.current() }
    ultime.current = p
    setScelte(p)
    invia()
  }
  const invia = () => {
    clearTimeout(attesaVolume.current)
    ricordate.current = daRicordare(ultime.current, ricordate.current)
    void chiama('PUT', preferenze, ricordate.current).catch(() => {})
  }
  const attesaVolume = useRef(0)
  const volumeCambiato = () => {
    const e = video.current
    if (!e) return
    s.current.volume = e.volume
    s.current.muto = e.muted
    const p = TELEFONO ? null : conVolume(ultime.current, e.volume, e.muted)
    if (!p) return
    ultime.current = p
    setScelte(p)
    // Trascinando il cursore arrivano decine di valori: si manda l'ultimo.
    clearTimeout(attesaVolume.current)
    attesaVolume.current = window.setTimeout(invia, 400)
  }
  const testi = vociSottotitoli(sorgente?.tracce)
  const daAccendere = accendi(sorgente?.tracce)
  const spenti = useRef<string | null>(null)
  const comandi: Scelte = {
    audio: vociAudio(sorgente?.tracce), audioOra: audio, sottotitoli: testi, sottotitoliOra: sottotitoli, velocita, misura,
    scegliAudio: (v) => ricorda(conAudio(scelte, v)),
    scegliSottotitoli: (v) => ricorda(conSottotitoli(sorgente?.tracce, scelte, v)),
    scegliVelocita: (v) => ricorda({ ...scelte, velocita: v }),
    scegliMisura: (m) => { setMisura(m); localStorage.setItem('sottotitoli', m) },
    continua: avanti && { acceso: continua, cambia: (si) => { setContinua(si); localStorage.setItem(CONTINUA, si ? 'si' : 'no') } },
    alterna: daAccendere === null ? null : () => {
      if (sottotitoli) spenti.current = sottotitoli.valore
      comandi.scegliSottotitoli(sottotitoli ? 'no' : testi.find((v) => v.valore === spenti.current && !v.no)?.valore ?? daAccendere)
    },
  }
  // `load` riporta la velocità a quella predefinita: vanno impostate tutte e due.
  useEffect(() => { const e = video.current; if (e) e.playbackRate = e.defaultPlaybackRate = velocita }, [velocita, indirizzo, impossibile])

  // ---------- Schermo ----------
  const sveglia = useRef(0)
  const muovi = () => {
    setVivo(true)
    clearTimeout(sveglia.current)
    sveglia.current = window.setTimeout(() => {
      // Con la tastiera su un comando non glielo si toglie da sotto.
      if (!schermo.current?.querySelector('.comandi :focus-visible')) setVivo(false)
    }, SPARISCONO)
  }
  useEffect(() => { muovi(); return () => clearTimeout(sveglia.current) }, [fermo, menu, sorgente])
  const schermoIntero = () => {
    const e = schermo.current
    if (!e) return
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {})
    if (!e.requestFullscreen) return setIntero((x) => !x)
    void e.requestFullscreen().then(() => {
      // Sul telefono si gira da solo in orizzontale; dove non si può resta com'è.
      const o = screen.orientation as ScreenOrientation & { lock?: (x: string) => Promise<void> }
      if (TELEFONO) void o?.lock?.('landscape').catch(() => {})
    }).catch(() => {})
  }
  useEffect(() => {
    const f = () => setIntero(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])
  // I messaggi stanno fuori dal video: a schermo intero non si vedrebbero.
  useEffect(() => { if (problema || impossibile) { setIntero(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) } }, [problema, impossibile])
  const salta = (secondi: number) => { const e = video.current; if (e) e.currentTime = Math.max(0, Math.min(e.duration || 0, e.currentTime + secondi)); muovi() }
  const pausa = () => { const e = video.current; if (e) e.paused ? void e.play().catch(() => {}) : e.pause() }
  const tocco = (t: MouseEvent) => {
    if (menu) return setMenu(false)
    // Con il dito il primo tocco mostra i comandi, senza fermare il video.
    const tipo = (t.nativeEvent as PointerEvent).pointerType
    if (tipo ? tipo === 'touch' : TELEFONO) return vivo && !fermo ? setVivo(false) : muovi()
    pausa()
  }

  const scorre = () => {
    const e = video.current!, x = s.current
    // Mentre si ricarica per cambiare audio il tempo torna per un attimo a zero.
    if (e.readyState === 0) return
    const passo = e.currentTime - x.prima
    x.prima = e.currentTime
    x.guardati = passo >= 0 && passo < 3 ? x.guardati + passo : 0
    setPunto(Math.floor(e.currentTime))
    if (Date.now() - x.mandato >= OGNI) manda()
    if (x.guardati > 4 && !problema) {
      // Chrome non segnala un audio che non sa leggere: il video va avanti muto.
      const c = e as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
      if (c.webkitAudioDecodedByteCount === 0) setProblema(`Questo video è senza audio, oppure il browser non sa leggerlo.${passaAVlc ? ' In quel caso aprilo in VLC.' : ' Prova con Chrome o Edge.'}`)
      else if (!e.videoWidth) setProblema(senzaImmagini({ hevc: leggeHevc(), telefono: TELEFONO, vlc: Boolean(passaAVlc) }))
    }
  }
  const guasto = async () => {
    const e = video.current
    const codice = e?.error?.code
    // Il browser dà lo stesso errore se il file non arriva o se non lo sa leggere: lo si chiede al server.
    const r = sorgente && await fetch(sorgente.url, { headers: { Range: 'bytes=0-0' } }).catch(() => null)
    const { errore } = r && !r.ok ? await r.json().catch(() => ({})) as { errore?: string } : {}
    // 409: aperto da un'altra parte, o troppi video insieme. Richiederlo lo toglierebbe all'altro dispositivo.
    if (r?.status === 409) return setProblema(errore ?? 'Il video è aperto da un\'altra parte.')
    // Il collegamento dura alcune ore e un riavvio del NAS lo annulla: prima di arrendersi se ne chiede uno nuovo.
    if (!s.current.riaperto) {
      s.current.riaperto = true
      const da = e?.currentTime || punto
      return void collega().then((d) => { setPunto(da); s.current.prima = s.current.da = da; setSorgente(d) }, (x) => setProblema((x as Error).message))
    }
    if (!r?.ok) return setProblema(errore ?? (r ? `Il NAS non ha inviato il video (errore ${r.status}).` : 'Il NAS non risponde: controlla la connessione e riprova.'))
    // 2 = connessione caduta a metà: il formato va bene.
    if (codice === 2) return setProblema('La connessione si è interrotta. Chiudi e riapri: si riparte da qui.')
    setImpossibile(true)
  }
  const pronto = () => {
    const e = video.current!
    const { da, fermo, volume, muto } = s.current
    if (da > 0 && da < e.duration - 5) { e.currentTime = da; s.current.prima = da }
    e.volume = volume
    e.muted = muto
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: quale || anime.titolo, artist: anime.titolo, artwork: anime.copertina ? [{ src: anime.copertina }] : [] })
    if (!schermo.current?.contains(document.activeElement)) schermo.current?.focus({ preventScroll: true })
    if (!fermo) void e.play().catch(() => {})
  }
  const tasti = (t: KeyboardEvent) => {
    const e = video.current
    if (!e || t.ctrlKey || t.altKey || t.metaKey) return
    const chi = t.target as HTMLElement
    muovi()
    // Nel menu e sul volume le frecce hanno già il loro compito, sui pulsanti lo ha lo spazio.
    if ((t.key === 'ArrowLeft' || t.key === 'ArrowRight') && !chi.closest('.menu-video, .volume')) salta(t.key === 'ArrowLeft' ? -10 : 10)
    else if (t.key === ' ' && !chi.closest('button, a, .menu-video')) pausa()
    else if (t.key.toLowerCase() === 'f') schermoIntero()
    else if (t.key.toLowerCase() === 'm') e.muted = !e.muted
    else if (t.key.toLowerCase() === 'c' && comandi.alterna) comandi.alterna()
    else if (t.key.toLowerCase() === 'n' && avanti && !t.repeat) void vaiAvanti()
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
  const invito = finito && avanti !== null && !menu
  const dice = detto?.testo ?? (passando ? 'Salvo e passo al successivo…' : '')
  const inVlc = sorgente && passaAVlc && (!TELEFONO
    ? <button className={impossibile ? 'primario' : ''} onClick={() => { video.current?.pause(); scaricaLista(sorgente.url, titolo, punto); passaAVlc() }}><Icona nome="play" />Scarica per VLC</button>
    : <a className={`pulsante ${impossibile ? 'primario' : ''}`} href={perVlc(sorgente.url, titolo, punto)} onClick={() => { video.current?.pause(); passaAVlc() }}><Icona nome="play" />Apri in VLC</a>
  )

  return (
    <dialog ref={finestra} className="lettore" aria-label={titolo} onClose={chiudi} onCancel={(e) => { if (menu) { e.preventDefault(); setMenu(false); schermo.current?.focus() } }}>
      <div className="testata">
        <h2>{anime.titolo}{quale && <small>{quale}{anime.episodi && !anime.stagioni ? ` di ${anime.episodi}` : ''}</small>}</h2>
        <button onClick={() => finestra.current?.close()}><Icona nome="chiudi" />Chiudi</button>
      </div>
      {!impossibile && (sorgente || !problema) && (
        // Resta lo stesso da un episodio all'altro: così lo schermo intero non si chiude.
        <div ref={schermo} tabIndex={-1} className={`schermo${intero ? ' intero' : ''}${vivo || fermo || menu ? '' : ' nascosti'}`} onPointerMove={(e) => { if (e.pointerType !== 'touch') muovi() }}
          onClick={(e) => { if (e.detail > 0 && !(e.target as HTMLElement).closest('.menu-video, input')) schermo.current?.focus({ preventScroll: true }) }}>
          {/* Chiavi diverse per video e comandi: se coincidono, cambiando episodio il video finito resta nella pagina. */}
          {sorgente && <video ref={video} key={`video ${sorgente.url}`} src={indirizzo!} playsInline preload="metadata" onLoadedMetadata={pronto} onTimeUpdate={scorre} onError={guasto} onClick={tocco} onDoubleClick={() => { if (!TELEFONO) schermoIntero() }}
            onPause={() => { setFermo(true); manda() }} onPlay={() => { setFermo(false); setFinito(false) }} onEnded={() => { manda(); setFinito(true) }}
            onWaiting={() => setAttesa(true)} onPlaying={() => setAttesa(false)} onCanPlay={() => setAttesa(false)} onVolumeChange={volumeCambiato} />}
          {(!sorgente || attesa) && <p className="carico" role="status">{sorgente ? 'Carico…' : 'Preparo il video…'}</p>}
          {sorgente && sottotitoli && <Sottotitoli video={video} url={sorgente.url} indice={sottotitoli.indice} misura={misura} />}
          {intero && TELEFONO && <p className="quale comandi">{titolo}</p>}
          {sorgente && <Comandi key={`comandi ${sorgente.url}`} video={video} scelte={comandi} menu={menu} setMenu={setMenu} intero={intero} schermoIntero={schermoIntero} salta={salta} titolo={intero && !TELEFONO ? titolo : ''} dico={dico} finale={finito && avanti !== null}
            avanti={avanti && { nome: avanti.perche ? `Episodio successivo. ${motivo(anime, avanti)}` : `Episodio successivo: ${avanti.speciale ? `speciale ${avanti.speciale}` : sigla(anime, avanti.episodio)}`, spento: avanti.perche !== null || passando, vai: () => void vaiAvanti() }} />}
          {invito && avanti && (
            <div className="finale">
              {avanti.perche ? <p aria-hidden="true">{motivo(anime, avanti)}</p> : <>
                {dice && <p aria-hidden="true">{dice}</p>}
                {conto !== null && <p aria-hidden="true">Parte tra {conto} second{conto === 1 ? 'o' : 'i'}</p>}
                <button className="primario" disabled={passando} onClick={() => void vaiAvanti()}><Icona nome="successivo" piena />{nomeDopo(anime, avanti)}</button>
              </>}
              {conto !== null ? <button onClick={() => setConto(null)}>Resta qui</button> : TELEFONO && <button onClick={pausa}><Icona nome="ripeti" />Rivedi</button>}
            </div>
          )}
          {/* A fine episodio si legge nell'invito, che altrimenti resterebbe coperto: qui resta per chi ascolta. */}
          <p className={invito ? 'nascosto' : 'detto'} role="status">{dice || (invito && avanti?.perche ? motivo(anime, avanti) : '')}</p>
        </div>
      )}
      {impossibile && (
        <p role="status">Il browser non può aprire questo formato. {passaAVlc ? <>In VLC si vede{punto > 0 ? ` e riparte da ${orologio(punto)}` : ''}{!TELEFONO && ': apri il file che si scarica'}. Quando torni qui ti chiedo se lo hai visto.</> : leggeHevc() ? 'Prova da un altro dispositivo.' : senzaImmagini({ hevc: false, telefono: TELEFONO, vlc: false })}</p>
      )}
      {problema && <p role="alert" className="errore">{problema}</p>}
      <div className="azioni">
        {/* Senza video non c'è nemmeno la barra. */}
        {impossibile && pronta && <button onClick={() => void vaiAvanti()}><Icona nome="successivo" piena />{nomeDopo(anime, avanti!)}</button>}
        {inVlc}
      </div>
      {!impossibile && sorgente && <p className="tenue">{!TELEFONO && 'Tasti: spazio per la pausa, frecce per andare avanti o indietro di 10 secondi, F per lo schermo intero, C per i sottotitoli, M per l\'audio'}{!TELEFONO && (avanti ? ', N per l\'episodio successivo. ' : '. ')}{passaAVlc && <>VLC serve solo per le lingue che il browser non sa leggere e per i sottotitoli fatti di immagini{!TELEFONO && ': apri il file che si scarica, su un computer con VLC installato'}.</>}</p>}
      {nota && <p className="tenue">{nota}</p>}
      {messaggio}
    </dialog>
  )
}

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { orologio } from './api.ts'
import { Icona } from './Icone.tsx'
import { TELEFONO } from './schermo.ts'
import type { Voce } from './tracce.ts'

/** I nostri comandi al posto di quelli del browser: sopra il video, gli stessi per tutti, anche a schermo intero. */
export const VELOCITA = [1, 1.25, 1.5, 2]
export const MISURE = ['piccoli', 'medi', 'grandi'] as const
export type Misura = (typeof MISURE)[number]
type Battuta = [da: number, a: number, testo: string, alto: 0 | 1]

export interface Scelte {
  audio: Voce[]; audioOra: Voce | null
  sottotitoli: Voce[]; sottotitoliOra: Voce | null
  velocita: number; misura: Misura
  scegliAudio: (valore: string) => void
  /** "no": spenti. */
  scegliSottotitoli: (valore: string) => void
  scegliVelocita: (v: number) => void
  scegliMisura: (m: Misura) => void
  /** null: non ci sono sottotitoli da mostrare. */
  alterna: (() => void) | null
  /** Partenza automatica dell'episodio dopo. null: è un video unico. */
  continua: { acceso: boolean; cambia: (si: boolean) => void } | null
}

// ---------- Sottotitoli ----------
/** Corsivo sì, ogni altro codice no: il testo viene dal file e non diventa mai HTML. */
function Parole({ testo }: { testo: string }) {
  let corsivo = false
  return <>{testo.split(/(<\/?i>)/).map((x, i) => {
    if (x === '<i>' || x === '</i>') { corsivo = x === '<i>'; return null }
    return corsivo ? <i key={i}>{x}</i> : x
  })}</>
}

export function Sottotitoli({ video, url, indice, misura }: { video: RefObject<HTMLVideoElement | null>; url: string; indice: number; misura: Misura }) {
  const battute = useRef<Battuta[]>([])
  const [ora, setOra] = useState<Battuta[]>([])
  const [stato, setStato] = useState<'cerco' | 'pronti' | 'guasto'>('cerco')
  useEffect(() => {
    const ferma = new AbortController()
    let attesa = 0, falliti = 0
    battute.current = []; setOra([]); setStato('cerco')
    const chiedi = async () => {
      try {
        // Lo stesso collegamento del video: finisce con il nome del file, qui serve il numero della traccia.
        const r = await fetch(`${url.replace(/[^/]+$/, '')}sottotitoli/${indice}?da=${Math.floor(video.current?.currentTime ?? 0)}`, { signal: ferma.signal })
        if (!r.ok) throw new Error()
        const d = await r.json() as { completo: boolean; battute: Battuta[] }
        falliti = 0
        battute.current = d.battute
        if (d.completo) return setStato('pronti')
        // Il server li sta ancora cercando nel file: intanto si mostrano quelli trovati.
        attesa = window.setTimeout(chiedi, 3000)
      } catch {
        if (ferma.signal.aborted) return
        if (++falliti >= 3) return setStato('guasto')
        attesa = window.setTimeout(chiedi, 2000)
      }
    }
    void chiedi()
    return () => { ferma.abort(); clearTimeout(attesa) }
  }, [url, indice])
  useEffect(() => {
    // `timeupdate` arriva quattro volte al secondo: troppo poco per battute brevi.
    const t = setInterval(() => {
      const s = video.current?.currentTime ?? 0
      const adesso = battute.current.filter((b) => b[0] <= s && s < b[1])
      setOra((p) => (p.length === adesso.length && p.every((b, i) => b[0] === adesso[i][0] && b[2] === adesso[i][2]) ? p : adesso))
    }, 100)
    return () => clearInterval(t)
  }, [])
  const gruppo = (alto: 0 | 1) => {
    const g = ora.filter((b) => b[3] === alto)
    return g.length > 0 && <div className={alto ? 'alto' : 'basso-parole'}>{g.map((b, i) => <p key={i}><span><Parole testo={b[2]} /></span></p>)}</div>
  }
  return (
    <div className={`parole ${misura}`}>
      {gruppo(1)}{gruppo(0)}
      {stato !== 'pronti' && !ora.length && <small role="status">{stato === 'cerco' ? 'Cerco i sottotitoli…' : 'Non riesco a leggere questi sottotitoli.'}</small>}
    </div>
  )
}

// ---------- Menu ----------
function Gruppo<T extends string | number>({ titolo, voci, ora, scegli }: { titolo: string; voci: { valore: T; nome: string; no?: string }[]; ora: T | undefined; scegli: (v: T) => void }) {
  return (
    <fieldset>
      <legend>{titolo}</legend>
      {voci.map((v) => (
        <label key={v.valore} className={v.no ? 'no' : ''}>
          <input type="radio" name={titolo} checked={v.valore === ora} disabled={!!v.no} onChange={() => scegli(v.valore)} />
          <span>{v.nome}{v.no && <small>{v.no}</small>}</span>
        </label>
      ))}
    </fieldset>
  )
}

function Menu({ s, chiudi }: { s: Scelte; chiudi: () => void }) {
  const corpo = useRef<HTMLDivElement>(null)
  useEffect(() => { corpo.current?.querySelector<HTMLElement>('input:checked')?.focus({ preventScroll: true }) }, [])
  return (
    <div className="menu-video" ref={corpo} role="group" aria-label="Audio, sottotitoli e velocità">
      <div className="testa-menu"><b>Audio e sottotitoli</b><button className="solo-icona" aria-label="Chiudi il menu" onClick={chiudi}><Icona nome="chiudi" /></button></div>
      {s.audio.length > 0 && <Gruppo titolo="Audio" voci={s.audio} ora={s.audioOra?.valore} scegli={s.scegliAudio} />}
      {s.sottotitoli.length > 0
        ? <Gruppo titolo="Sottotitoli" voci={[{ valore: 'no', nome: 'Spenti' }, ...s.sottotitoli]} ora={s.sottotitoliOra?.valore ?? 'no'} scegli={s.scegliSottotitoli} />
        : <p className="tenue">Questo video non contiene sottotitoli.</p>}
      {s.alterna && <Gruppo titolo="Dimensione dei sottotitoli" voci={MISURE.map((m) => ({ valore: m, nome: m[0].toUpperCase() + m.slice(1) }))} ora={s.misura} scegli={s.scegliMisura} />}
      <Gruppo titolo="Velocità" voci={VELOCITA.map((v) => ({ valore: v, nome: `${String(v).replace('.', ',')}×` }))} ora={s.velocita} scegli={s.scegliVelocita} />
      {s.continua && <fieldset>
        <legend>A fine episodio</legend>
        <label className="tutta"><input type="checkbox" checked={s.continua.acceso} onChange={(e) => s.continua!.cambia(e.target.checked)} /><span>Passa da solo al successivo</span></label>
      </fieldset>}
    </div>
  )
}

// ---------- Barra ----------
export function Comandi({ video, scelte: s, menu, setMenu, intero, schermoIntero, salta, titolo, avanti, dico, finale }: {
  video: RefObject<HTMLVideoElement | null>; scelte: Scelte
  menu: boolean; setMenu: (v: boolean) => void
  intero: boolean; schermoIntero: () => void
  salta: (secondi: number) => void
  /** Vuoto: è già scritto altrove. */
  titolo: string
  /** Sempre al suo posto; `spento`: premendolo dice perché. null: è un video unico. */
  avanti: { nome: string; spento: boolean; vai: () => void } | null
  dico: (testo: string) => void
  /** A fine episodio il centro è dell'invito al successivo. */
  finale: boolean
}) {
  const [{ fermo, punto, durata, avuto, volume, muto }, setOra] = useState({ fermo: true, punto: 0, durata: 0, avuto: 0, volume: 1, muto: false })
  const [trascina, setTrascina] = useState<number | null>(null)
  const apre = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const e = video.current
    if (!e) return
    const leggi = () => {
      let avuto = 0
      for (let i = 0; i < e.buffered.length; i++) if (e.buffered.start(i) <= e.currentTime + 1) avuto = e.buffered.end(i)
      setOra({ fermo: e.paused, punto: e.currentTime, durata: Number.isFinite(e.duration) ? e.duration : 0, avuto, volume: e.volume, muto: e.muted })
    }
    const eventi = ['play', 'pause', 'timeupdate', 'seeking', 'durationchange', 'progress', 'volumechange', 'ended']
    leggi()
    for (const x of eventi) e.addEventListener(x, leggi)
    return () => { for (const x of eventi) e.removeEventListener(x, leggi) }
  }, [])
  const dove = trascina ?? punto
  const vai = () => { if (trascina !== null && video.current) video.current.currentTime = trascina; setTrascina(null) }
  const pausa = () => { const e = video.current; if (e) e.paused ? void e.play().catch(() => {}) : e.pause() }
  const play = <button className="solo-icona grande" aria-label={fermo ? 'Riproduci' : 'Pausa'} title={fermo ? 'Riproduci' : 'Pausa'} onClick={pausa}><Icona nome={fermo ? 'play' : 'pausa'} piena /></button>
  const dietro = <button className="solo-icona" aria-label="Indietro di 10 secondi" title="Indietro di 10 secondi" onClick={() => salta(-10)}><Icona nome="indietro10" /><b>10</b></button>
  const oltre = <button className="solo-icona" aria-label="Avanti di 10 secondi" title="Avanti di 10 secondi" onClick={() => salta(10)}><Icona nome="avanti10" /><b>10</b></button>
  const chiudiMenu = () => { setMenu(false); apre.current?.focus({ preventScroll: true }) }
  return (
    <>
      {TELEFONO && !menu && !finale && <div className="tasti-centro comandi">{dietro}{play}{oltre}</div>}
      <div className="barra-video comandi">
        <div className="riga-corsa"><input type="range" className="corsa" aria-label="Posizione nel video" min={0} max={Math.max(1, Math.floor(durata))} step={1} value={Math.floor(dove)}
          aria-valuetext={`${orologio(dove)} di ${orologio(durata)}`} style={{ '--fatto': `${durata ? dove / durata * 100 : 0}%`, '--avuto': `${durata ? avuto / durata * 100 : 0}%` } as CSSProperties}
          onChange={(x) => setTrascina(Number(x.target.value))} onPointerUp={vai} onPointerCancel={() => setTrascina(null)} onKeyUp={vai} onBlur={vai} />
          <span className="tempo">{orologio(dove)} <span>/ {orologio(durata)}</span></span></div>
        <div className="fila-video">
          {!TELEFONO && <>{play}{dietro}{oltre}</>}
          {!TELEFONO && <>
            <button className="solo-icona" aria-label={muto ? 'Riattiva l\'audio' : 'Togli l\'audio'} onClick={() => { video.current!.muted = !muto }}><Icona nome={muto || volume === 0 ? 'muto' : 'volume'} /></button>
            <input type="range" className="volume" aria-label="Volume" min={0} max={1} step={0.05} value={muto ? 0 : volume} style={{ '--fatto': `${(muto ? 0 : volume) * 100}%`, '--avuto': '0%' } as CSSProperties}
              onChange={(x) => { const e = video.current!; e.volume = Number(x.target.value); e.muted = e.volume === 0 }} />
          </>}
          {s.velocita !== 1 && <span className="ritmo">{String(s.velocita).replace('.', ',')}×</span>}
          <span className="spazio">{titolo}</span>
          {avanti && <button className="solo-icona" aria-label={avanti.nome} title={avanti.nome} aria-disabled={avanti.spento} onClick={avanti.vai}><Icona nome="successivo" piena /></button>}
          <button ref={apre} className="solo-icona" aria-label="Audio, sottotitoli e velocità" aria-expanded={menu} onClick={() => setMenu(!menu)} title="Audio, sottotitoli e velocità"><Icona nome="impostazioni" /></button>
          {s.alterna ? <button className="solo-icona" aria-label="Sottotitoli" title="Sottotitoli" aria-pressed={!!s.sottotitoliOra} onClick={s.alterna}><Icona nome="sottotitoli" /></button>
            : <button className="solo-icona" aria-label="Sottotitoli: nessuno da mostrare" title="Nessun sottotitolo da mostrare" aria-disabled="true" onClick={() => dico('Questo video non ha sottotitoli che il browser possa mostrare.')}><Icona nome="sottotitoli" /></button>}
          <button className="solo-icona" aria-label={intero ? 'Esci dallo schermo intero' : 'Schermo intero'} onClick={schermoIntero}><Icona nome={intero ? 'riduci' : 'intero'} /></button>
        </div>
      </div>
      {menu && <Menu s={s} chiudi={chiudiMenu} />}
    </>
  )
}

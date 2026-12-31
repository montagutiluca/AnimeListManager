import { useEffect, useRef, useState, type ReactNode } from 'react'
import { STATI, chiama, data, infoAnime, nomeEpisodi, nomeLingua, orologio, sigla, tratto, unico, type Stato } from './api.ts'
import { Punto } from './Altri.tsx'
import { Icona, Romaji } from './Icone.tsx'
import { FUORI_NAS, Guarda, Punti, seTorna, type Azioni, type Mia, type Titolo, type VoceInsieme } from './Ospite.tsx'
import { Finestra, useAzione } from './Pannelli.tsx'
import { APunto, Pezzo } from './Pezzo.tsx'

interface Presente { numero: number; fino: number; web: boolean; avviso?: 'muto' | 'forse' | null; titolo: string | null }
/** `dopo`: episodio dopo cui si guarda. `stagione`: null se la serie non ne ha, 0 se non ha un posto tra gli episodi. */
interface Speciale { id: number; dopo: number; stagione: number | null; titolo: string | null; web: boolean; avviso?: 'muto' | 'forse' | null }
interface Dettagli extends Titolo { disponibile: boolean; sinossi: string | null; sinossiInglese: boolean; presenti: Presente[]; speciali?: Speciale[] }

export function SchedaOspite({ id, fonte, noto, mia, insieme, azioni, chiudi, ricarica, messaggio, noteSalvate }: {
  id: number; fonte: string
  /** Ciò che si sa già dalla lista, per non aprire una finestra vuota. */
  noto: Titolo | undefined
  mia: Mia | null; insieme: VoceInsieme | null; azioni: Azioni; chiudi: () => void; ricarica: () => Promise<void>; messaggio: ReactNode
  noteSalvate: (note: string) => void
}) {
  const [d, setD] = useState<Dettagli | null>(null)
  const { errore, occupato, esegui } = useAzione(ricarica)
  useEffect(() => { void esegui(async () => setD(await chiama<Dettagli>('GET', `${fonte}/titoli/${id}`))) }, [id])
  const t = d ?? noto
  const modifica = (m: { stato?: Stato; episodio?: number; voto?: number | null }) => esegui(() => chiama('PATCH', `/ospite/lista/${id}`, m))
  if (!t) return <Finestra titolo="Scheda" chiudi={chiudi} laterale>{errore || <p role="status">Carico la scheda…</p>}</Finestra>

  const episodio = (n: number) => { const p = d?.presenti.find((e) => e.numero === n); return p ? { episodio: p.numero, fino: p.fino, web: p.web, avviso: p.avviso } : null }
  // Tolto dalla lista ma ancora da vedere insieme: il punto resta quello.
  const punto = mia ?? insieme?.mia
  const n = (punto?.episodio ?? 0) + 1
  // Chi non ha ancora cominciato può avere un prologo da vedere prima del primo episodio.
  const prologo = punto ? undefined : d?.speciali?.find((x) => x.stagione !== 0 && x.dopo === 0 && x.web)
  const speciale = punto ? punto.prossimo?.speciale && punto.prossimo : prologo && { episodio: 0.5, fino: 0.5, web: true, avviso: prologo.avviso, speciale: { id: prologo.id, nome: prologo.titolo } }
  const titolo = punto?.stato === 'completato' || speciale ? null : d?.presenti.find((e) => e.numero === n)?.titolo
  return (
    <Finestra titolo={t.titolo} chiudi={chiudi} laterale>
      <div className="intestazione">
        <img src={t.copertina ?? undefined} alt="" width="110" height="165" />
        <div>
          <Romaji testo={t.romaji} titolo={t.titolo} />
          {t.inglese && t.inglese !== t.titolo && <p>{t.inglese}</p>}
          <p className="tenue">{infoAnime(t)}</p>
          <p className="tenue">{t.generi.join(', ')}</p>
          {t.lingue && t.lingue.length > 0 && <p className="etichette"><span className="nascosto">Lingue:</span>{t.lingue.map((l) => <i key={l}>{nomeLingua(l)}</i>)}</p>}
        </div>
      </div>
      {errore}
      {punto && <APunto anime={t} episodio={punto.episodio} stato={punto.stato} ripresa={punto.ripresa} />}
      {insieme && <Punti v={insieme} azioni={azioni} soloLoro={!unico(t)} />}
      {!d ? !errore && <p role="status">Carico gli episodi…</p> : <>
        {titolo && !unico(t) && <p>Episodio {sigla(t, n)}: {titolo}</p>}
        <div className="guarda-riga">
          {insieme && !d.disponibile ? <p className="tenue">{FUORI_NAS}</p> : <Guarda t={d} mia={punto ?? null} disponibile={d.disponibile} prossimo={speciale || episodio(n)} primo={episodio(1)} azioni={azioni} />}
          {!mia && (d.disponibile || insieme) && <button onClick={() => azioni.aggiungi(t)}><Icona nome="piu" />Da guardare</button>}
        </div>
      </>}
      {mia && (
        <section aria-label="La tua visione">
          <div className="campi">
            <label>Stato
              <select value={mia.stato} disabled={occupato} onChange={(e) => modifica({ stato: e.target.value as Stato })}>{STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
            </label>
            {t.stagioni ? <Punto v={{ episodio: mia.episodio, anime: t }} occupato={occupato} vai={(x) => void modifica({ episodio: x })} /> : !unico(t) && <Contatore key={mia.episodio} t={t} valore={mia.episodio} occupato={occupato} cambia={(x) => modifica({ episodio: x })} />}
          </div>
          <fieldset>
            <legend>Il tuo voto</legend>
            <div className="voti">{Array.from({ length: 10 }, (_, i) => i + 1).map((v) => <button key={v} disabled={occupato} aria-pressed={mia.voto === v} aria-label={`Voto ${v}`} onClick={() => modifica({ voto: v })}>{v}</button>)}</div>
          </fieldset>
          {mia.voto !== null && <div><button disabled={occupato} onClick={() => modifica({ voto: null })}>Togli il voto</button></div>}
          <Note id={id} testo={mia.note} salvate={noteSalvate} />
          <p className="tenue">{[mia.iniziata_il && `Iniziato il ${data(mia.iniziata_il)}`, mia.finita_il && `Finito il ${data(mia.finita_il)}`].filter(Boolean).join(' · ')}</p>
        </section>
      )}
      {d?.disponibile && !unico(t) && d.presenti.length + (d.speciali?.length ?? 0) > 0 && <Episodi d={d} visti={punto?.episodio ?? 0} punti={punto?.speciali ?? []} azioni={azioni} />}
      {d?.sinossi && <Pezzo titolo="Trama" stato={d.sinossiInglese ? 'In inglese' : undefined} aperto><p className="sinossi" lang={d.sinossiInglese ? 'en' : undefined}>{d.sinossi}</p></Pezzo>}
      {mia && (
        <section>
          <div><button className="pericolo" disabled={occupato} onClick={() => azioni.togli(t)}><Icona nome="elimina" />Togli dalla lista</button></div>
          <p className="tenue">{seTorna(mia, insieme !== null)}</p>
        </section>
      )}
      {messaggio}
    </Finestra>
  )
}

function Contatore({ t, valore, occupato, cambia }: { t: Titolo; valore: number; occupato: boolean; cambia: (n: number) => Promise<unknown> }) {
  const [testo, setTesto] = useState(String(valore))
  const salva = async () => {
    const n = Number(testo)
    if (testo.trim() === '' || !Number.isInteger(n) || n < 0) return setTesto(String(valore))
    if (n !== valore && !await cambia(n)) setTesto(String(valore))
  }
  return (
    <div className="campo"><label htmlFor="episodio">Episodio{t.episodi ? ` (di ${t.episodi})` : ''}</label>
      <span className="contatore">
        <button aria-label="Un episodio indietro" disabled={occupato || valore === 0} onClick={() => cambia(valore - 1)}><Icona nome="meno" /></button>
        <input id="episodio" inputMode="numeric" value={testo} onChange={(e) => setTesto(e.target.value)} onBlur={salva} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <button aria-label="Un episodio avanti" disabled={occupato || valore === t.episodi} onClick={() => cambia(valore + 1)}><Icona nome="piu" /></button>
      </span>
    </div>
  )
}

/** Episodi sul NAS, con gli speciali al loro posto. Un file che ne contiene più d'uno è un pulsante solo. */
function Episodi({ d, visti, punti, azioni }: { d: Dettagli; visti: number; punti: NonNullable<Mia['speciali']>; azioni: Azioni }) {
  const file = d.presenti.reduce<(Presente & { ultimo: number })[]>((r, e) => {
    const u = r.at(-1)
    if (u && e.numero <= u.fino && e.fino === u.fino) u.ultimo = e.numero
    else r.push({ ...e, ultimo: e.numero })
    return r
  }, [])
  const tutti = d.speciali ?? []
  const fuori = tutti.filter((x) => x.stagione === 0)
  const gruppi = [
    ...d.stagioni?.map((s) => ({ nome: `Stagione ${s.numero}`, file: file.filter((e) => e.numero >= s.primo && e.numero < s.primo + s.episodi), speciali: tutti.filter((x) => x.stagione === s.numero) })) ?? [{ nome: 'Episodi', file, speciali: tutti.filter((x) => x.stagione === null) }],
    { nome: 'Speciali', file: [], speciali: fuori },
  ].filter((g) => g.file.length + g.speciali.length)
  return (
    <Pezzo titolo="Episodi" stato={`${d.presenti.length} sul NAS${tutti.length ? ` · ${tutti.length === 1 ? '1 speciale' : `${tutti.length} speciali`}` : ''}`}>
      {gruppi.map((g) => (
        <div key={g.nome} className="episodi-file" role="group" aria-label={g.nome}>
          {d.stagioni && <p>{g.nome}</p>}
          {[...g.file.map((e) => ({ posto: e.numero, e, x: null, n: 0 })), ...g.speciali.map((x, i) => ({ posto: x.dopo + 0.5, e: null, x, n: i + 1 }))].sort((a, b) => a.posto - b.posto).map(({ e, x, n }) => {
            if (x) {
              const p = punti.find((y) => y.id === x.id)
              const stato = p?.visto ? ', già visto' : p?.durata ? `, interrotto a ${orologio(p.secondi)}` : ''
              return (
                <button key={`s${x.id}`} className="speciale" data-visto={p?.visto ?? false} disabled={!x.web} title={`${x.titolo ?? 'Speciale'}${stato}`} onClick={() => azioni.guarda(d, x.dopo + 0.5, x.dopo + 0.5, { id: x.id, nome: x.titolo })}
                  aria-label={`S${n}, guarda lo speciale${x.titolo ? ` ${x.titolo}` : ''}${stato}${x.web ? '' : ', non disponibile nel browser'}${x.avviso === 'muto' ? ', forse senza audio' : ''}`}>S{n}</button>
              )
            }
            const visto = e.ultimo <= visti
            // In un file con più episodi si parte dal primo non ancora visto.
            const da = !visto && visti >= e.numero ? visti + 1 : e.numero
            const primo = d.stagioni?.find((s) => e.numero >= s.primo && e.numero < s.primo + s.episodi)?.primo ?? 1
            return (
              <button key={e.numero} disabled={!e.web} data-visto={visto} title={e.titolo ?? undefined} onClick={() => azioni.guarda(d, da, e.ultimo)}
                aria-label={`Guarda ${nomeEpisodi(d, e.numero, e.ultimo)}${e.titolo ? `, ${e.titolo}` : ''}${visto ? ', già visto' : ''}${e.web ? '' : ', non disponibile nel browser'}${e.avviso === 'muto' ? ', forse senza audio' : ''}`}>{tratto(e.numero - primo + 1, e.ultimo - primo + 1)}</button>
            )
          })}
        </div>
      ))}
    </Pezzo>
  )
}

const ATTESA = 800

/** Si salvano da sole poco dopo aver smesso di scrivere, e comunque chiudendo la scheda o la pagina. */
function Note({ id, testo, salvate }: { id: number; testo: string; salvate: (note: string) => void }) {
  const [valore, setValore] = useState(testo)
  const [esito, setEsito] = useState('')
  const sospeso = useRef<string | null>(null)
  const timer = useRef(0)
  const manda = async (esce = false) => {
    clearTimeout(timer.current)
    const note = sospeso.current
    if (note === null) return
    sospeso.current = null
    if (esce) {
      salvate(note)
      // La pagina può sparire subito: keepalive fa arrivare comunque l'ultima versione.
      return void fetch(`/api/ospite/lista/${id}`, { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) }).catch(() => {})
    }
    try {
      await chiama('PATCH', `/ospite/lista/${id}`, { note })
      salvate(note)
      if (sospeso.current === null) setEsito('Note salvate')
    } catch (e) {
      sospeso.current ??= note
      setEsito(`Note non salvate: ${(e as Error).message}`)
    }
  }
  const ultimo = useRef(manda)
  ultimo.current = manda
  useEffect(() => {
    const via = () => { if (document.hidden) void ultimo.current(true) }
    document.addEventListener('visibilitychange', via)
    return () => { document.removeEventListener('visibilitychange', via); void ultimo.current(true) }
  }, [])
  return (
    <div className="campo">
      <label htmlFor="note">Le tue note</label>
      <textarea id="note" rows={4} maxLength={5000} aria-describedby="note-esito" value={valore} onBlur={() => void manda()}
        onChange={(e) => {
          setValore(e.target.value)
          sospeso.current = e.target.value
          setEsito('Salvo…')
          clearTimeout(timer.current)
          timer.current = window.setTimeout(() => void ultimo.current(), ATTESA)
        }} />
      <span className="nota-stato" id="note-esito" role="status">{esito}</span>
    </div>
  )
}

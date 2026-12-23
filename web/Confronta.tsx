import { useState } from 'react'
import { chiama, nomeStato, type Stato } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Icona } from './Icone.tsx'

type Campo = 'avanzamento' | 'voto' | 'note'
interface Dati { stato: Stato; episodio: number; voto: number | null; note: string }
interface Diverso { malId: number; id: number; titolo: string; originale: string; campi: { campo: Campo; consigliato: boolean }[]; app: Dati; animeworld: Dati }
interface Voce { titolo: string; stato: Stato; episodio: number }
interface Esito { uguali: number; diversi: Diverso[]; soloAnimeworld: (Voce & { malId: number })[]; soloApp: (Voce & { id: number; originale: string })[] }

const NOMI: Record<Campo, string> = { avanzamento: 'Avanzamento', voto: 'Voto', note: 'Note' }
const valore = (campo: Campo, d: Dati) =>
  campo === 'avanzamento' ? `${nomeStato(d.stato)}, ep. ${d.episodio}` : campo === 'voto' ? d.voto ?? 'Nessuno' : d.note || 'Nessuna'
const chiave = (malId: number, campo: Campo) => `${malId}:${campo}`
const suAnimeWorld = (titolo: string) => `https://www.animeworld.ac/search?keyword=${encodeURIComponent(titolo)}`
const anime = (n: number) => `${n} anime`

export function Confronta({ chiudi, carica, apri }: { chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void }) {
  const [file, setFile] = useState<{ nome: string; xml: string } | null>(null)
  const [esito, setEsito] = useState<Esito | null>(null)
  const [scelti, setScelti] = useState(new Set<string>())
  const [nuovi, setNuovi] = useState(new Set<number>())
  const [fatto, setFatto] = useState('')
  const { errore, occupato, esegui } = useAzione(carica)

  const confronta = async (f: { nome: string; xml: string }) => {
    const r = await chiama<Esito>('POST', '/confronta', f.xml)
    setFile(f)
    setEsito(r)
    setScelti(new Set(r.diversi.flatMap((d) => d.campi.filter((c) => c.consigliato).map((c) => chiave(d.malId, c.campo)))))
    setNuovi(new Set(r.soloAnimeworld.map((v) => v.malId)))
  }
  const scegli = (f: File) => esegui(async () => {
    setFatto('')
    setEsito(null)
    if (!/\.xml$/i.test(f.name)) throw new Error('Questo file non è un XML. Su AnimeWorld scegli l\'export per MyAnimeList o AniList.')
    await confronta({ nome: f.name, xml: await f.text() })
  })
  const applica = () => esegui(async () => {
    const campi = [...scelti].map((k) => { const [m, campo] = k.split(':'); return { malId: Number(m), campo } })
    const r = await chiama<{ aggiornati: number; aggiunti: number; nonTrovati: string[] }>('POST', '/applica', { xml: file!.xml, campi, nuovi: [...nuovi] })
    setFatto([`Fatto. Aggiornati: ${r.aggiornati}. Aggiunti: ${r.aggiunti}.`, r.nonTrovati.length && `Non trovati su AniList: ${r.nonTrovati.join(', ')}.`].filter(Boolean).join(' '))
    await confronta(file!)
  })
  const cambia = <T,>(insieme: Set<T>, v: T, si: boolean) => {
    const n = new Set(insieme)
    si ? n.add(v) : n.delete(v)
    return n
  }
  const totale = scelti.size + nuovi.size
  const daRiportare = esito ? esito.diversi.filter((d) => d.campi.some((c) => !scelti.has(chiave(d.malId, c.campo)))).length + esito.soloApp.length : 0

  return (
    <Finestra titolo="Confronta con AnimeWorld" chiudi={chiudi} larga>
      <div className="carica">
        <label className="pulsante">
          <input className="nascosto" type="file" accept=".xml,text/xml" disabled={occupato} onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void scegli(f)
          }} />
          {file ? 'Scegli un altro file' : 'Scegli il file XML'}
        </label>
        <span className="tenue">{file ? file.nome : 'Scaricalo da AnimeWorld: vanno bene sia la versione MyAnimeList sia quella AniList.'}</span>
      </div>
      {errore}
      {occupato && <p role="status">{esito ? 'Aggiorno la lista…' : 'Confronto in corso…'}</p>}
      {fatto && <p className="riuscito" role="status">{fatto}</p>}

      {esito && <>
        <p>
          <strong>{anime(esito.uguali)} uguali</strong>, {esito.diversi.length} diversi, {esito.soloAnimeworld.length} solo su AnimeWorld, {esito.soloApp.length} solo nell'app.
        </p>

        {esito.diversi.length > 0 && (
          <section>
            <h3>Dati diversi</h3>
            <p className="tenue">Spunta i dati da copiare da AnimeWorld nell'app. Sono già scelti quelli che non fanno perdere nulla, come un episodio più avanti.</p>
            <ul className="differenze">
              {esito.diversi.map((d) => (
                <li key={d.malId}>
                  <div className="capo">
                    <button className="collegamento" onClick={() => apri(d.id)}>{d.titolo}</button>
                    <a href={suAnimeWorld(d.originale)} target="_blank" rel="noreferrer" aria-label={`Cerca ${d.titolo} su AnimeWorld`}>AnimeWorld<Icona nome="esterno" /></a>
                  </div>
                  {d.campi.map(({ campo }) => {
                    const k = chiave(d.malId, campo)
                    return (
                      <label key={k} className="differenza">
                        <input type="checkbox" checked={scelti.has(k)} disabled={occupato} onChange={(e) => setScelti(cambia(scelti, k, e.target.checked))} />
                        <span>{NOMI[campo]}</span>
                        <span><small>Nell'app</small>{valore(campo, d.app)}</span>
                        <span><small>Su AnimeWorld</small>{valore(campo, d.animeworld)}</span>
                      </label>
                    )
                  })}
                </li>
              ))}
            </ul>
          </section>
        )}

        {esito.soloAnimeworld.length > 0 && (
          <section>
            <h3>Solo su AnimeWorld</h3>
            <div className="azioni">
              <button onClick={() => setNuovi(new Set(esito.soloAnimeworld.map((v) => v.malId)))}>Seleziona tutti</button>
              <button onClick={() => setNuovi(new Set())}>Deseleziona tutti</button>
            </div>
            <ul className="righe scorrevole">
              {esito.soloAnimeworld.map((v) => (
                <li key={v.malId}>
                  <label className="scelta">
                    <input type="checkbox" checked={nuovi.has(v.malId)} disabled={occupato} onChange={(e) => setNuovi(cambia(nuovi, v.malId, e.target.checked))} />
                    <span>{v.titolo}<small>{nomeStato(v.stato)}, ep. {v.episodio}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {esito.soloApp.length > 0 && (
          <section>
            <h3>Solo nell'app</h3>
            <p className="tenue">L'app non può scrivere su AnimeWorld: aggiungili lì a mano, se ti servono.</p>
            <ul className="righe scorrevole">
              {esito.soloApp.map((v) => (
                <li key={v.id}>
                  <span><button className="collegamento" onClick={() => apri(v.id)}>{v.titolo}</button><small>{nomeStato(v.stato)}, ep. {v.episodio}</small></span>
                  <a href={suAnimeWorld(v.originale)} target="_blank" rel="noreferrer" aria-label={`Cerca ${v.titolo} su AnimeWorld`}>AnimeWorld<Icona nome="esterno" /></a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {esito.diversi.length + esito.soloAnimeworld.length > 0 && (
          <div className="conferma">
            <button className="primario" disabled={occupato || !totale} onClick={applica}>
              {totale ? `Copia nell'app (${totale})` : 'Niente da copiare'}
            </button>
            {daRiportare > 0 && <span className="tenue">{anime(daRiportare)} da sistemare a mano su AnimeWorld</span>}
          </div>
        )}
      </>}
    </Finestra>
  )
}

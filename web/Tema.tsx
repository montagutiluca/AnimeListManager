import { useState } from 'react'
import { Icona } from './Icone.tsx'

const TEMI = ['automatico', 'chiaro', 'scuro'] as const

/** Automatico, chiaro o scuro: la scelta resta in questo browser. */
export function Tema({ voce }: { voce?: boolean }) {
  const [tema, setTema] = useState(() => TEMI.find((t) => t === localStorage.getItem('tema')) ?? 'automatico')
  const prossimo = TEMI[(TEMI.indexOf(tema) + 1) % TEMI.length]
  const cambia = () => {
    document.documentElement.dataset.tema = prossimo
    localStorage.setItem('tema', prossimo)
    setTema(prossimo)
  }
  const testo = `Tema ${tema}. Passa a ${prossimo}`
  if (voce) return <button onClick={cambia}><Icona nome={tema} />Tema: {tema}</button>
  return <button className="tema" onClick={cambia} title={testo} aria-label={testo}><Icona nome={tema} /></button>
}

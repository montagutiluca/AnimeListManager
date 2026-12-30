/** Icone a tratto, tutte con la stessa griglia 24×24. Sempre decorative: il nome accessibile sta sul pulsante. */
const TRACCIATI = {
  piu: 'M12 5v14M5 12h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  meno: 'M5 12h14',
  chiudi: 'M6 6l12 12M18 6L6 18',
  cerca: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  amici: 'M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.9a3.5 3.5 0 0 1 0 6.2M18 14.5c2.2.8 3.5 2.8 3.5 5.5',
  confronta: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  lista: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  griglia: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  compatta: 'M4 4h3v3H4zM10.5 4h3v3h-3zM17 4h3v3h-3zM4 10.5h3v3H4zM10.5 10.5h3v3h-3zM17 10.5h3v3h-3zM4 17h3v3H4zM10.5 17h3v3h-3zM17 17h3v3h-3z',
  stella: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  ripeti: 'M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5',
  esterno: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  automatico: 'M4 5h16v11H4zM9 20h6M12 16v4',
  chiaro: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  scuro: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  play: 'M7 4.5v15l12-7.5z',
  successivo: 'M5 5v14l10-7zM19 5v14',
  pausa: 'M7 5h3v14H7zM14 5h3v14h-3z',
  indietro10: 'M4 3.500v5h5M4.600 8.500A8.800 8.800 0 1 1 3.200 13',
  avanti10: 'M20 3.500v5h-5M19.400 8.500A8.800 8.800 0 1 0 20.800 13',
  volume: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11',
  muto: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  sottotitoli: 'M3 5h18v14H3zM10.500 10.500a2 2 0 1 0 0 3M17 10.500a2 2 0 1 0 0 3',
  intero: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  riduci: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  cartella: 'M3 6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  impostazioni: 'M4 7h9M18 7h2M15.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4 17h2M11 17h9M8.5 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  stagioni: 'M4 9h16v11H4zM6.5 5.5h11M9 2.5h6',
  matita: 'M4 20l1-4.5L16 4.5a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19zM14 6.5l3.5 3.5',
  grafico: 'M4 20h16M7 20v-7M12 20V5M17 20v-10',
  campana: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  freccia: 'M6 9l6 6 6-6',
  avanti: 'M9 6l6 6-6 6',
  indietro: 'M15 6l-6 6 6 6',
  seleziona: 'M4 4h16v16H4zM8 12l3 3 5-6',
  spunta: 'M5 12.5l4.5 4.5L19 7.5',
  casa: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  occhio: 'M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  scudo: 'M12 3l7.5 3v5.5c0 4.6-3 8-7.5 9.5-4.5-1.5-7.5-4.9-7.5-9.5V6zM8.8 12l2.3 2.3 4.3-4.5',
  elimina: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
}

/** Titolo giapponese in caratteri latini, solo se diverso da quello principale. */
export function Romaji({ testo, titolo }: { testo: string | null | undefined; titolo: string | null }) {
  return testo && testo.toLowerCase() !== titolo?.toLowerCase() ? <em className="romaji" lang="ja-Latn">{testo}</em> : null
}

export function Icona({ nome, piena }: { nome: keyof typeof TRACCIATI; piena?: boolean }) {
  return (
    <svg className="icona" viewBox="0 0 24 24" aria-hidden="true" fill={piena ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={TRACCIATI[nome]} />
    </svg>
  )
}

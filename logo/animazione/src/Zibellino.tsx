import type { ReactNode } from 'react'
import { theme } from './theme'

const C = theme.colors
const TESTA = 'M256 122C196 122 144 146 118 196C94 236 78 284 84 322C92 366 158 402 220 406C238 428 274 428 292 406C354 402 420 366 428 322C434 284 418 236 394 196C368 146 316 122 256 122Z'
const ORECCHIO = 'M112 262C84 212 70 152 80 110C83 97 92 89 106 88C154 84 204 104 230 150L210 250Z'
const COLLARE = 'M256 496C212 482 178 464 160 438L144 442C132 424 128 410 128 396L110 398C94 376 86 352 88 322L256 300Z'
const CRINIERA = 'M98 350C70 338 56 310 60 280L72 286C62 258 66 226 84 200L98 226L150 260Z'
const CIUFFO = 'M200 80C234 80 260 92 275 110C272 90 280 72 290 56C314 76 328 104 318 134C312 148 302 152 296 160C300 184 284 200 254 218C232 202 212 182 212 156L198 172C196 154 204 140 212 132C202 116 202 98 200 80Z'

const Specchio = ({ children }: { children: ReactNode }) => (
  <>
    {children}
    <g transform="matrix(-1 0 0 1 512 0)">{children}</g>
  </>
)

export type Posa = {
  /** Inclinazione della testa, in gradi. */
  testa: number
  /** Orecchie: positivo = abbassate verso l'esterno. */
  orecchioSx: number
  orecchioDx: number
  ciuffo: number
  /** Apertura degli occhi: 1 aperto, 0 chiuso. */
  occhioSx: number
  occhioDx: number
  /** 0 = palpebra chiusa, 1 = spunta. `null` finché l'occhio destro è aperto. */
  spunta: number | null
}

function Occhio({ apertura, id }: { apertura: number; id: string }) {
  // Quasi chiuso: solo la palpebra, con lo spessore pieno del tratto.
  if (apertura < 0.22) return <path d="M132 284Q171 302 208 284" fill="none" stroke={C.ink} strokeWidth="13" strokeLinecap="round" />
  return (
    <g transform={`translate(0 292) scale(1 ${apertura}) translate(0 -292)`}>
      <clipPath id={id}><path d="M132 256C158 250 190 252 209 262C216 278 217 292 214 304C190 308 166 304 152 292C141 283 135 270 132 256Z" /></clipPath>
      <g clipPath={`url(#${id})`}>
        <rect x="120" y="240" width="110" height="80" fill="#fff" />
        <ellipse cx="181" cy="277" rx="25" ry="31" fill={C.verde} stroke={C.ink} strokeWidth="5" />
        <ellipse cx="181" cy="279" rx="10" ry="23" fill={C.ink} />
      </g>
      <ellipse cx="192" cy="267" rx="11" ry="7" fill="#fff" transform="rotate(-14 192 267)" />
      <path d="M130 256C158 249 190 251 210 262" fill="none" stroke={C.ink} strokeWidth="13" strokeLinecap="round" />
      <path d="M152 292C166 304 190 308 214 304" fill="none" stroke={C.ink} strokeWidth="5" strokeLinecap="round" />
    </g>
  )
}

/** Stesso disegno di genera-zibellino.mjs, diviso in parti mobili. A riposo coincide con il logo. */
export function Zibellino({ testa, orecchioSx, orecchioDx, ciuffo, occhioSx, occhioDx, spunta }: Posa) {
  const bordo = { stroke: C.ink, strokeWidth: 8, strokeLinejoin: 'round', strokeLinecap: 'round' } as const
  const capo = `rotate(${testa} 256 420)`
  const giroSx = `rotate(${-orecchioSx} 165 235)`
  const giroDx = `matrix(-1 0 0 1 512 0) rotate(${-orecchioDx} 165 235)`
  const giroCiuffo = `rotate(${ciuffo} 255 205)`
  const orecchio = (
    <>
      <path d={ORECCHIO} fill={C.bruno} {...bordo} />
      <path d="M118 226C104 182 100 142 108 124C110 118 115 115 122 115C152 113 182 124 200 146L172 214Z" fill={C.orecchio} stroke={C.ink} strokeWidth="6" strokeLinejoin="round" />
    </>
  )
  // Dalla palpebra chiusa alla spunta: gli stessi tre punti si spostano.
  const s = spunta ?? 0
  const m = (a: number, b: number) => a + (b - a) * s
  const linea = `M${m(304, 318)} ${m(284, 272)}L${m(341, 341)} ${m(297, 297)}L${m(380, 391)} ${m(284, 243)}`

  return (
    <>
      <g fill={C.ink} stroke={C.ink} strokeWidth="34" strokeLinejoin="round">
        <Specchio><path d={COLLARE} /></Specchio>
        <g transform={capo}>
          <Specchio><path d={CRINIERA} /></Specchio>
          <path d={ORECCHIO} transform={giroSx} />
          <path d={ORECCHIO} transform={giroDx} />
          <path d={TESTA} />
          <path d={CIUFFO} transform={giroCiuffo} />
        </g>
      </g>
      <Specchio><path d={COLLARE} fill={C.verde} /></Specchio>
      <path d="M256 496L228 468L234 466L204 440L214 438L180 400H332L298 438L308 440L278 466L284 468Z" fill={C.bruno} />
      <Specchio><path d="M144 402C150 420 160 432 176 440M184 424C190 440 202 452 218 460" fill="none" stroke={C.ink} strokeWidth="6" strokeLinecap="round" /></Specchio>
      <g transform={capo}>
        <Specchio><path d={CRINIERA} fill={C.bruno} /></Specchio>
        <g transform={giroSx}>{orecchio}</g>
        <g transform={giroDx}>{orecchio}</g>
        <clipPath id="testa"><path d={TESTA} /></clipPath>
        <g clipPath="url(#testa)">
          <rect width="512" height="512" fill={C.muso} />
          <path d="M428 322C434 284 418 236 394 196C404 270 380 352 292 406V440H440Z" fill={C.ombra} />
          <path d="M216 120H296C300 180 300 224 298 262C300 290 318 298 320 324C324 356 320 376 308 394L292 440H220L204 394C192 376 188 356 192 324C194 298 212 290 214 262C212 224 212 180 216 120Z" fill={C.bruno} />
          <Specchio><path d="M215 196C204 224 202 250 208 282C216 274 216 262 215 250Z" fill="#37373a" /></Specchio>
        </g>
        <path d={TESTA} fill="none" {...bordo} />
        <Specchio><path d="M134 276C130 306 138 328 154 344C154 324 160 310 174 302C156 298 142 290 134 276Z" fill={C.verde} /></Specchio>
        <path d="M134 232C136 210 150 200 172 200C194 200 204 210 201 228C180 235 156 231 134 232Z" fill={C.verde} />
        <path d="M378 222C376 200 362 190 340 190C318 190 308 200 311 218C332 225 356 221 378 222Z" fill={C.verde} transform={`translate(0 ${10 * (1 - s)})`} />
        <Occhio apertura={occhioSx} id="sx" />
        {spunta === null
          ? <g transform="matrix(-1 0 0 1 512 0)"><Occhio apertura={occhioDx} id="dx" /></g>
          : <path d={linea} fill="none" stroke={C.ink} strokeWidth={m(13, 23)} strokeLinecap="round" strokeLinejoin="round" />}
        <path d="M235 228A21 21 0 1 0 277 228A25 25 0 0 1 235 228Z" fill={C.verde} />
        <path d="M243 262A13 13 0 1 0 269 262A16 16 0 0 1 243 262Z" fill={C.verde} />
        <path d="M256 288Q261 299 266 302Q260 306 256 318Q252 306 246 302Q251 299 256 288Z" fill={C.verde} />
        <Specchio><path d="M217 346l6 5-6 5-6-5zM209 363l6 5-6 5-6-5zM228 364l6 5-6 5-6-5z" fill={C.verde} /></Specchio>
        <path d="M230 336Q256 323 282 336C284 350 270 361 256 363C242 361 228 350 230 336Z" fill={C.naso} stroke={C.ink} strokeWidth="5" strokeLinejoin="round" />
        <path d="M240 337Q248 332 257 332" fill="none" stroke="#8a8a90" strokeWidth="5" strokeLinecap="round" />
        <path d="M256 363V382M202 372C212 392 240 394 256 382C272 394 300 392 310 372" fill="none" stroke={C.ink} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <g transform={giroCiuffo}>
          <path d={CIUFFO} fill={C.verde} {...bordo} />
          <path d="M264 128C244 146 240 172 250 194M292 88C296 104 296 118 290 132" fill="none" stroke={C.ink} strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>
    </>
  )
}

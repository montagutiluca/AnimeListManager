import { AbsoluteFill, Audio, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { theme } from './theme'
import { Zibellino } from './Zibellino'
import nome from './lettere.json'
import T from './tempi.json'

const C = theme.colors
const ferma = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const

function Fondo({ s }: { s: number }) {
  const luce = interpolate(s, [T.luna, T.luna + 1.2], [0, 1], { ...ferma, easing: theme.ease.out })
  const stelle = Array.from({ length: 46 }, (_, i) => {
    const e = interpolate(s, [0.1 + i * 0.02, 0.6 + i * 0.02], [0, 1], { ...ferma, easing: theme.ease.out })
    const brilla = 0.45 + 0.35 * Math.sin(s * 2 + i * 1.7)
    return <circle key={i} cx={random(`x${i}`) * 1920} cy={random(`y${i}`) * 1080 - s * (2 + random(`p${i}`) * 5)} r={(1 + random(`r${i}`) * 2) * e} fill={C.crema} opacity={e * brilla} />
  })
  return (
    <AbsoluteFill style={{ background: C.fondo }}>
      <AbsoluteFill style={{ opacity: luce, transform: `translate(${Math.sin(s) * 24}px, ${Math.cos(s * 0.8) * 18}px) scale(1.15)`, background: `radial-gradient(circle at 30% 20%, #1d5a4866, transparent 48%), radial-gradient(circle at 78% 88%, ${C.verde}22, transparent 46%)` }} />
      <svg width="1920" height="1080" style={{ position: 'absolute' }}>{stelle}</svg>
    </AbsoluteFill>
  )
}

const Finitura = ({ f }: { f: number }) => {
  const rumore = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E")`
  const g = Math.floor(f / 2)
  return (
    <>
      <AbsoluteFill style={{ backgroundColor: C.verde, mixBlendMode: 'soft-light', opacity: 0.06 }} />
      <AbsoluteFill style={{ backgroundImage: rumore, backgroundPosition: `${(g * 7) % 220}px ${(g * 13) % 220}px`, opacity: 0.06, mixBlendMode: 'overlay' }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 58%, rgba(0,0,0,.3) 100%)' }} />
    </>
  )
}

export function Logo() {
  const f = useCurrentFrame()
  const { fps } = useVideoConfig()
  const s = f / fps
  const molla = (da: number, config: { damping: number; stiffness: number; mass: number } = theme.spring.smooth, a = s) => spring({ frame: (a - da) * fps, fps, config })
  /** Oscillazione che parte da zero e si spegne: torna sempre alla posa del logo. */
  const colpo = (da: number, hz: number, freno: number) => (s < da ? 0 : Math.sin((s - da) * hz * Math.PI * 2) * Math.exp(-(s - da) * freno))

  // Luna e zibellino
  const luna = molla(T.luna, { damping: 15, stiffness: 70, mass: 1 })
  const salita = (a: number) => molla(T.animale, { damping: 14.5, stiffness: 120, mass: 0.9 }, a)
  const su = salita(s)
  const slancio = su - salita(s - 0.05)

  // Occhi
  const battito = (da: number) => interpolate(s, [da, da + 0.07, da + 0.1, da + 0.2], [1, 0, 0, 1], { ...ferma, easing: theme.ease.inOut })
  const chiude = interpolate(s, [T.occhiolino, T.occhiolino + 0.09], [1, 0], { ...ferma, easing: theme.ease.in })
  const scatto = T.occhiolino + 0.15
  const spunta = s < T.occhiolino + 0.09 ? null : molla(scatto, theme.spring.bouncy)
  const carica = interpolate(s, [T.occhiolino - 0.12, scatto], [0, 1], { ...ferma, easing: theme.ease.inOut }) * (1 - molla(scatto, theme.spring.snappy))

  // Dal centro alla posizione nel marchio
  const k = 1.8
  const x0 = (1920 - nome.larghezza * k) / 2
  const y0 = (1080 - 220 * k) / 2
  const via = molla(T.sposta, { damping: 17, stiffness: 95, mass: 0.9 })
  const lato = (220 * k) / 512
  const scala = interpolate(via, [0, 1], [1.6, lato]) * (1 + 0.05 * colpo(scatto, 2.2, 6) - 0.03 * carica)
  const mx = interpolate(via, [0, 1], [960, x0 + 110 * k])
  const my = interpolate(via, [0, 1], [530, y0 + 110 * k])
  const tessera = molla(T.sposta + 0.06, theme.spring.snappy)
  const respiro = 1 + Math.sin(s * 2.6) * 0.006

  const raggi = Array.from({ length: 14 }, (_, i) => {
    const t = interpolate(s, [scatto + (i % 2) * 0.04, scatto + 0.5 + (i % 2) * 0.04], [0, 1], { ...ferma, easing: theme.ease.out })
    if (t <= 0 || t >= 1) return null
    const a = (i / 14) * Math.PI * 2 + 0.22
    const r1 = 228 + 92 * t, r2 = r1 + 44 * Math.sin(Math.PI * Math.min(t * 1.02, 1))
    return <line key={i} x1={256 + Math.cos(a) * r1} y1={268 + Math.sin(a) * r1} x2={256 + Math.cos(a) * r2} y2={268 + Math.sin(a) * r2} stroke={i % 2 ? C.luna : C.verdeChiaro} strokeWidth={9 * (1 - t) + 1} strokeLinecap="round" />
  })

  return (
    <AbsoluteFill>
      <Fondo s={s} />
      <svg width="1920" height="1080" style={{ position: 'absolute' }}>
        <defs>
          <radialGradient id="alone"><stop offset=".55" stopColor={C.luna} stopOpacity=".34" /><stop offset="1" stopColor={C.luna} stopOpacity="0" /></radialGradient>
          {/* Lo zibellino sale da dietro il bordo basso della luna. */}
          <clipPath id="orizzonte"><path d="M-400 -700H912V268H468A212 212 0 0 1 44 268H-400Z" /></clipPath>
        </defs>
        <g transform={`translate(${mx} ${my}) scale(${scala * respiro}) translate(-256 -256)`}>
          {tessera > 0 && <rect width="512" height="512" rx="116" fill={C.notte} stroke={C.verdeChiaro} strokeOpacity=".28" strokeWidth="4" transform={`translate(256 256) rotate(${interpolate(tessera, [0, 1], [-24, 0])}) scale(${interpolate(tessera, [0, 1], [0.55, 1])}) translate(-256 -256)`} />}
          <g transform={`translate(0 ${interpolate(luna, [0, 1], [560, 0])}) translate(256 268) scale(${interpolate(luna, [0, 1], [0.7, 1])}) translate(-256 -268)`}>
            <circle cx="256" cy="268" r="350" fill="url(#alone)" opacity={luna * (1 - Math.min(via, 1))} />
            <circle cx="256" cy="268" r="206" fill={C.luna} />
          </g>
          {raggi}
          {su > 0 && (
            <g clipPath={s < T.sposta ? 'url(#orizzonte)' : undefined}>
              <g transform={`translate(256 ${264 + interpolate(su, [0, 1], [500, 0])}) scale(0.9) translate(0 220) scale(${1 - slancio * 0.22} ${1 + slancio * 0.28}) translate(-256 -496)`}>
                <Zibellino
                  testa={colpo(scatto, 1.5, 4) * 5 - carica * 3 + colpo(T.sposta, 1.6, 4) * 4}
                  orecchioSx={slancio * 46 + colpo(T.tremito, 6, 7) * 9}
                  orecchioDx={slancio * 46 + colpo(scatto, 3, 6) * 8}
                  ciuffo={colpo(T.animale + 0.2, 2.2, 3.2) * 13 + colpo(scatto, 2.6, 4) * 8 + colpo(T.sposta + 0.1, 2.2, 3.5) * 9 + colpo(T.tremito, 2.4, 4) * 5}
                  occhioSx={battito(T.battito)}
                  occhioDx={Math.min(battito(T.battito), chiude)}
                  spunta={spunta}
                />
              </g>
            </g>
          )}
        </g>
        <g transform={`translate(${x0} ${y0}) scale(${k})`}>
          {nome.lettere.map((l, i) => {
            const p = molla(T.lettere + i * 0.045, theme.spring.bouncy)
            if (p <= 0) return null
            return <path key={i} d={l.d} fill={l.riga ? C.verdeChiaro : '#fff'} opacity={Math.min(p * 1.6, 1)}
              transform={`translate(${l.cx} ${l.cy + interpolate(p, [0, 1], [46, 0])}) rotate(${interpolate(p, [0, 1], [14, 0])}) scale(${interpolate(p, [0, 1], [0.5, 1])}) translate(${-l.cx} ${-l.cy})`} />
          })}
        </g>
      </svg>
      <Finitura f={f} />
      <Audio src={staticFile('suono.wav')} />
    </AbsoluteFill>
  )
}

// Sintetizza la traccia sonora sui tempi dell'animazione: nessun campione esterno.
import { readFileSync, writeFileSync } from 'node:fs'
const T = JSON.parse(readFileSync('src/tempi.json'))
const SR = 48000, N = Math.round(T.fine * SR), mix = new Float64Array(N)
let seme = 7
const caso = () => ((seme = (seme * 16807) % 2147483647) / 2147483647) * 2 - 1
const metti = (da, durata, fn) => { const i0 = Math.round(da * SR); for (let i = 0; i < durata * SR && i0 + i < N; i++) if (i0 + i >= 0) mix[i0 + i] += fn(i / SR, i / SR / durata) }
const soffio = (da, d, vol, f1, f2) => { let y = 0, z = 0; metti(da, d, (t, u) => { const a = 1 - Math.exp(-2 * Math.PI * (f1 + (f2 - f1) * u) / SR); y += a * (caso() - y); z += a * (y - z); return z * vol * Math.sin(Math.PI * u) ** 2 }) }
const tonfo = (da, f1, f2, d, vol) => { let fase = 0; metti(da, d, (t) => { fase += 2 * Math.PI * (f2 + (f1 - f2) * Math.exp(-t * 28)) / SR; return Math.sin(fase) * vol * Math.exp(-t * 5 / d) * Math.min(t * 400, 1) }) }
const campana = (da, f, d, vol) => metti(da, d, (t) => [[1, 1], [2.76, .35], [5.4, .12]].reduce((s, [r, a]) => s + a * Math.sin(2 * Math.PI * f * r * t) * Math.exp(-t * (3 + r * 1.6)), 0) * vol * Math.min(t * 600, 1))
// Tappeto: accordo di re maggiore con nona
for (const [i, f] of [146.83, 220, 293.66, 369.99, 329.63].entries()) metti(0, T.fine, (t) => { const inv = Math.min(t / 1.2, 1) * Math.min((T.fine - t) / 1, 1); return (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.004 * t + i)) * .018 * inv })
soffio(T.luna - .03, .9, 1.1, 250, 1500)
campana(T.luna + .35, 587.33, 1.4, .06)
soffio(T.animale - .03, .35, 1.3, 600, 3200)
tonfo(T.animale + .1, 520, 170, .28, .42)
for (const d of [0, .1]) tonfo(T.battito + d, 1500, 900, .03, .07)
const scatto = T.occhiolino + .13
tonfo(scatto, 300, 70, .35, .5)
campana(scatto, 1174.66, 1.3, .2); campana(scatto + .08, 1760, 1.6, .2)
soffio(T.sposta - .03, .45, 1.2, 500, 2600)
const scala = [587.33, 659.25, 739.99, 880, 987.77, 1174.66]
const lettere = JSON.parse(readFileSync('src/lettere.json')).lettere
lettere.forEach((_, i) => campana(T.lettere + i * .045 + .03, scala[i % 6] * (i > 8 ? 1.5 : 1), .3, .045))
for (const f of [293.66, 440, 587.33, 739.99]) campana(T.lettere + lettere.length * .045 + .12, f, 1.6, .1)
const b = Buffer.alloc(44 + N * 2)
b.write('RIFF', 0); b.writeUInt32LE(36 + N * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 2, 40)
const picco = mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
for (let i = 0; i < N; i++) b.writeInt16LE(Math.round(mix[i] / picco * .8 * 32767), 44 + i * 2)
writeFileSync(process.argv[2], b)

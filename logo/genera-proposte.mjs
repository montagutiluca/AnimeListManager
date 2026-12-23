import opentype from 'opentype.js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const font = (f) => {
  const b = readFileSync(`node_modules/@fontsource/${f}.woff`)
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
const F = {
  tondo: font('m-plus-rounded-1c/files/m-plus-rounded-1c-latin-900-normal'),
  pennello: font('potta-one/files/potta-one-latin-400-normal'),
  dela: font('dela-gothic-one/files/dela-gothic-one-latin-400-normal'),
  delaJp: font('dela-gothic-one/files/dela-gothic-one-japanese-400-normal'),
}
/** Testo convertito in tracciato, così l'SVG non dipende dal carattere installato. */
function testo(f, s, x, y, size) {
  const p = f.getPath(s, x, y, size)
  const b = p.getBoundingBox()
  return { d: p.toPathData(1), ...b, w: b.x2 - b.x1 }
}

const icone = {}

// ---------- A. Sguardo: occhio anime con la pupilla a forma di play
icone.sguardo = `
<defs>
  <linearGradient id="a-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8fb0"/><stop offset="1" stop-color="#ff3d74"/></linearGradient>
  <linearGradient id="a-ir" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d1470"/><stop offset=".45" stop-color="#3a50f5"/><stop offset="1" stop-color="#4af0ff"/></linearGradient>
  <clipPath id="a-cl"><path d="M80 286C124 190 204 160 284 164C368 168 424 222 436 296C404 362 340 394 262 394C178 394 116 354 80 286Z"/></clipPath>
  <pattern id="a-pt" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="13" cy="13" r="5.5" fill="#fff"/></pattern>
  <linearGradient id="a-fa" x1="1" y1="1" x2=".45" y2=".4"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
  <mask id="a-mk"><rect width="512" height="512" fill="url(#a-fa)"/></mask>
</defs>
<rect width="512" height="512" rx="116" fill="url(#a-bg)"/>
<g mask="url(#a-mk)"><rect width="512" height="512" rx="116" fill="url(#a-pt)" opacity=".5"/></g>
<g clip-path="url(#a-cl)">
  <rect width="512" height="512" fill="#fff"/>
  <ellipse cx="264" cy="276" rx="104" ry="126" fill="url(#a-ir)" stroke="#160f4a" stroke-width="12"/>
  <path d="M200 350C230 384 300 384 328 350" fill="none" stroke="#c9fbff" stroke-width="12" stroke-linecap="round" opacity=".8"/>
  <path d="M240 222V330L326 276Z" fill="#160f4a" stroke="#160f4a" stroke-width="26" stroke-linejoin="round"/>
  <path d="M60 300C110 190 200 160 284 164C372 168 430 230 440 300C404 236 350 214 282 212C196 210 130 240 60 300Z" fill="#160f4a" opacity=".28"/>
</g>
<ellipse cx="212" cy="222" rx="32" ry="40" fill="#fff" transform="rotate(14 212 222)"/>
<circle cx="326" cy="334" r="15" fill="#fff"/>
<path d="M48 306C92 176 190 122 290 130C344 134 388 154 420 186L460 158L442 220L482 214L456 260C466 276 468 292 468 310C430 236 366 192 284 188C196 184 116 222 48 306Z" fill="#160f4a" stroke="#160f4a" stroke-width="8" stroke-linejoin="round"/>
<path d="M164 388C214 420 316 420 370 382" fill="none" stroke="#160f4a" stroke-width="14" stroke-linecap="round"/>
<path d="M142 112C206 70 302 62 378 92" fill="none" stroke="#160f4a" stroke-width="16" stroke-linecap="round"/>`

// ---------- B. Kitsune: maschera da festival che fa l'occhiolino con una spunta
icone.kitsune = `
<defs><clipPath id="b-cl"><rect width="512" height="512" rx="116"/></clipPath>
<clipPath id="b-vi"><path id="b-v" d="M256 446C206 430 154 372 122 302C98 246 88 160 98 74C148 92 190 130 216 166Q256 156 296 166C322 130 364 92 414 74C424 160 414 246 390 302C358 372 306 430 256 446Z"/></clipPath></defs>
<g clip-path="url(#b-cl)">
  <rect width="512" height="512" fill="#1f2658"/>
  <circle cx="256" cy="272" r="196" fill="#f04a32"/>
  <path d="M256 446C206 430 154 372 122 302C98 246 88 160 98 74C148 92 190 130 216 166Q256 156 296 166C322 130 364 92 414 74C424 160 414 246 390 302C358 372 306 430 256 446Z" fill="#1f2658" stroke="#1f2658" stroke-width="34" stroke-linejoin="round"/>
  <path d="M256 446C206 430 154 372 122 302C98 246 88 160 98 74C148 92 190 130 216 166Q256 156 296 166C322 130 364 92 414 74C424 160 414 246 390 302C358 372 306 430 256 446Z" fill="#fffaf2"/>
  <g clip-path="url(#b-vi)">
    <path d="M390 302C414 246 424 160 414 74C410 190 372 340 256 446C306 430 358 372 390 302Z" fill="#dfe2f3"/>
  </g>
  <path d="M122 112C150 126 172 148 188 172C164 184 146 202 134 226C124 190 120 150 122 112Z" fill="#f04a32"/>
  <path d="M390 112C362 126 340 148 324 172C348 184 366 202 378 226C388 190 392 150 390 112Z" fill="#f04a32"/>
  <path d="M256 186C240 208 238 226 256 250C274 226 272 208 256 186Z" fill="#f04a32"/>
  <path d="M222 198C214 212 216 224 226 236M290 198C298 212 296 224 286 236" fill="none" stroke="#f04a32" stroke-width="11" stroke-linecap="round"/>
  <path d="M150 284C168 252 204 252 226 290" fill="none" stroke="#1f2658" stroke-width="20" stroke-linecap="round"/>
  <path d="M290 274L314 300L366 244" fill="none" stroke="#1f2658" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M150 322L196 330M164 354L204 350M362 322L316 330M348 354L308 350" stroke="#f04a32" stroke-width="11" stroke-linecap="round"/>
  <path d="M236 372Q256 362 276 372Q270 394 256 396Q242 394 236 372Z" fill="#1f2658" stroke="#1f2658" stroke-width="6" stroke-linejoin="round"/>
  <path d="M256 396V408M256 408Q244 420 232 412M256 408Q268 420 280 412" fill="none" stroke="#1f2658" stroke-width="8" stroke-linecap="round"/>
</g>`

// ---------- C. Titolo shonen: la "a" di anime in katakana, come il titolo di una sigla
const raggi = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2, d = 0.07 + (i % 3) * 0.022, r = 420
  const p = (t) => `${(256 + Math.cos(t) * r).toFixed(1)} ${(262 + Math.sin(t) * r).toFixed(1)}`
  const c = 96 + (i % 4) * 16
  return `M${(256 + Math.cos(a) * c).toFixed(1)} ${(262 + Math.sin(a) * c).toFixed(1)}L${p(a - d)}L${p(a + d)}Z`
}).join('')
const g = testo(F.delaJp, 'ア', 0, 0, 400)
const gx = 250 - (g.x1 + g.x2) / 2, gy = 262 - (g.y1 + g.y2) / 2
const glifo = (attr) => `<path d="${g.d}" transform="translate(${gx} ${gy})" ${attr}/>`
icone.sigla = `
<defs><clipPath id="c-cl"><rect width="512" height="512" rx="116"/></clipPath>
<linearGradient id="c-g" x1="0" y1="0" x2="0" y2="1"><stop offset=".1" stop-color="#ff9a1f"/><stop offset=".52" stop-color="#ff3b30"/><stop offset=".53" stop-color="#d3122c"/><stop offset="1" stop-color="#ff4a34"/></linearGradient></defs>
<g clip-path="url(#c-cl)">
  <rect width="512" height="512" fill="#ffd426"/>
  <path d="${raggi}" fill="#17130f"/>
  <g transform="translate(256 256) scale(.88) translate(-256 -256) rotate(-7 256 256) translate(44 0) skewX(-10)">
    <g transform="translate(10 12)">${glifo('fill="#17130f" stroke="#17130f" stroke-width="66" stroke-linejoin="round"')}</g>
    ${glifo('fill="#17130f" stroke="#17130f" stroke-width="66" stroke-linejoin="round"')}
    ${glifo('fill="#fff" stroke="#fff" stroke-width="38" stroke-linejoin="round"')}
    ${glifo('fill="url(#c-g)"')}
  </g>
  <path d="M420 48L433 87L472 100L433 113L420 152L407 113L368 100L407 87Z" fill="#fff" stroke="#17130f" stroke-width="12" stroke-linejoin="round"/>
</g>`

const svg = (vb, corpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${corpo}</svg>`
/** Identificatori distinti, perché nella tavola la stessa icona compare più volte. */
let n = 0
const unica = (s) => { n++; return s.replace(/(id="|url\(#)([abc]-\w+)/g, `$1$2-${n}`) }
const icona = (k, x = 0, y = 0, lato = 512) => `<svg x="${x}" y="${y}" width="${lato}" height="${lato}" viewBox="0 0 512 512">${unica(icone[k])}</svg>`

function marchio(k, scuro) {
  const ink = scuro ? '#fff' : { sguardo: '#160f4a', kitsune: '#1f2658', sigla: '#17130f' }[k]
  if (k === 'sguardo') {
    const a = testo(F.tondo, 'anime', 250, 112, 132), b = testo(F.tondo, 'list manager', 254, 190, 62)
    return svg(`0 0 ${Math.ceil(Math.max(a.x2, b.x2)) + 8} 220`, `${icona(k, 0, 0, 220)}<path d="${a.d}" fill="${ink}"/><path d="${b.d}" fill="${scuro ? '#ff8fb0' : '#d81f58'}"/>`)
  }
  if (k === 'kitsune') {
    const a = testo(F.pennello, 'Anime List', 250, 104, 92), b = testo(F.pennello, 'Manager', 250, 196, 92)
    return svg(`0 0 ${Math.ceil(Math.max(a.x2, b.x2)) + 8} 220`, `${icona(k, 0, 0, 220)}<path d="${a.d}" fill="${ink}"/><path d="${b.d}" fill="${scuro ? '#ff7a62' : '#cf321b'}"/>`)
  }
  const a = testo(F.dela, 'ANIME', 0, 128, 132), b = testo(F.dela, 'LIST MANAGER', 14, 196, 44)
  const largo = a.x2 + 16
  return svg(`0 0 ${Math.ceil(largo) + 300} 220`, `${icona(k, 0, 0, 220)}
    <defs><linearGradient id="t${++n}" x1="0" y1="0" x2="0" y2="1"><stop offset=".1" stop-color="#ff9a1f"/><stop offset=".52" stop-color="#ff3b30"/><stop offset=".53" stop-color="#d3122c"/><stop offset="1" stop-color="#ff4a34"/></linearGradient></defs>
    <g transform="translate(290 0) skewX(-10)"><path d="${a.d}" fill="#17130f" stroke="#17130f" stroke-width="26" stroke-linejoin="round"/><path d="${a.d}" fill="#fff" stroke="#fff" stroke-width="13" stroke-linejoin="round"/><path d="${a.d}" fill="url(#t${n})"/>
    <path d="M-4 156H${largo.toFixed(0)}V206H-4Z" fill="#ffd426"/><path d="${b.d}" fill="#17130f" transform="translate(${((largo - b.w) / 2 - b.x1).toFixed(1)} 0)"/></g>`)
}

const schede = [
  ['sguardo', 'A', 'Sguardo', "Un occhio da anime con la pupilla a forma di play."],
  ['kitsune', 'B', 'Kitsune', "Una maschera da festival che fa l'occhiolino: l'occhio è una spunta."],
  ['sigla', 'C', 'Sigla', "La «a» di anime in katakana, come il titolo di una sigla d'azione."],
]
for (const [k] of schede) {
  writeFileSync(`${out}/${k}-icona.svg`, svg('0 0 512 512', icone[k]))
  writeFileSync(`${out}/${k}-marchio-chiaro.svg`, marchio(k, false))
  writeFileSync(`${out}/${k}-marchio-scuro.svg`, marchio(k, true))
}
const piccola = (k, px) => `<span style="width:${px}px;height:${px}px">${icona(k, 0, 0, px)}</span>`
writeFileSync('tavola.html', `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:1600px;background:#eceef2;font:22px/1.4 'Segoe UI';color:#171b22;padding:40px;display:grid;gap:32px}
article{background:#fff;border-radius:24px;overflow:hidden;display:grid;grid-template-columns:400px 1fr;height:440px}
.ic{display:grid;place-items:center}.ic svg{width:300px;height:300px}
.dx{display:grid;grid-template-rows:auto 1fr;min-width:0}h2{margin:26px 0 0;font-size:30px}p{margin:2px 0 18px;color:#5b6575}
.m{display:grid;grid-template-columns:1fr 1fr}.m>div{display:flex;flex-direction:column;justify-content:center;gap:34px;padding:0 34px}
.c{background:#f5f7fa}.s{background:#14171c}.m>div>svg{width:100%;max-height:150px}
.p{display:flex;align-items:end;gap:22px}.p span{display:block;line-height:0}</style>
${schede.map(([k, l, nome, d]) => `<article><div class="ic">${icona(k)}</div><div class="dx"><div><h2>${l}. ${nome}</h2><p>${d}</p></div><div class="m">
${[false, true].map((sc) => `<div class="${sc ? 's' : 'c'}">${marchio(k, sc)}<div class="p">${[64, 40, 24, 16].map((x) => piccola(k, x)).join('')}</div></div>`).join('')}</div></div></article>`).join('')}`)

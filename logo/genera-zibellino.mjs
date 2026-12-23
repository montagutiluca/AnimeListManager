import opentype from 'opentype.js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const b = readFileSync('node_modules/@fontsource/potta-one/files/potta-one-latin-400-normal.woff')
const pennello = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))

const C = {
  ink: '#16211d', verde: '#43b86c', bruno: '#8d7f70', crema: '#ece4ca', orecchio: '#fbf6ea', naso: '#2b2a2c',
}
const specchio = (s) => `${s}<g transform="matrix(-1 0 0 1 512 0)">${s}</g>`

const TESTA = 'M256 122C196 122 144 146 118 196C94 236 78 284 84 322C92 366 158 402 220 406C238 428 274 428 292 406C354 402 420 366 428 322C434 284 418 236 394 196C368 146 316 122 256 122Z'
const ORECCHIO = 'M112 262C84 212 70 152 80 110C83 97 92 89 106 88C154 84 204 104 230 150L210 250Z'
const COLLARE = 'M256 496C212 482 178 464 160 438L144 442C132 424 128 410 128 396L110 398C94 376 86 352 88 322L256 300Z'
const CRINIERA = 'M98 350C70 338 56 310 60 280L72 286C62 258 66 226 84 200L98 226L150 260Z'
const CIUFFO = 'M200 80C234 80 260 92 275 110C272 90 280 72 290 56C314 76 328 104 318 134C312 148 302 152 296 160C300 184 284 200 254 218C232 202 212 182 212 156L198 172C196 154 204 140 212 132C202 116 202 98 200 80Z'

/** `semplice`: per le misure piccole, senza i dettagli che diventerebbero rumore. */
function animale(semplice) {
  const t = semplice ? 11 : 8
  const bordo = `stroke="${C.ink}" stroke-width="${t}" stroke-linejoin="round" stroke-linecap="round"`
  const sagoma = `${specchio(`<path d="${ORECCHIO}"/><path d="${COLLARE}"/><path d="${CRINIERA}"/>`)}<path d="${TESTA}"/><path d="${CIUFFO}"/>`
  return `
  <g fill="${C.ink}" stroke="${C.ink}" stroke-width="34" stroke-linejoin="round">${sagoma}</g>
  ${specchio(`<path d="${COLLARE}" fill="${C.verde}"/>`)}
  <path d="M256 496L228 468L234 466L204 440L214 438L180 400H332L298 438L308 440L278 466L284 468Z" fill="${C.bruno}"/>
  ${semplice ? '' : specchio(`<path d="M144 402C150 420 160 432 176 440M184 424C190 440 202 452 218 460" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>`)}
  ${specchio(`<path d="${CRINIERA}" fill="${C.bruno}"/>
  <path d="${ORECCHIO}" fill="${C.bruno}" ${bordo}/>
  <path d="M118 226C104 182 100 142 108 124C110 118 115 115 122 115C152 113 182 124 200 146L172 214Z" fill="${C.orecchio}" ${semplice ? '' : `stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"`}/>`)}
  <clipPath id="t"><path d="${TESTA}"/></clipPath>
  <g clip-path="url(#t)">
    <rect width="512" height="512" fill="${C.crema}"/>
    <path d="M428 322C434 284 418 236 394 196C404 270 380 352 292 406V440H440Z" fill="#cfc7ad"/>
    <path d="M216 120H296C300 180 300 224 298 262C300 290 318 298 320 324C324 356 320 376 308 394L292 440H220L204 394C192 376 188 356 192 324C194 298 212 290 214 262C212 224 212 180 216 120Z" fill="${C.bruno}"/>
    ${semplice ? '' : specchio(`<path d="M215 196C204 224 202 250 208 282C216 274 216 262 215 250Z" fill="#37373a"/>`)}
  </g>
  <path d="${TESTA}" fill="none" ${bordo}/>
  ${specchio(`<path d="M134 276C130 306 138 328 154 344C154 324 160 310 174 302C156 298 142 290 134 276Z" fill="${C.verde}"/>`)}
  <path d="M134 232C136 210 150 200 172 200C194 200 204 210 201 228C180 235 156 231 134 232Z" fill="${C.verde}"/>
  <path d="M378 222C376 200 362 190 340 190C318 190 308 200 311 218C332 225 356 221 378 222Z" fill="${C.verde}"/>
  <clipPath id="o"><path d="M132 256C158 250 190 252 209 262C216 278 217 292 214 304C190 308 166 304 152 292C141 283 135 270 132 256Z"/></clipPath>
  <g clip-path="url(#o)"><rect x="120" y="240" width="110" height="80" fill="#fff"/>
    <ellipse cx="181" cy="277" rx="${semplice ? 27 : 25}" ry="31" fill="${C.verde}" stroke="${C.ink}" stroke-width="5"/>
    <ellipse cx="181" cy="279" rx="${semplice ? 12 : 10}" ry="23" fill="${C.ink}"/></g>
  <ellipse cx="192" cy="267" rx="11" ry="7" fill="#fff" transform="rotate(-14 192 267)"/>
  <path d="M130 256C158 249 190 251 210 262" fill="none" stroke="${C.ink}" stroke-width="${semplice ? 17 : 13}" stroke-linecap="round"/>
  <path d="M152 292C166 304 190 308 214 304" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>
  <path d="${semplice ? 'M312 270L338 300L396 238' : 'M318 272L341 297L391 243'}" fill="none" stroke="${C.ink}" stroke-width="${semplice ? 30 : 23}" stroke-linecap="round" stroke-linejoin="round"/>
  ${semplice ? '' : `
  <path d="M235 228A21 21 0 1 0 277 228A25 25 0 0 1 235 228Z" fill="${C.verde}"/>
  <path d="M243 262A13 13 0 1 0 269 262A16 16 0 0 1 243 262Z" fill="${C.verde}"/>
  <path d="M256 288Q261 299 266 302Q260 306 256 318Q252 306 246 302Q251 299 256 288Z" fill="${C.verde}"/>
  ${specchio(`<path d="M217 346l6 5-6 5-6-5zM209 363l6 5-6 5-6-5zM228 364l6 5-6 5-6-5z" fill="${C.verde}"/>`)}`}
  <path d="M230 336Q256 323 282 336C284 350 270 361 256 363C242 361 228 350 230 336Z" fill="${C.naso}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
  ${semplice ? '' : '<path d="M240 337Q248 332 257 332" fill="none" stroke="#8a8a90" stroke-width="5" stroke-linecap="round"/>'}
  <path d="M256 363V382M202 372C212 392 240 394 256 382C272 394 300 392 310 372" fill="none" stroke="${C.ink}" stroke-width="${semplice ? 10 : 7}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${CIUFFO}" fill="${C.verde}" ${bordo}/>
  ${semplice ? '' : `<path d="M264 128C244 146 240 172 250 194M292 88C296 104 296 118 290 132" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>`}`
}

const FONDI = {
  luna: ['Notte di luna', '#12372f', '#ffd977'],
  bosco: ['Bosco', '#2c8f52', '#f3ecd4'],
  crema: ['Crema', '#f3ecd4', '#43b86c'],
}
let n = 0
/** Identificatori distinti, perché nella tavola l'icona compare più volte. */
const unica = (s) => { n++; return s.replace(/(id="|url\(#)(\w+)/g, `$1$2${n}`) }
const corpo = (fondo, semplice = false) => `
<clipPath id="q"><rect width="512" height="512" rx="116"/></clipPath>
<g clip-path="url(#q)"><rect width="512" height="512" fill="${FONDI[fondo][semplice ? 2 : 1]}"/>
<circle cx="256" cy="268" r="${semplice ? 0 : 206}" fill="${FONDI[fondo][2]}"/>
<g transform="translate(256 ${semplice ? 268 : 264}) scale(${semplice ? 1.12 : 0.9}) translate(-256 ${semplice ? -262 : -276})">${animale(semplice)}</g></g>`
const svg = (vb, c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${c}</svg>`
const icona = (fondo, lato, semplice) => `<svg width="${lato}" height="${lato}" viewBox="0 0 512 512">${unica(corpo(fondo, semplice))}</svg>`

function marchio(scuro) {
  const t = (s, y) => { const p = pennello.getPath(s, 250, y, 92); return { d: p.toPathData(1), x2: p.getBoundingBox().x2 } }
  const a = t('Anime List', 104), m = t('Manager', 196)
  return svg(`0 0 ${Math.ceil(a.x2) + 8} 220`, `${icona('luna', 220)}<path d="${a.d}" fill="${scuro ? '#fff' : '#12372f'}"/><path d="${m.d}" fill="${scuro ? '#5fd088' : '#23804a'}"/>`)
}

for (const k of Object.keys(FONDI)) writeFileSync(`${out}/zibellino-icona-${k}.svg`, svg('0 0 512 512', corpo(k)))
writeFileSync(`${out}/zibellino-icona-piccola.svg`, svg('0 0 512 512', corpo('luna', true)))
writeFileSync(`${out}/zibellino-marchio-chiaro.svg`, marchio(false))
writeFileSync(`${out}/zibellino-marchio-scuro.svg`, marchio(true))

const piccole = [64, 40, 24, 16].map((x) => icona('luna', x, x <= 40)).join('')
writeFileSync('tavola.html', `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:1600px;height:1200px;background:#eceef2;font:24px/1.4 'Segoe UI';color:#171b22;padding:40px;display:grid;grid-template-columns:700px 1fr;gap:32px}
section{background:#fff;border-radius:24px;overflow:hidden}.g{display:grid;place-items:center;align-content:center;gap:28px}
.d{display:grid;grid-template-rows:1fr 1fr 1fr;gap:32px;background:none;border-radius:0}
.m{border-radius:24px;display:flex;flex-direction:column;justify-content:center;gap:26px;padding:0 44px}.m>svg{width:620px}
.c{background:#f5f7fa}.s{background:#14171c}.p{display:flex;gap:22px;align-items:end}
.v{border-radius:24px;background:#fff;display:flex;justify-content:space-around;align-items:center;text-align:center}.v svg{display:block;margin-bottom:8px}</style>
<section class="g">${icona('luna', 600)}</section>
<section class="d"><div class="m c">${marchio(false)}<div class="p">${piccole}</div></div><div class="m s">${marchio(true)}<div class="p">${piccole}</div></div>
<div class="v">${Object.entries(FONDI).map(([k, [nome]]) => `<div>${icona(k, 220)}${nome}</div>`).join('')}</div></section>`)

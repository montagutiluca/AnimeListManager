// Nome in tracciati, una voce per lettera. Va lanciato dove sono installati opentype.js e @fontsource/potta-one.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
const [cartella, uscita] = process.argv.slice(2)
const chiedi = createRequire(cartella + '/package.json')
const opentype = chiedi('opentype.js')
const b = readFileSync(cartella + '/node_modules/@fontsource/potta-one/files/potta-one-latin-400-normal.woff')
const font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
const lettere = []
let larghezza = 0
for (const [riga, [testo, y]] of [['Anime List', 104], ['Manager', 196]].entries()) {
  font.forEachGlyph(testo, 250, y, 92, {}, (g, gx, gy, gs) => {
    const p = g.getPath(gx, gy, gs)
    const d = p.toPathData(1)
    if (!d) return
    const q = p.getBoundingBox()
    larghezza = Math.max(larghezza, q.x2)
    lettere.push({ d, riga, cx: (q.x1 + q.x2) / 2, cy: gy })
  })
}
writeFileSync(uscita, JSON.stringify({ larghezza, lettere }))
console.log(lettere.length, 'lettere, larghezza', larghezza)

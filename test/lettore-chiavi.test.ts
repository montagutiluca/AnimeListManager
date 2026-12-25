import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Il video e i comandi sono fratelli: con la stessa chiave React, cambiando episodio, lascia nella pagina il video finito e mette il nuovo sotto.
test('nel lettore il video e i comandi hanno chiavi diverse, legate all\'indirizzo', () => {
  const t = readFileSync(new URL('../web/Lettore.tsx', import.meta.url), 'utf8')
  const chiave = (nome: string) => t.match(new RegExp(`<${nome} [^\\n]*?key=\\{([^\\n]+?)\\} `))?.[1]
  const video = chiave('video'), comandi = chiave('Comandi')
  assert.match(video ?? '', /sorgente\.url/)
  assert.match(comandi ?? '', /sorgente\.url/)
  assert.notEqual(video, comandi)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
// @ts-expect-error: script in JavaScript, senza tipi.
import { salvaDati } from '../nas/backup.mjs'
import { apriDb } from '../server/db.ts'

test('il backup prende anche le modifiche ancora in sospeso, con l\'app accesa, senza toccare l\'originale', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'alm-b-'))
  const nas = join(base, 'nas'), storico = join(base, 'backup')
  mkdirSync(join(nas, 'dati', 'backup'), { recursive: true })
  mkdirSync(join(nas, 'app', 'node_modules'), { recursive: true })
  writeFileSync(join(nas, 'dati', 'accesso.json'), '{}')
  writeFileSync(join(nas, 'app', 'package.json'), '{"version":"1"}')
  const vivo = apriDb(join(nas, 'dati', 'anime.db'))
  t.after(() => { vivo.close(); rmSync(base, { recursive: true }) })
  vivo.exec("INSERT INTO amico (nome) VALUES ('Giulia')")
  assert.ok(statSync(join(nas, 'dati', 'anime.db-wal')).size > 0, 'la modifica è ancora in sospeso')
  const prima = readFileSync(join(nas, 'dati', 'anime.db'))

  const r = await salvaDati(nas, storico, new Date(2026, 11, 24, 9, 5, 7))
  assert.equal(r.cartella, join(storico, '2026-12-24_09-05-07'))
  const copia = new DatabaseSync(join(r.cartella, 'dati', 'anime.db'), { readOnly: true })
  assert.equal((copia.prepare('SELECT nome FROM amico').get() as { nome: string }).nome, 'Giulia')
  copia.close()
  assert.ok(!existsSync(join(r.cartella, 'dati', 'anime.db-wal')), 'un solo file, completo')
  assert.ok(existsSync(join(r.cartella, 'dati', 'accesso.json')) && existsSync(join(r.cartella, 'programma', 'package.json')))
  assert.ok(!existsSync(join(r.cartella, 'programma', 'node_modules')) && !existsSync(join(r.cartella, 'dati', 'backup')))
  assert.deepEqual(readFileSync(join(nas, 'dati', 'anime.db')), prima)
})

test('un database rovinato ferma tutto e non lascia un backup che sembra buono', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'alm-b-'))
  t.after(() => rmSync(base, { recursive: true }))
  mkdirSync(join(base, 'nas', 'dati'), { recursive: true })
  writeFileSync(join(base, 'nas', 'dati', 'anime.db'), 'non è un database'.repeat(500))
  await assert.rejects(salvaDati(join(base, 'nas'), join(base, 'backup'), new Date(2026, 0, 1)))
  assert.ok(!existsSync(join(base, 'backup', '2026-01-01_00-00-00')))
})

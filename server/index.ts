import './ambiente.ts'
import { mkdirSync, rmSync } from 'node:fs'
import { join, sep } from 'node:path'
import { apriAccesso } from './accesso.ts'
import { apriDb, convertiPercorsi, copiaGiornaliera, copiaPrimaDelRiordino } from './db.ts'
import { aggiornaSchede, cercaPerId, salvaMedia } from './anilist.ts'
import { creaTesti } from './tmdb.ts'
import { creaAltri } from './altri.ts'
import { aggiornaSerie } from './serie.ts'
import { cercaTitoli } from './titoli.ts'
import { creaApp } from './app.ts'
import { completaAbbinamenti, scansionaTutto } from './archivio.ts'
import { discoDiretto, leggiAltre, leggiScrivibili, RADICI_PC } from './disco.ts'
import { creaPonte } from './ponte.ts'
import { creaElenco } from './elenco.ts'
import { conUscite, creaUscite, daAvvisare } from './uscite.ts'
import { leggiLista } from './lista.ts'
import { creaRiproduzione } from './riproduzione.ts'
import { creaArchiviazione } from './archiviazione.ts'
import { creaRiordino } from './riordino.ts'
import { creaSincro } from './sincro.ts'

const radice = join(import.meta.dirname, '..')
const dati = process.env.ALM_DATI ?? join(radice, 'dati')
const porta = Number(process.env.ALM_PORTA ?? 4777)
const host = process.env.ALM_HOST ?? '127.0.0.1'
const hostAmmessi = ['localhost', '127.0.0.1', ...(process.env.ALM_HOST_AMMESSI?.split(',').map((h) => h.trim()) ?? [])]

mkdirSync(dati, { recursive: true })
const db = apriDb(join(dati, 'anime.db'))
convertiPercorsi(db, sep)

// Sul PC l'app risponde solo a chi è seduto davanti; aperta alla rete, la password è obbligatoria.
const fileAccesso = join(dati, 'accesso.json')
if (process.env.ALM_AZZERA_PASSWORD === 'si') rmSync(fileAccesso, { force: true })
const accesso = process.env.ALM_PASSWORD !== 'si' && ['127.0.0.1', 'localhost', '::1'].includes(host) ? undefined : apriAccesso(fileAccesso)

const riproduzione = creaRiproduzione(db, (visione, episodio) => archiviazione.dopoVisto(visione, episodio))
// Sul NAS i file del PC e VLC si raggiungono tramite l'aiutante.
const archivio = process.env.ALM_ARCHIVIO ?? RADICI_PC.archivio
const ponte = process.platform !== 'win32' || process.env.ALM_NAS === 'si' ? creaPonte(join(dati, 'aiutante.json')) : undefined
// Film e telefilm: si vedono e si riproducono; i nomi si cambiano solo nelle cartelle scelte dall'utente.
const altre = leggiAltre(process.env.ALM_ALTRI)
const scrivi = leggiScrivibili(process.env.ALM_ALTRI_SCRIVI, altre)
const disco = ponte?.disco(archivio, altre, scrivi) ?? discoDiretto({ locale: process.env.ALM_LOCALE ?? RADICI_PC.locale, archivio }, undefined, async (s) => riproduzione.registra(s), undefined, altre, scrivi)
const primaDiRiordinare = () => copiaPrimaDelRiordino(db, join(dati, 'backup'))
const archiviazione = creaArchiviazione(db, disco, { riordino: creaRiordino(db, disco, primaDiRiordinare) })
// Ci scrive VideoOptimizer, che conosce audio, video e lingue dei file.
const elenco = creaElenco(db, disco, join(dati, 'videooptimizer.csv'), () => scansionaTutto(db, disco))

const ORA = 3_600_000
const titoli = () => cercaTitoli(db, cercaPerId).catch((e) => console.error('Ricerca dei titoli italiani non riuscita:', e.message))
const serie = () => aggiornaSerie(db, cercaPerId).then(() => completaAbbinamenti(db)).catch((e) => console.error('Stagioni collegate non aggiornate:', e.message))
const testi = creaTesti(db)
const altri = creaAltri(db)
const uscite = creaUscite(db)
const sincro = creaSincro(db, {
  percorso: join(dati, 'anilist.json'),
  async aggiungi(ids) {
    const nuovi = new Map((await cercaPerId('id_in', ids)).map((m) => [m.id, salvaMedia(db, m)]))
    void serie().then(titoli).then(() => testi.aggiorna()).catch((e) => console.error('Testi italiani non scaricati:', e.message))
    return nuovi
  },
})
/** La notifica compare sul PC: se è spento resta in attesa, e quando torna ne arriva una sola. */
let avvisando = false
async function avvisa() {
  if (!ponte?.collegato() || avvisando) return
  const a = daAvvisare(db, conUscite(db, leggiLista(db)))
  if (!a) return
  avvisando = true
  await ponte.avvisa(a.titolo, a.testo).then(a.fatto, (e) => console.error('Notifica non mostrata:', e.message)).finally(() => { avvisando = false })
}
async function manutenzione() {
  await copiaGiornaliera(db, join(dati, 'backup')).catch((e) => console.error('Backup non riuscito:', e.message))
  await scansionaTutto(db, disco)
  await elenco.controlla(true)
  await aggiornaSchede(db, cercaPerId, 6 * ORA).catch((e) => console.error('Aggiornamento schede non riuscito:', e.message))
  await serie()
  await titoli()
  await testi.aggiorna().catch((e) => console.error('Testi italiani non aggiornati:', e.message))
  await altri.aggiorna()
}

await creaApp(db, { dist: join(radice, 'dist'), hostAmmessi, disco, ponte, testi, altri, uscite, riproduzione, archiviazione, sincro, elenco, accesso, proxy: process.env.ALM_PROXY || undefined, hostHttps: process.env.ALM_HOST_HTTPS || undefined, ospiti: process.env.ALM_OSPITI === 'si', primaDiRiordinare,
  dopoAggiunta: (id) => {
    void serie()
    return Promise.all([titoli(), testi.uno(id).catch((e) => console.error('Testi italiani non scaricati:', e.message))])
  },
}).listen({ port: porta, host })
console.log(`Anime List Manager: http://localhost:${porta}`)
void manutenzione()
setInterval(manutenzione, 6 * ORA)
void uscite.aggiorna().then(avvisa)
setInterval(() => uscite.aggiorna().then(avvisa), ORA / 4)
setInterval(avvisa, 60_000)
setInterval(() => elenco.controlla(), 60_000)
setInterval(() => archiviazione.lavora(), 30_000)
void sincro.controlla()
setInterval(() => sincro.controlla(), 60_000)
// Il contenitore si ferma con un segnale: si chiude il database in ordine.
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => { db.close(); process.exit(0) })

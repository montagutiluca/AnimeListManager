import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { leggiPercorso } from './nomi.ts'

export type DB = DatabaseSync

const SCHEMA = `
CREATE TABLE IF NOT EXISTS anime (
  id INTEGER PRIMARY KEY,
  anilist_id INTEGER NOT NULL UNIQUE,
  mal_id INTEGER,
  titolo TEXT NOT NULL,
  titolo_romaji TEXT,
  titolo_inglese TEXT,
  formato TEXT,
  stato_uscita TEXT,
  episodi INTEGER,
  anno INTEGER,
  stagione TEXT,
  copertina TEXT,
  sinossi TEXT,
  generi TEXT NOT NULL DEFAULT '[]',
  relazioni TEXT NOT NULL DEFAULT '[]',
  prossimo_ep INTEGER,
  prossimo_il INTEGER,
  aggiornato_il INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS visione (
  id INTEGER PRIMARY KEY,
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  stato TEXT NOT NULL CHECK (stato IN ('in_corso','completato','in_pausa','droppato','da_guardare')),
  episodio INTEGER NOT NULL DEFAULT 0 CHECK (episodio >= 0),
  voto INTEGER CHECK (voto BETWEEN 1 AND 10),
  note TEXT NOT NULL DEFAULT '',
  lingua TEXT,
  rewatch INTEGER NOT NULL DEFAULT 0,
  rewatch_precedenti INTEGER NOT NULL DEFAULT 0,
  iniziata_il INTEGER,
  finita_il INTEGER,
  vista_il INTEGER,
  creata_il INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS visione_anime ON visione(anime_id);
CREATE TABLE IF NOT EXISTS amico (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS visione_amico (
  visione_id INTEGER NOT NULL REFERENCES visione(id) ON DELETE CASCADE,
  amico_id INTEGER NOT NULL REFERENCES amico(id) ON DELETE CASCADE,
  PRIMARY KEY (visione_id, amico_id)
);
CREATE TABLE IF NOT EXISTS file (
  id INTEGER PRIMARY KEY,
  luogo TEXT NOT NULL CHECK (luogo IN ('locale','archivio')),
  percorso TEXT NOT NULL,
  gruppo TEXT NOT NULL,
  nome TEXT NOT NULL,
  cartella TEXT NOT NULL,
  stagione INTEGER NOT NULL,
  extra INTEGER NOT NULL,
  episodio INTEGER,
  visto_il INTEGER NOT NULL,
  UNIQUE (luogo, percorso)
);
CREATE INDEX IF NOT EXISTS file_gruppo ON file(gruppo);
-- File che il browser non sa vedere o sentire, dall'elenco di VideoOptimizer. Segue il file quando cambia nome o posto.
CREATE TABLE IF NOT EXISTS problema_web (
  file_id INTEGER PRIMARY KEY REFERENCES file(id) ON DELETE CASCADE,
  esito TEXT NOT NULL CHECK (esito IN ('chiuso','muto','forse')),
  motivo TEXT NOT NULL,
  byte INTEGER NOT NULL
);
-- Lingue trovate nelle tracce del file (vedi lingue.ts). Manca la riga se le tracce non lo dicono.
CREATE TABLE IF NOT EXISTS traccia (
  file_id INTEGER PRIMARY KEY REFERENCES file(id) ON DELETE CASCADE,
  lingue TEXT NOT NULL
);
-- Lingua dei sottotitoli indicata a mano in VideoOptimizer, quando il file non la dice: "1:ita,2:eng".
CREATE TABLE IF NOT EXISTS lingua_indicata (
  file_id INTEGER PRIMARY KEY REFERENCES file(id) ON DELETE CASCADE,
  valore TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scansione (
  luogo TEXT PRIMARY KEY,
  letta_il INTEGER,
  errore TEXT
);
-- Un gruppo di file può coprire più anime (da-a); anime_id NULL = gruppo ignorato.
CREATE TABLE IF NOT EXISTS abbinamento (
  gruppo TEXT NOT NULL,
  da INTEGER NOT NULL,
  a INTEGER NOT NULL,
  anime_id INTEGER REFERENCES anime(id) ON DELETE CASCADE,
  scarto INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (gruppo, da)
);
CREATE INDEX IF NOT EXISTS abbinamento_anime ON abbinamento(anime_id);
CREATE TABLE IF NOT EXISTS sito (
  id TEXT PRIMARY KEY,
  dominio TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS link (
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  sito TEXT NOT NULL,
  percorso TEXT NOT NULL,
  PRIMARY KEY (anime_id, sito)
);
-- titolo: trovato in automatico (NULL = non trovato); scelto: scritto a mano, ha la precedenza.
CREATE TABLE IF NOT EXISTS titolo_italiano (
  anime_id INTEGER PRIMARY KEY REFERENCES anime(id) ON DELETE CASCADE,
  titolo TEXT,
  scelto TEXT,
  cercato_il INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS impostazione (
  chiave TEXT PRIMARY KEY,
  valore TEXT NOT NULL
);
-- Abbinamento a TMDB e sinossi italiana; primo = episodio iniziale nella stagione TMDB, corretto a mano.
CREATE TABLE IF NOT EXISTS tmdb (
  anime_id INTEGER PRIMARY KEY REFERENCES anime(id) ON DELETE CASCADE,
  tipo TEXT,
  tmdb_id INTEGER,
  stagione INTEGER,
  primo INTEGER,
  manuale INTEGER NOT NULL DEFAULT 0,
  mappato_il INTEGER NOT NULL DEFAULT 0,
  scaricato_il INTEGER NOT NULL DEFAULT 0,
  completo INTEGER NOT NULL DEFAULT 0,
  sinossi TEXT,
  sinossi_scelta TEXT
);
CREATE TABLE IF NOT EXISTS episodio (
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  titolo TEXT,
  trama TEXT,
  inglese INTEGER NOT NULL DEFAULT 0,
  data TEXT,
  PRIMARY KEY (anime_id, numero)
);
-- Voci delle stesse serie che non sono nella lista.
CREATE TABLE IF NOT EXISTS collegato (
  anilist_id INTEGER PRIMARY KEY,
  titolo TEXT NOT NULL,
  romaji TEXT,
  formato TEXT,
  stato_uscita TEXT,
  episodi INTEGER,
  anno INTEGER,
  inizio TEXT,
  copertina TEXT,
  relazioni TEXT NOT NULL,
  ignorato INTEGER NOT NULL DEFAULT 0,
  aggiornato_il INTEGER NOT NULL
);
-- Registro delle rinomine: percorsi relativi alla cartella principale. Serve per annullare.
CREATE TABLE IF NOT EXISTS rinomina (
  id INTEGER PRIMARY KEY,
  lotto INTEGER NOT NULL,
  anime_id INTEGER NOT NULL,
  luogo TEXT NOT NULL,
  da TEXT NOT NULL,
  a TEXT NOT NULL,
  fatta_il INTEGER NOT NULL,
  annullata INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rinomina_anime ON rinomina(anime_id, lotto);
-- Riordini delle cartelle: i file stanno in rinomina, con lo stesso lotto. destinazioni: com'erano prima, per annullare.
CREATE TABLE IF NOT EXISTS riordino (
  lotto INTEGER PRIMARY KEY,
  cartella TEXT NOT NULL,
  fatto_il INTEGER NOT NULL,
  destinazioni TEXT NOT NULL DEFAULT '[]',
  annullato INTEGER NOT NULL DEFAULT 0
);
-- Titoli italiani degli episodi incollati dall'utente: hanno la precedenza su quelli di TMDB.
CREATE TABLE IF NOT EXISTS titolo_episodio (
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  titolo TEXT NOT NULL,
  PRIMARY KEY (anime_id, numero)
);
-- Un singolo file collegato a mano, per film e OAV tenuti nella cartella di una stagione. Vale più del suo gruppo.
CREATE TABLE IF NOT EXISTS file_singolo (
  luogo TEXT NOT NULL,
  percorso TEXT NOT NULL,
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  episodio INTEGER NOT NULL,
  PRIMARY KEY (luogo, percorso)
);
CREATE INDEX IF NOT EXISTS file_singolo_anime ON file_singolo(anime_id);
-- Serie come compaiono sui siti, con l'ID letto dalla loro pagina.
CREATE TABLE IF NOT EXISTS serie_sito (
  sito TEXT NOT NULL,
  serie TEXT NOT NULL,
  nome TEXT NOT NULL,
  dub INTEGER NOT NULL,
  anilist_id INTEGER,
  mal_id INTEGER,
  provata_il INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sito, serie)
);
CREATE TABLE IF NOT EXISTS uscita (
  sito TEXT NOT NULL,
  serie TEXT NOT NULL,
  episodio INTEGER NOT NULL,
  pagina TEXT NOT NULL,
  uscito_il INTEGER NOT NULL,
  PRIMARY KEY (sito, serie, episodio)
);
-- Episodi già segnalati con una notifica: uno solo per episodio, anche se esce su più siti.
CREATE TABLE IF NOT EXISTS avviso (
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  episodio INTEGER NOT NULL,
  dub INTEGER NOT NULL,
  il INTEGER NOT NULL,
  PRIMARY KEY (anime_id, episodio, dub)
);
-- Punto in cui si è interrotto il prossimo episodio.
CREATE TABLE IF NOT EXISTS ripresa (
  visione_id INTEGER PRIMARY KEY REFERENCES visione(id) ON DELETE CASCADE,
  episodio INTEGER NOT NULL,
  secondi INTEGER NOT NULL,
  durata INTEGER NOT NULL,
  il INTEGER NOT NULL
);
-- Dove finiscono sul NAS gli episodi visti di una serie. auto: dopo la visione in VLC.
CREATE TABLE IF NOT EXISTS destinazione (
  anime_id INTEGER PRIMARY KEY REFERENCES anime(id) ON DELETE CASCADE,
  cartella TEXT NOT NULL,
  serie TEXT NOT NULL DEFAULT '',
  etichette INTEGER NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 0
);
-- Coda e registro degli spostamenti dal PC al NAS. file: elenco JSON con percorsi e impronte, scritto prima di toccare i nomi.
CREATE TABLE IF NOT EXISTS spostamento (
  id INTEGER PRIMARY KEY,
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  visione_id INTEGER,
  episodio INTEGER NOT NULL,
  fase TEXT NOT NULL DEFAULT 'attesa' CHECK (fase IN ('attesa','cestino','fatto','riporta','elimina','annullato')),
  dal INTEGER NOT NULL,
  file TEXT NOT NULL DEFAULT '[]',
  errore TEXT,
  fermo INTEGER NOT NULL DEFAULT 0,
  fatto_il INTEGER
);
CREATE INDEX IF NOT EXISTS spostamento_anime ON spostamento(anime_id);
-- Diario: episodi da..a visti in quel momento.
CREATE TABLE IF NOT EXISTS visto (
  id INTEGER PRIMARY KEY,
  visione_id INTEGER NOT NULL REFERENCES visione(id) ON DELETE CASCADE,
  da INTEGER NOT NULL,
  a INTEGER NOT NULL,
  il INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS visto_visione ON visto(visione_id);
-- Altri video. Stagioni di una serie: gli episodi si contano di seguito, qui c'è quanti ne ha ciascuna.
-- tmdb: quanti ne risultano su TMDB; scelti: numero scritto a mano, ha la precedenza.
CREATE TABLE IF NOT EXISTS stagione_video (
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  episodi INTEGER NOT NULL,
  tmdb INTEGER,
  scelti INTEGER,
  PRIMARY KEY (anime_id, numero)
);
-- Opere trovate nelle cartelle e non ancora confermate, con l'esito della ricerca.
CREATE TABLE IF NOT EXISTS opera (
  chiave TEXT PRIMARY KEY,
  stato TEXT NOT NULL CHECK (stato IN ('cercata','dopo','ignorata')),
  dati TEXT NOT NULL DEFAULT '{}',
  il INTEGER NOT NULL
);
-- Gruppi delle cartelle degli anime che anime non sono.
CREATE TABLE IF NOT EXISTS gruppo_video (gruppo TEXT PRIMARY KEY);
-- Lega le credenziali in accesso.json a un amico: sparisce con lui e non torna se il suo numero viene riusato.
CREATE TABLE IF NOT EXISTS ospite_chiave (amico_id INTEGER PRIMARY KEY REFERENCES amico(id) ON DELETE CASCADE, chiave TEXT NOT NULL UNIQUE);
-- Liste degli ospiti: separate da "visione", così nessuna query dell'amministratore le può mischiare alle sue.
-- visione_id: la visione dell'amministratore da cui arriva un titolo "insieme".
CREATE TABLE IF NOT EXISTS ospite_visione (
  id INTEGER PRIMARY KEY,
  amico_id INTEGER NOT NULL REFERENCES amico(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  visione_id INTEGER REFERENCES visione(id) ON DELETE SET NULL,
  in_lista INTEGER NOT NULL DEFAULT 1,
  stato TEXT NOT NULL CHECK (stato IN ('in_corso','completato','in_pausa','droppato','da_guardare')),
  episodio INTEGER NOT NULL DEFAULT 0 CHECK (episodio >= 0),
  voto INTEGER CHECK (voto BETWEEN 1 AND 10),
  note TEXT NOT NULL DEFAULT '',
  iniziata_il INTEGER,
  finita_il INTEGER,
  vista_il INTEGER,
  creata_il INTEGER NOT NULL,
  UNIQUE (amico_id, anime_id)
);
CREATE INDEX IF NOT EXISTS ospite_visione_anime ON ospite_visione(anime_id);
CREATE INDEX IF NOT EXISTS ospite_visione_visione ON ospite_visione(visione_id);
CREATE TABLE IF NOT EXISTS ospite_ripresa (
  ospite_visione_id INTEGER PRIMARY KEY REFERENCES ospite_visione(id) ON DELETE CASCADE,
  episodio INTEGER NOT NULL,
  secondi INTEGER NOT NULL,
  durata INTEGER NOT NULL,
  il INTEGER NOT NULL
);
-- Speciali e riepiloghi, che non hanno un numero di episodio (vedi speciali.ts). visto_il NULL: iniziato e non finito.
CREATE TABLE IF NOT EXISTS speciale_visione (
  visione_id INTEGER NOT NULL REFERENCES visione(id) ON DELETE CASCADE,
  chiave TEXT NOT NULL,
  secondi INTEGER NOT NULL DEFAULT 0,
  durata INTEGER NOT NULL DEFAULT 0,
  visto_il INTEGER,
  il INTEGER NOT NULL,
  PRIMARY KEY (visione_id, chiave)
);
CREATE TABLE IF NOT EXISTS ospite_speciale (
  ospite_visione_id INTEGER NOT NULL REFERENCES ospite_visione(id) ON DELETE CASCADE,
  chiave TEXT NOT NULL,
  secondi INTEGER NOT NULL DEFAULT 0,
  durata INTEGER NOT NULL DEFAULT 0,
  visto_il INTEGER,
  il INTEGER NOT NULL,
  origine TEXT NOT NULL DEFAULT 'sua' CHECK (origine IN ('sua','insieme')),
  PRIMARY KEY (ospite_visione_id, chiave)
);
-- Audio, sottotitoli e velocità scelti per una serie. amico_id NULL: l'amministratore.
CREATE TABLE IF NOT EXISTS preferenza_video (
  amico_id INTEGER REFERENCES amico(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
  valore TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS preferenza_video_una ON preferenza_video(coalesce(amico_id, 0), anime_id);
-- Diario degli ospiti: visti da sé, oppure segnati dalla visione dell'amministratore.
CREATE TABLE IF NOT EXISTS ospite_visto (
  id INTEGER PRIMARY KEY,
  ospite_visione_id INTEGER NOT NULL REFERENCES ospite_visione(id) ON DELETE CASCADE,
  da INTEGER NOT NULL,
  a INTEGER NOT NULL,
  il INTEGER NOT NULL,
  origine TEXT NOT NULL CHECK (origine IN ('sua','insieme'))
);
CREATE INDEX IF NOT EXISTS ospite_visto_visione ON ospite_visto(ospite_visione_id);
-- Avanzamenti segnati dalla visione dell'amministratore, con la posizione prima e dopo: servono ad annullarli.
CREATE TABLE IF NOT EXISTS ospite_insieme (
  id INTEGER PRIMARY KEY,
  ospite_visione_id INTEGER NOT NULL REFERENCES ospite_visione(id) ON DELETE CASCADE,
  visione_id INTEGER NOT NULL REFERENCES visione(id) ON DELETE CASCADE,
  prima TEXT NOT NULL,
  dopo TEXT NOT NULL,
  il INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ospite_insieme_voce ON ospite_insieme(ospite_visione_id);
CREATE INDEX IF NOT EXISTS ospite_insieme_visione ON ospite_insieme(visione_id);
CREATE TABLE IF NOT EXISTS catalogo_nascosto (anime_id INTEGER PRIMARY KEY REFERENCES anime(id) ON DELETE CASCADE);
-- AniList: ultimo stato concordato per ogni voce, visto dall'app (mio) e da AniList (suo). mio NULL = lasciata solo su AniList.
-- Senza legame con anime: serve anche dopo un'eliminazione.
CREATE TABLE IF NOT EXISTS sincro (
  anilist_id INTEGER PRIMARY KEY,
  voce_id INTEGER,
  mio TEXT,
  suo TEXT NOT NULL,
  suo_il INTEGER NOT NULL DEFAULT 0,
  il INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sincro_registro (
  id INTEGER PRIMARY KEY,
  il INTEGER NOT NULL,
  anilist_id INTEGER NOT NULL,
  titolo TEXT NOT NULL,
  tipo TEXT NOT NULL,
  prima TEXT,
  dopo TEXT NOT NULL
);
`

// `collegamento`: tutti i file collegati, uno per uno, con l'episodio dell'anime a cui corrispondono.
// I riepiloghi ("13R") stanno a parte: non sono episodi, non contano e non si rinominano da soli.
// Un file con più episodi ("65-66") è una riga sola: `fino` è l'ultimo che contiene.
const VISTE = `
DROP VIEW IF EXISTS collegamento;
DROP VIEW IF EXISTS collegamento_tutti;
CREATE VIEW collegamento_tutti AS
  SELECT f.id AS file_id, s.anime_id, s.episodio, 0 AS da, 0 AS scarto, 1 AS singolo, f.riepilogo,
    s.episodio + COALESCE(f.fino - f.episodio, 0) AS fino
  FROM file_singolo s JOIN file f ON f.luogo = s.luogo AND f.percorso = s.percorso
  UNION ALL
  SELECT f.id, b.anime_id, COALESCE(f.episodio - b.scarto, 1), b.da, b.scarto, 0, f.riepilogo,
    COALESCE(MIN(f.fino, b.a) - b.scarto, f.episodio - b.scarto, 1)
  FROM abbinamento b JOIN file f ON f.gruppo = b.gruppo AND (f.episodio IS NULL OR f.episodio BETWEEN b.da AND b.a)
  WHERE b.anime_id IS NOT NULL AND f.percorso NOT LIKE '%.iso' AND NOT EXISTS (SELECT 1 FROM file_singolo s WHERE s.luogo = f.luogo AND s.percorso = f.percorso);
CREATE VIEW collegamento AS SELECT file_id, anime_id, episodio, da, scarto, singolo, fino FROM collegamento_tutti WHERE riepilogo = 0;
PRAGMA user_version = 15;
`

export function apriDb(percorso: string): DB {
  const db = new DatabaseSync(percorso)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA)
  // Colonne aggiunte dopo la prima versione.
  const colonne = new Set((db.prepare('PRAGMA table_info(anime)').all() as { name: string }[]).map((c) => c.name))
  if (!colonne.has('inizio')) {
    // Azzerando la data di aggiornamento, al primo giro si scaricano le date di uscita di tutti.
    db.exec('ALTER TABLE anime ADD COLUMN inizio TEXT; ALTER TABLE anime ADD COLUMN fine TEXT; UPDATE anime SET aggiornato_il = 0;')
  }
  if (!colonne.has('durata')) db.exec('ALTER TABLE anime ADD COLUMN durata INTEGER; UPDATE anime SET aggiornato_il = 0;')
  if (!(db.prepare('PRAGMA table_info(visione)').all() as { name: string }[]).some((c) => c.name === 'visto_anno')) {
    // Prima del diario si conosceva solo la data dell'ultimo episodio; le serie registrate tutte insieme non contano.
    db.exec(`ALTER TABLE visione ADD COLUMN visto_anno INTEGER;
      INSERT INTO visto (visione_id, da, a, il) SELECT id, episodio, episodio, vista_il FROM visione
      WHERE vista_il IS NOT NULL AND episodio > 0 AND NOT (iniziata_il IS finita_il AND iniziata_il IS NOT NULL AND episodio > 12);`)
  }
  if (!(db.prepare('PRAGMA table_info(episodio)').all() as { name: string }[]).some((c) => c.name === 'titolo_en')) {
    // Gli episodi si riscaricano per sapere quali titoli sono in inglese.
    db.exec('ALTER TABLE episodio ADD COLUMN titolo_en INTEGER NOT NULL DEFAULT 0; UPDATE tmdb SET scaricato_il = 0;')
  }
  const manca = (tabella: string, colonna: string) => !(db.prepare(`PRAGMA table_info(${tabella})`).all() as { name: string }[]).some((c) => c.name === colonna)
  if (manca('file', 'riepilogo')) db.exec('ALTER TABLE file ADD COLUMN riepilogo INTEGER NOT NULL DEFAULT 0;')
  if (manca('file', 'fino')) {
    db.exec('ALTER TABLE file ADD COLUMN fino INTEGER;')
    const scrivi = db.prepare('UPDATE file SET fino = ? WHERE id = ?')
    transazione(db, () => {
      for (const f of db.prepare('SELECT id, percorso FROM file').all() as { id: number; percorso: string }[]) scrivi.run(leggiPercorso(f.percorso)?.fino ?? null, f.id)
    })
  }
  if (manca('spostamento', 'comunque')) db.exec('ALTER TABLE spostamento ADD COLUMN comunque INTEGER NOT NULL DEFAULT 0;')
  // Tutto ciò che non è un anime ha un tipo diverso e un anilist_id negativo: così non finisce mai su AniList.
  if (manca('anime', 'tipo')) db.exec("ALTER TABLE anime ADD COLUMN tipo TEXT NOT NULL DEFAULT 'anime'; ALTER TABLE anime ADD COLUMN scelte TEXT NOT NULL DEFAULT '{}';")
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (user_version < 15) db.exec(VISTE)
  return db
}

/** Un database copiato da Windows usa "\\" nei percorsi: su un altro sistema si adeguano, così i collegamenti restano validi. */
export function convertiPercorsi(db: DB, separatore: string) {
  if (separatore === '\\') return
  transazione(db, () => {
    for (const [tabella, colonna] of [['file', 'percorso'], ['file_singolo', 'percorso'], ['rinomina', 'da'], ['rinomina', 'a']]) {
      db.prepare(`UPDATE ${tabella} SET ${colonna} = replace(${colonna}, '\\', ?) WHERE instr(${colonna}, '\\') > 0`).run(separatore)
    }
  })
}

export function transazione<T>(db: DB, fn: () => T): T {
  // Dentro un'altra transazione se ne fa parte: si conferma o si annulla tutto insieme.
  if (db.isTransaction) return fn()
  db.exec('BEGIN IMMEDIATE')
  try {
    const esito = fn()
    db.exec('COMMIT')
    return esito
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** Prima di spostare molti file: la lista com'era all'inizio di quel giorno. Conserva le ultime 5. */
export async function copiaPrimaDelRiordino(db: DB, cartella: string) {
  mkdirSync(cartella, { recursive: true })
  const file = join(cartella, `prima-del-riordino-${new Date().toISOString().slice(0, 10)}.db`)
  if (existsSync(file)) return
  await backup(db, file)
  const copie = readdirSync(cartella).filter((f) => /^prima-del-riordino-\d{4}-\d\d-\d\d\.db$/.test(f)).sort()
  for (const vecchia of copie.slice(0, -5)) rmSync(join(cartella, vecchia))
}

/** Una copia per giorno, aggiornata a ogni passaggio; conserva le ultime 14. */
export async function copiaGiornaliera(db: DB, cartella: string) {
  mkdirSync(cartella, { recursive: true })
  const file = join(cartella, `anime-${new Date().toISOString().slice(0, 10)}.db`)
  await backup(db, file)
  const copie = readdirSync(cartella).filter((f) => /^anime-\d{4}-\d\d-\d\d\.db$/.test(f)).sort()
  for (const vecchia of copie.slice(0, -14)) rmSync(join(cartella, vecchia))
}

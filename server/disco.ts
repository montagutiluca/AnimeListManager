import './ambiente.ts'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rmdir } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { ErroreDati } from './errori.ts'
import { cestina, cestinoDiWindows, concludi, copia, elimina, type Cestino, type Copia } from './trasferimento.ts'
import { preparaVlc, seguiVlc, type Segnala, type Segui } from './vlc.ts'

export type Luogo = 'locale' | 'archivio'
export type Radici = Record<Luogo, string>

/** Cartelle come le vede il PC. */
export const RADICI_PC: Radici = { locale: process.env.ALM_PC_LOCALE ?? 'D:\\Video', archivio: process.env.ALM_PC_ARCHIVIO ?? '\\\\NAS\\Anime' }

/**
 * Cartelle in più: film e telefilm. In sola lettura, tranne quelle elencate in ALM_ALTRI_SCRIVI, dove i file si possono solo rinominare. I loro percorsi cominciano con "@Nome", che nelle cartelle normali non può esserci.
 * Formato: "Film=/film,Telefilm=/telefilm".
 */
export const leggiAltre = (testo = ''): Record<string, string> => Object.fromEntries(testo.split(',').map((v) => v.split('=').map((p) => p.trim())).filter((v) => v.length === 2 && NOME.test(v[0]) && v[1]))
const NOME = /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u
/** Quali cartelle in più si possono modificare: "Film,Telefilm". */
export const leggiScrivibili = (testo = '', altre: Record<string, string>): string[] => testo.split(',').map((n) => n.trim()).filter((n) => Object.hasOwn(altre, n))
/** "@Film/Azione/Hook.mkv" -> "Film". */
export const nomeAltra = (percorso: string) => percorso.slice(1).split(/[\\/]/)[0]
/** Il file sta in una delle cartelle in più. */
export const inLettura = (percorso: string) => percorso.startsWith('@')

/** Tutto ciò che l'app fa con i file. I percorsi sono relativi alla cartella principale del luogo. */
export interface Disco {
  /** Cartelle principali viste dal PC: per mostrarle e per i limiti di lunghezza di Windows. */
  percorsi: Radici
  /** Nomi delle cartelle in più. */
  altre: string[]
  /** Quelle, tra le cartelle in più, in cui si possono rinominare i file. */
  scrivibili: string[]
  /** Percorso intero, se questo programma può leggere il file da sé; null se sta su un altro computer. */
  diretto(l: Luogo, percorso: string): string | null
  leggi(l: Luogo, altra?: string): Promise<string[]>
  cartella(l: Luogo, percorso: string): Promise<string[]>
  /** Rinomina, creando la cartella d'arrivo se manca. */
  sposta(l: Luogo, da: string, a: string): Promise<void>
  /** Toglie una cartella dell'archivio solo se è rimasta vuota. */
  togliVuota?(percorso: string): Promise<void>
  /** Con `segui` legge la posizione del video. Risponde se lo sta davvero facendo. */
  apri(l: Luogo, percorso: string, come: 'video' | 'cartella', segui?: Segui): Promise<boolean>
  /** Copia verso l'altro luogo, con un nome provvisorio che `concludi` controlla e rende definitivo. */
  copia(l: Luogo, da: string, verso: Luogo, a: string): Promise<Copia>
  concludi(l: Luogo, a: string, impronta: string): Promise<void>
  /** Cestino di Windows: solo per i file del PC. */
  cestina(percorso: string, c: Pick<Copia, 'byte' | 'modificato'>): Promise<void>
  /** Toglie dal NAS una copia già riportata sul PC. */
  elimina(percorso: string, impronta: string): Promise<void>
}

export type Avvia = (programma: string, argomenti: string[]) => void
const avviaDavvero: Avvia = (programma, argomenti) => {
  spawn(programma, argomenti, { detached: true, stdio: 'ignore', windowsVerbatimArguments: programma === 'explorer.exe' })
    .on('error', (e) => console.error(`${programma}:`, e.message)).unref()
}

const VLC = [process.env.ALM_VLC, 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', 'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe']

async function elenca(radice: string): Promise<string[]> {
  const file: string[] = []
  let livello = ['']
  while (livello.length) {
    const prossimo: string[] = []
    // A blocchi, per non aprire centinaia di richieste insieme verso il NAS.
    for (let i = 0; i < livello.length; i += 16) {
      await Promise.all(livello.slice(i, i + 16).map(async (c) => {
        for (const v of await readdir(join(radice, c), { withFileTypes: true })) {
          if (/^[@$.]/.test(v.name)) continue
          if (v.isDirectory()) prossimo.push(join(c, v.name))
          else if (v.isFile()) file.push(join(c, v.name))
        }
      }))
    }
    livello = prossimo
  }
  return file.sort()
}

/** File raggiungibili da questo computer. */
export function discoDiretto(radici: Radici, avvia: Avvia = avviaDavvero, segnala?: Segnala, cestino: Cestino = cestinoDiWindows, altre: Record<string, string> = {}, scrivi: string[] = []): Disco {
  /** Percorso vero. Una cartella in più non indicata si cerca accanto a quella degli anime: è ciò che fa l'aiutante sul PC. */
  const radice = (l: Luogo, p: string) => {
    if (!inLettura(p)) return radici[l]
    const nome = p.slice(1).split(/[\\/]/)[0]
    if (l !== 'archivio' || !NOME.test(nome)) throw new ErroreDati('Cartella non valida', 400)
    return altre[nome] ?? radici.archivio.replace(/[^\\/]+[\\/]*$/, nome)
  }
  const intero = (l: Luogo, p: string) => join(radice(l, p), inLettura(p) ? p.split(/[\\/]/).slice(1).join(sep) : p)
  /** Nelle cartelle in più scelte dall'utente si rinomina, ma sempre dentro la stessa. */
  const rinominabili = (l: Luogo, ...percorsi: string[]) => {
    if (!percorsi.some(inLettura)) return
    const nomi = new Set(percorsi.map((p) => (inLettura(p) ? nomeAltra(p) : '')))
    if (l !== 'archivio' || nomi.size !== 1 || !scrivi.includes([...nomi][0])) scrivibili(...percorsi)
    if (percorsi.some((p) => { const pezzi = p.split(/[\\/]/); return pezzi.length < 2 || pezzi.some((x) => !x || x === '.' || x === '..') })) throw new ErroreDati('Cartella non valida', 400)
  }
  /** Unico controllo per tutto il resto che modifica i file. */
  const scrivibili = (...percorsi: string[]) => { if (percorsi.some(inLettura)) throw new ErroreDati('Film e telefilm sono in sola lettura: l\'app non li rinomina e non li sposta', 403) }
  const pronto = (l: Luogo) => { if (!existsSync(radici[l])) throw new ErroreDati(`${radici[l]} non è raggiungibile`, 503) }
  const presente = (l: Luogo, p: string) => {
    if (existsSync(intero(l, p))) return
    throw new ErroreDati(existsSync(radice(l, p)) ? `Il file "${basename(p)}" non c'è più, oppure ha cambiato nome: rileggi le cartelle` : `${radice(l, p)} non è raggiungibile`, 404)
  }
  return {
    percorsi: radici,
    altre: Object.keys(altre),
    scrivibili: scrivi,
    diretto: intero,
    leggi: async (l, altra) => (altra ? (await elenca(intero(l, `@${altra}`))).map((p) => join(`@${altra}`, p)) : elenca(radici[l])),
    cartella: (l, p) => readdir(intero(l, p)).catch(() => []),
    async sposta(l, da, a) {
      rinominabili(l, da, a)
      presente(l, da)
      // Su Windows rename() sostituirebbe in silenzio un file esistente.
      if (da.toLowerCase() !== a.toLowerCase() && existsSync(intero(l, a))) throw new ErroreDati(`Esiste già un file chiamato "${basename(a)}"`, 409)
      if (dirname(da) !== dirname(a)) await mkdir(dirname(intero(l, a)), { recursive: true })
      await rename(intero(l, da), intero(l, a))
    },
    async togliVuota(p) { rinominabili('archivio', p); if (p && p !== '.') await rmdir(intero('archivio', p)).catch(() => {}) },
    async apri(l, p, come, segui) {
      presente(l, p)
      const file = intero(l, p)
      if (come === 'cartella') {
        avvia('explorer.exe', [`/select,"${file}"`])
        return false
      }
      const vlc = VLC.find((p) => p && existsSync(p))
      if (!vlc) throw new ErroreDati('VLC non trovato. Indica dove si trova con la variabile ALM_VLC', 500)
      if (!segui || !segnala) {
        avvia(vlc, [file])
        return false
      }
      const { porta, parola, argomenti } = await preparaVlc(file, segui.inizio)
      avvia(vlc, argomenti)
      void seguiVlc({ porta, parola, nome: basename(p), segui, segnala })
      return true
    },
    async copia(l, da, verso, a) {
      scrivibili(da, a)
      pronto(l)
      pronto(verso)
      presente(l, da)
      return copia(join(radici[l], da), join(radici[verso], a), l === 'locale')
    },
    async concludi(l, a, impronta) { scrivibili(a); pronto(l); await concludi(join(radici[l], a), impronta) },
    async cestina(p, c) { scrivibili(p); pronto('locale'); await cestina(join(radici.locale, p), c, cestino) },
    async elimina(p, impronta) { scrivibili(p); pronto('archivio'); await elimina(join(radici.archivio, p), impronta) },
  }
}

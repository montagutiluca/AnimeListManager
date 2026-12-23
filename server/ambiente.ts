import { existsSync } from 'node:fs'
import { join } from 'node:path'

/* Impostazioni di questa installazione, fuori dal codice: vedi .env.example. Le variabili già presenti hanno la precedenza. */
const file = join(import.meta.dirname, '..', '.env')
if (existsSync(file)) process.loadEnvFile(file)

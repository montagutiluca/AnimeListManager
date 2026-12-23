export class ErroreDati extends Error {
  codice: number
  constructor(messaggio: string, codice = 400) {
    super(messaggio)
    this.codice = codice
  }
}

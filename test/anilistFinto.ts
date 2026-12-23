/** AniList in memoria: risponde come il servizio vero alle sole richieste usate dalla sincronizzazione. */
export interface VoceFinta { id: number; mediaId: number; status: string; progress: number; repeat: number; score: number; private: boolean; updatedAt: number }

export function anilistFinto(gettone: string, titoli: Record<number, string> = {}, perPagina = 500) {
  const voci = new Map<number, VoceFinta>()
  const f = {
    voci, scritture: [] as Record<string, unknown>[], guasto: null as null | { status: number; message: string; dopo: number }, utente: 7, rifiuta: new Set<number>(), ora: 1000, vecchia: null as null | VoceFinta[],
    metti(mediaId: number, v: Partial<VoceFinta>) {
      const p = voci.get(mediaId)
      voci.set(mediaId, { id: 9000 + mediaId, mediaId, status: 'PLANNING', progress: 0, repeat: 0, score: 0, private: false, ...p, ...v, updatedAt: ++f.ora })
    },
    chiama: (async (_url: unknown, o: { headers: Record<string, string>; body: string }) => {
      const risposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'x-ratelimit-limit': '30' } })
      const sbaglio = (status: number, message: string, altro = {}) => risposta(status, { data: null, errors: [{ message, status, ...altro }] })
      if (o.headers.Authorization !== `Bearer ${gettone}`) return sbaglio(400, 'Invalid token')
      if (f.guasto && f.guasto.dopo-- <= 0) return sbaglio(f.guasto.status, f.guasto.message)
      const { query, variables: v } = JSON.parse(o.body) as { query: string; variables: Record<string, never> }
      const conTitolo = (x: VoceFinta) => ({ ...x, media: { title: { romaji: titoli[x.mediaId] ?? null, english: null } } })
      if (query.includes('Viewer')) return risposta(200, { data: { Viewer: { id: f.utente, name: 'prova' } } })
      if (query.includes('MediaListCollection')) {
        const tutte = f.vecchia ?? [...voci.values()], da = (Number(v.c) - 1) * perPagina
        return risposta(200, { data: { MediaListCollection: { hasNextChunk: da + perPagina < tutte.length, lists: [{ entries: tutte.slice(da, da + perPagina).map(conTitolo) }] } } })
      }
      f.scritture.push(v)
      if (query.includes('UpdateMediaListEntries')) {
        for (const x of voci.values()) if ((v.ids as number[]).includes(x.id)) x.private = v.p
        return risposta(200, { data: { UpdateMediaListEntries: [] } })
      }
      if (query.includes('DeleteMediaListEntry')) {
        for (const x of voci.values()) if (x.id === v.id) voci.delete(x.mediaId)
        return risposta(200, { data: { DeleteMediaListEntry: { deleted: true } } })
      }
      if (f.rifiuta.has(v.mediaId)) return sbaglio(400, 'validation', { validation: { mediaId: ['The selected media id is invalid.'] } })
      const { mediaId, scoreRaw, ...resto } = v as Record<string, never>
      f.metti(mediaId, { ...resto, ...(scoreRaw === undefined ? {} : { score: scoreRaw }) })
      return risposta(200, { data: { SaveMediaListEntry: voci.get(mediaId) } })
    }) as unknown as typeof fetch,
  }
  return f
}

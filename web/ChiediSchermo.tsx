import { Finestra } from './Pannelli.tsx'
import type { Schermo } from './schermo.ts'

/** Si chiede una volta sola per ogni computer: l'app non può sapere se è quello di casa. */
export function ChiediSchermo({ pc, scegli, chiudi }: { pc: string | null; scegli: (s: Schermo) => void; chiudi: () => void }) {
  return (
    <Finestra titolo="Dove vuoi guardare i video?" chiudi={chiudi}>
      <p>Te lo chiedo una volta sola per questo computer. Puoi cambiare idea dalle Impostazioni.</p>
      <div className="scelte-schermo">
        <button onClick={() => scegli('qui')}><strong>Qui, nel browser</strong><small>Per il portatile, anche fuori casa. Si vedono i file sul NAS.</small></button>
        <button onClick={() => scegli('vlc')}><strong>In VLC su {pc ?? 'PC di casa'}</strong><small>Se stai usando il PC di casa. Si vedono anche i file che stanno solo sul PC.</small></button>
      </div>
    </Finestra>
  )
}

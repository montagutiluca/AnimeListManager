import { Finestra } from './Pannelli.tsx'
import type { Schermo } from './schermo.ts'

/** Si chiede una volta sola per ogni computer: l'app non può sapere se è quello di casa. */
export function ChiediSchermo({ pc, scegli, chiudi }: { pc: string | null; scegli: (s: Schermo) => void; chiudi: () => void }) {
  return (
    <Finestra titolo="Dove apro VLC?" chiudi={chiudi}>
      <p>Te lo chiedo una volta sola per questo computer. Puoi cambiare idea dalle Impostazioni.</p>
      <div className="scelte-schermo">
        <button onClick={() => scegli('vlc')}><strong>Su {pc ?? 'PC di casa'}</strong><small>Se stai usando il PC di casa. Apre anche i file che stanno solo sul PC.</small></button>
        <button onClick={() => scegli('qui')}><strong>Su questo computer</strong><small>Per il portatile, anche fuori casa. Si scarica un piccolo file che apre il video in VLC. Solo file sul NAS.</small></button>
      </div>
    </Finestra>
  )
}

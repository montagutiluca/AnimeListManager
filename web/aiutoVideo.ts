/** Chrome ed Edge leggono l'HEVC solo con la scheda video: se manca, o è disattivata, si sente l'audio e lo schermo resta nero. */
export const leggeHevc = () => document.createElement('video').canPlayType('video/mp4; codecs="hvc1.2.4.L93.B0"') !== ''

export function senzaImmagini({ hevc, telefono, vlc }: { hevc: boolean; telefono: boolean; vlc: boolean }) {
  const inVlc = vlc ? ' Oppure aprilo in VLC.' : ''
  const altrove = vlc ? ' Aprilo in VLC.' : ' Prova da un altro dispositivo.'
  if (hevc) return `Questo browser non riesce a mostrare le immagini del video.${altrove}`
  if (telefono) return `Questo telefono non mostra le immagini dei video HEVC.${altrove}`
  return 'Questo browser non mostra le immagini dei video HEVC. In Chrome o Edge apri Impostazioni, poi Sistema, attiva l\'accelerazione grafica e riavvia il browser. '
    + `Edge può chiedere anche "Estensioni video HEVC", dal Microsoft Store. Se non basta, la scheda video non li legge: prova da un altro dispositivo.${inVlc}`
}

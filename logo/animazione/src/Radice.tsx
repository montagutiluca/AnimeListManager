import { Composition } from 'remotion'
import { Logo } from './Logo'
import T from './tempi.json'

const fps = 60
export const Radice = () => (
  <Composition id="Logo" component={Logo} fps={fps} durationInFrames={Math.round(T.fine * fps)} width={1920} height={1080} />
)

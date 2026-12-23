import { Easing } from 'remotion'

export const theme = {
  colors: {
    fondo: '#0b211b', notte: '#12372f', luna: '#ffd977', crema: '#f3ecd4', verdeChiaro: '#5fd088',
    ink: '#16211d', verde: '#43b86c', bruno: '#8d7f70', muso: '#ece4ca', ombra: '#cfc7ad', orecchio: '#fbf6ea', naso: '#2b2a2c',
  },
  ease: {
    out: Easing.bezier(0.16, 1, 0.3, 1),
    inOut: Easing.bezier(0.83, 0, 0.17, 1),
    in: Easing.bezier(0.7, 0, 0.84, 0),
  },
  spring: {
    snappy: { damping: 14, stiffness: 160, mass: 0.6 },
    smooth: { damping: 20, stiffness: 90, mass: 1 },
    bouncy: { damping: 11, stiffness: 170, mass: 0.7 },
  },
} as const

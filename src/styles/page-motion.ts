/** Shared by UnoCSS and the lifecycle controller; milliseconds are kept in one place. */
export const pageMotion = {
  first: { enter: 450, layer: 480, stagger: 50, exit: 300, blur: 16, distance: 12, scale: 0.98, layerBlur: 12, layerDistance: 16, layerScale: 0.97 },
  repeat: { enter: 220, layer: 240, stagger: 20, exit: 160, blur: 5, distance: 4, scale: 0.995, layerBlur: 4, layerDistance: 6, layerScale: 0.99 },
} as const

export function pageMotionVariables(mode: keyof typeof pageMotion) {
  const motion = pageMotion[mode]
  return {
    '--ctxa-focus-enter': `${motion.enter}ms`,
    '--ctxa-focus-layer': `${motion.layer}ms`,
    '--ctxa-focus-stagger': `${motion.stagger}ms`,
    '--ctxa-focus-exit': `${motion.exit}ms`,
    '--ctxa-focus-blur': `${motion.blur}px`,
    '--ctxa-focus-distance': `${motion.distance}px`,
    '--ctxa-focus-scale': String(motion.scale),
    '--ctxa-focus-layer-blur': `${motion.layerBlur}px`,
    '--ctxa-focus-layer-distance': `${motion.layerDistance}px`,
    '--ctxa-focus-layer-scale': String(motion.layerScale),
    '--ctxa-focus-layer-name': 'none',
  }
}

export const pageMotionKeyframes = `
@keyframes ctxa-focus-enter {
  from { opacity: 0; filter: blur(var(--ctxa-focus-blur)); transform: translateY(var(--ctxa-focus-distance)) scale(var(--ctxa-focus-scale)); }
  to { opacity: 1; filter: blur(0px); transform: translateY(0) scale(1); }
}
@keyframes ctxa-focus-exit {
  from { opacity: 1; filter: blur(0px); transform: scale(1); }
  to { opacity: 0; filter: blur(var(--ctxa-focus-blur)); transform: scale(var(--ctxa-focus-scale)); }
}
@keyframes ctxa-focus-layer {
  from { opacity: 0; filter: blur(var(--ctxa-focus-layer-blur)); transform: translateY(var(--ctxa-focus-layer-distance)) scale(var(--ctxa-focus-layer-scale)); }
  to { opacity: 1; filter: blur(0px); transform: translateY(0) scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .ctxa-page-motion, .ctxa-motion-layer {
    animation: none !important;
    opacity: 1 !important;
    filter: none !important;
    transform: none !important;
  }
}
`

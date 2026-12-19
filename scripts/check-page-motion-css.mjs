/** Evaluate the normal-flow opacity cascade; animation frames and media overrides are separate. */
export function pageMotionOpacity(css, classes) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const active = new Set(classes)
  let cursor = 0
  let winner
  while (cursor < source.length) {
    const opening = source.indexOf('{', cursor)
    if (opening === -1)
      break
    const selector = source.slice(cursor, opening).trim()
    let closing = opening + 1
    let depth = 1
    while (closing < source.length && depth) {
      if (source[closing] === '{')
        depth++
      else if (source[closing] === '}')
        depth--
      closing++
    }
    const body = source.slice(opening + 1, closing - 1)
    cursor = closing
    if (selector.startsWith('@'))
      continue
    for (const candidate of selector.split(',')) {
      const simple = candidate.trim()
      if (!/^(?:\.[\w-]+)+$/.test(simple))
        continue
      const required = simple.slice(1).split('.')
      if (!required.every(name => active.has(name)))
        continue
      for (const declaration of body.split(';')) {
        const match = declaration.trim().match(/^opacity\s*:\s*([\d.]+)\s*(!important)?$/)
        if (!match)
          continue
        const priority = (match[2] ? 1000 : 0) + required.length
        if (!winner || priority >= winner.priority)
          winner = { priority, value: Number(match[1]) }
      }
    }
  }
  return winner?.value
}

export function assertPageMotionVisibility(css) {
  for (const repeat of [[], ['ctxa-motion-repeat']]) {
    const classes = ['ctxa-page-motion', ...repeat]
    if (pageMotionOpacity(css, classes) !== 0)
      throw new Error('Prepared primary pages must remain concealed before entry')
    if (pageMotionOpacity(css, [...classes, 'ctxa-motion-idle']) !== 1)
      throw new Error('Primary pages become transparent after entry: idle opacity must override the prepared base, including merged image opacity utilities')
  }
}

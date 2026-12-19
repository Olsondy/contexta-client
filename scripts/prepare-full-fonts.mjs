import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { env } from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const projectRoot = fileURLToPath(new URL('../', import.meta.url))
// Font masters are not in this repository. FONT_SOURCE_DIR (default `.local/fonts/`) must hold the
// licensed Tsanger YuYang W01–W05 TTF files and the official Satoshi WOFF2/WOFF files.
const fontSourceDir = pathToFileURL(`${resolve(projectRoot, env.FONT_SOURCE_DIR?.trim() || '.local/fonts')}/`)
const tsangerSourceDir = fontSourceDir
const satoshiSourceDir = fontSourceDir
const outputDir = new URL('../.local/fonts/full/', import.meta.url)
const manifestUrl = new URL('./manifest.json', outputDir)
const pyftsubset = env.PYFTSUBSET ?? 'pyftsubset'
const tsangerFaces = [
  { id: 'W01', weight: 300 },
  { id: 'W02', weight: 400 },
  { id: 'W03', weight: 500 },
  { id: 'W04', weight: 600 },
  { id: 'W05', weight: 700 },
]
const satoshiWeights = [300, 400, 500, 700, 900]
const packagedFaces = [
  { family: 'Jaldi', packageName: 'jaldi', packageVersion: '5.3.0', filename: 'jaldi-latin-400-normal', weight: 400 },
  { family: 'Jaldi', packageName: 'jaldi', packageVersion: '5.3.0', filename: 'jaldi-latin-700-normal', weight: 700 },
]
const managedLatinOutputUrls = [
  'jaldi-latin-ext-400-normal.woff2',
  'jaldi-latin-ext-400-normal.woff',
  'jaldi-latin-ext-700-normal.woff2',
  'jaldi-latin-ext-700-normal.woff',
  'andika-latin-700-normal.woff2',
  'andika-latin-700-normal.woff',
].map(filename => new URL(filename, outputDir))

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function projectPath(url) {
  return relative(projectRoot, fileURLToPath(url)).replaceAll('\\', '/')
}

async function removeIfPresent(fileUrl) {
  try {
    await unlink(fileUrl)
  }
  catch (error) {
    if (error.code !== 'ENOENT')
      throw error
  }
}

async function generateTsangerFace(face) {
  const sourceUrl = new URL(`./仓耳渔阳体${face.id}.ttf`, tsangerSourceDir)
  const sourcePath = fileURLToPath(sourceUrl)
  const sourceBuffer = await readFile(sourceUrl)
  const files = []

  for (const format of ['woff2', 'woff']) {
    const outputUrl = new URL(`./tsanger-yuyang-${face.id}-${face.weight}.${format}`, outputDir)
    const outputPath = fileURLToPath(outputUrl)

    await execFileAsync(pyftsubset, [
      sourcePath,
      `--output-file=${outputPath}`,
      `--flavor=${format}`,
      '--unicodes=*',
      '--layout-features=*',
      '--name-IDs=*',
    ])

    const outputBuffer = await readFile(outputUrl)
    files.push({
      format,
      file: projectPath(outputUrl),
      bytes: (await stat(outputUrl)).size,
      sha256: sha256(outputBuffer),
    })
  }

  return {
    source: fileURLToPath(sourceUrl).split(/[\\/]/).pop(),
    sourceBytes: sourceBuffer.length,
    sourceSha256: sha256(sourceBuffer),
    weight: face.weight,
    files,
  }
}

async function copySatoshiFaces() {
  const faces = []

  for (const weight of satoshiWeights) {
    const files = []

    for (const format of ['woff2', 'woff']) {
      const sourceUrl = new URL(`./satoshi-latin-${weight}-normal.${format}`, satoshiSourceDir)
      const outputUrl = new URL(`./satoshi-latin-${weight}-normal.${format}`, outputDir)

      await copyFile(sourceUrl, outputUrl)

      const outputBuffer = await readFile(outputUrl)
      files.push({
        format,
        file: projectPath(outputUrl),
        bytes: (await stat(outputUrl)).size,
        sha256: sha256(outputBuffer),
      })
    }

    faces.push({
      family: 'Satoshi',
      source: 'official Fontshare distribution (unmodified)',
      weight,
      files,
    })
  }

  return faces
}

async function copyPackagedFace(face) {
  const files = []

  for (const format of ['woff2', 'woff']) {
    const sourceUrl = new URL(`../node_modules/@fontsource/${face.packageName}/files/${face.filename}.${format}`, import.meta.url)
    const outputUrl = new URL(`./${face.filename}.${format}`, outputDir)

    await copyFile(sourceUrl, outputUrl)

    const outputBuffer = await readFile(outputUrl)
    files.push({
      format,
      file: projectPath(outputUrl),
      bytes: (await stat(outputUrl)).size,
      sha256: sha256(outputBuffer),
    })
  }

  return {
    family: face.family,
    sourcePackage: `@fontsource/${face.packageName}@${face.packageVersion}`,
    source: `node_modules/@fontsource/${face.packageName}/files/${face.filename}.{woff2,woff}`,
    weight: face.weight,
    files,
  }
}

await mkdir(outputDir, { recursive: true })
await Promise.all(managedLatinOutputUrls.map(removeIfPresent))

const generatedAt = new Date().toISOString()
const generatedTsangerFaces = []
const copiedPackagedFaces = []

for (const face of tsangerFaces)
  generatedTsangerFaces.push(await generateTsangerFace(face))

const copiedSatoshiFaces = await copySatoshiFaces()

for (const face of packagedFaces)
  copiedPackagedFaces.push(await copyPackagedFace(face))

await writeFile(manifestUrl, `${JSON.stringify({
  generatedAt,
  purpose: 'controlled object-storage upload sources for H5 @font-face and wx.loadFontFace',
  families: [
    {
      family: 'Satoshi',
      source: 'Fontshare / Indian Type Foundry',
      licenseUrl: 'https://www.fontshare.com/licenses/itf-ffl',
      distribution: 'permitted under ITF FFL 2.0: self-hosting on own servers/CDN and app embedding; official unmodified files only',
      faces: copiedSatoshiFaces,
    },
    {
      family: 'Jaldi',
      sourcePackage: '@fontsource/jaldi@5.3.0',
      faces: copiedPackagedFaces.filter(face => face.family === 'Jaldi'),
    },
    {
      family: 'Tsanger YuYang',
      coverage: 'complete source glyph coverage; not copy-scanned page subsets',
      tool: 'FontTools pyftsubset',
      faces: generatedTsangerFaces,
    },
  ],
}, null, 2)}\n`)

console.log(`Prepared ${generatedTsangerFaces.length + copiedSatoshiFaces.length + copiedPackagedFaces.length} object-storage font faces in ${projectPath(outputDir)}`)

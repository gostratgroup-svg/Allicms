export type RgbColour = { red: number; green: number; blue: number }

export type LogoAnalysis = {
  width: number
  height: number
  shape: 'square' | 'landscape' | 'other'
  idealDimensions: boolean
  supportedSize: boolean
  hasTransparency: boolean
}

export type BrandPalette = {
  primary: string
  secondary: string
  accent: string
  analysis?: LogoAnalysis
}

const DARK_INK = '#151233'

export function colourToHex({ red, green, blue }: RgbColour) {
  return `#${[red, green, blue].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

function colourDistance(first: RgbColour, second: RgbColour) {
  return Math.sqrt(
    ((first.red - second.red) ** 2)
    + ((first.green - second.green) ** 2)
    + ((first.blue - second.blue) ** 2),
  )
}

function mixWithWhite(colour: RgbColour, whiteRatio: number): RgbColour {
  return {
    red: colour.red + ((255 - colour.red) * whiteRatio),
    green: colour.green + ((255 - colour.green) * whiteRatio),
    blue: colour.blue + ((255 - colour.blue) * whiteRatio),
  }
}

function channelLuminance(channel: number) {
  const value = channel / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(colour: RgbColour) {
  return (0.2126 * channelLuminance(colour.red)) + (0.7152 * channelLuminance(colour.green)) + (0.0722 * channelLuminance(colour.blue))
}

function contrastRatio(first: RgbColour, second: RgbColour) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second))
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second))
  return (lighter + 0.05) / (darker + 0.05)
}

function parseHex(value: string): RgbColour {
  return {
    red: Number.parseInt(value.slice(1, 3), 16),
    green: Number.parseInt(value.slice(3, 5), 16),
    blue: Number.parseInt(value.slice(5, 7), 16),
  }
}

function createFallbackAccent(primary: RgbColour): RgbColour {
  const hueShift = {
    red: Math.min(255, primary.blue + 40),
    green: Math.min(255, primary.red + 20),
    blue: Math.min(255, primary.green + 10),
  }
  if (colourDistance(primary, hueShift) >= 72) return hueShift
  const average = (primary.red + primary.green + primary.blue) / 3
  const brightenBy = average < 135 ? 78 : -78
  return {
    red: primary.red + brightenBy,
    green: primary.green + brightenBy,
    blue: primary.blue + brightenBy,
  }
}

function readableSecondary(primary: RgbColour) {
  const ink = parseHex(DARK_INK)
  for (const ratio of [0.9, 0.92, 0.94, 0.96]) {
    const tint = mixWithWhite(primary, ratio)
    if (contrastRatio(tint, ink) >= 4.5) return tint
  }
  return mixWithWhite(primary, 0.96)
}

function isNearWhite(colour: RgbColour) {
  const brightness = (colour.red * 0.299) + (colour.green * 0.587) + (colour.blue * 0.114)
  return brightness > 242 || (colour.red > 238 && colour.green > 238 && colour.blue > 238)
}

function isNearBlack(colour: RgbColour) {
  const brightness = (colour.red * 0.299) + (colour.green * 0.587) + (colour.blue * 0.114)
  return brightness < 18 || (colour.red < 22 && colour.green < 22 && colour.blue < 22)
}

function saturationOf(colour: RgbColour) {
  const maximum = Math.max(colour.red, colour.green, colour.blue)
  const minimum = Math.min(colour.red, colour.green, colour.blue)
  return maximum === 0 ? 0 : (maximum - minimum) / maximum
}

export function pickBrandPaletteFromPixels(pixels: ArrayLike<number>): BrandPalette {
  let hasTransparency = false
  const colourCounts = new Map<string, { colour: RgbColour; count: number; score: number }>()

  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 255
    if (alpha < 250) hasTransparency = true
    if (alpha < 140) continue

    const raw = { red: pixels[index] ?? 0, green: pixels[index + 1] ?? 0, blue: pixels[index + 2] ?? 0 }
    if (isNearWhite(raw) || isNearBlack(raw)) continue

    const colour = {
      red: Math.min(255, Math.round(raw.red / 16) * 16),
      green: Math.min(255, Math.round(raw.green / 16) * 16),
      blue: Math.min(255, Math.round(raw.blue / 16) * 16),
    }
    const key = `${colour.red}-${colour.green}-${colour.blue}`
    const existing = colourCounts.get(key)
    if (existing) {
      existing.count += 1
      existing.score = existing.count * (0.55 + saturationOf(existing.colour))
    } else {
      colourCounts.set(key, { colour, count: 1, score: 0.55 + saturationOf(colour) })
    }
  }

  const candidates = [...colourCounts.values()].sort((first, second) => second.score - first.score)
  if (!candidates.length) {
    throw new Error('No usable colours were found in this logo. You can still choose the colours manually.')
  }

  const primary = candidates[0].colour
  const accent = candidates.find((candidate) => colourDistance(primary, candidate.colour) >= 84)?.colour ?? createFallbackAccent(primary)

  return {
    primary: colourToHex(primary),
    secondary: colourToHex(readableSecondary(primary)),
    accent: colourToHex(accent),
    analysis: {
      width: 0,
      height: 0,
      shape: 'other',
      idealDimensions: false,
      supportedSize: true,
      hasTransparency,
    },
  }
}

function loadImage(imageUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('This logo could not be read. Try a PNG or JPG file.'))
    image.src = imageUrl
  })
}

export async function extractBrandPalette(file: File): Promise<BrandPalette> {
  const imageUrl = URL.createObjectURL(file)
  try {
    const image = await loadImage(imageUrl)
    const maxSide = 96
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight, 1))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Logo colours could not be analysed in this browser.')
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    const palette = pickBrandPaletteFromPixels(context.getImageData(0, 0, canvas.width, canvas.height).data)
    const aspectRatio = image.naturalWidth / Math.max(image.naturalHeight, 1)
    const shape = aspectRatio >= 0.8 && aspectRatio <= 1.25
      ? 'square'
      : aspectRatio >= 1.5 && aspectRatio <= 4
        ? 'landscape'
        : 'other'
    const idealDimensions = shape === 'square'
      ? image.naturalWidth >= 800 && image.naturalHeight >= 800
      : shape === 'landscape' && image.naturalWidth >= 1200 && image.naturalHeight >= 600

    return {
      ...palette,
      analysis: {
        width: image.naturalWidth,
        height: image.naturalHeight,
        shape,
        idealDimensions,
        supportedSize: file.size <= 5 * 1024 * 1024,
        hasTransparency: Boolean(palette.analysis?.hasTransparency),
      },
    }
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

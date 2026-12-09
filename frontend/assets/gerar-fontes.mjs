// Rodar em frontend/: node assets/gerar-fontes.mjs && npx capacitor-assets generate --android --iconBackgroundColor "#FBF5EE" --iconBackgroundColorDark "#FBF5EE" --splashBackgroundColor "#FBF5EE" --splashBackgroundColorDark "#120C09"
// Gera as imagens de origem do ícone e da splash a partir do símbolo original (public/brand/a-symbol.svg).
import { createRequire } from 'node:module'
const require = createRequire(process.cwd() + '/package.json')
const sharp = require('sharp')
const svg = 'public/brand/a-symbol.svg'
const CREME = '#FBF5EE', NOITE = '#120C09'
// Recorta a margem transparente do SVG e ajusta a flor para caber num quadrado de `size` px.
const trimmed = await sharp(svg, { density: 2400 }).trim().png().toBuffer()
const flower = (size) => sharp(trimmed).resize(size, size, { fit: 'contain', background: '#00000000' }).png().toBuffer()
const canvas = (size, color) => sharp({ create: { width: size, height: size, channels: 4, background: color } })
const centered = async (size, color, inner) =>
  canvas(size, color).composite([{ input: await flower(inner), gravity: 'center' }]).png()
await (await centered(1024, CREME, 700)).toFile('assets/icon-only.png')
// Ícone adaptativo: o capacitor-assets já recua 16,7% de cada lado (zona segura), então a flor ocupa quase todo o quadro.
await (await centered(1024, '#00000000', 860)).toFile('assets/icon-foreground.png')
await canvas(1024, CREME).png().toFile('assets/icon-background.png')
await (await centered(2732, CREME, 720)).toFile('assets/splash.png')
await (await centered(2732, NOITE, 720)).toFile('assets/splash-dark.png')
console.log('ok')

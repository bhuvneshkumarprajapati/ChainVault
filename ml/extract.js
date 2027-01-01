import { createInterface } from 'node:readline'
import { windows } from '../src/texture.js'

for await (const line of createInterface({ input: process.stdin })) {
  const [width, height, pixels] = JSON.parse(line)
  const rows = windows(Buffer.from(pixels, 'base64'), width, height)
  console.log(
    JSON.stringify(
      rows.map(({ x, y, features }) => [x, y, ...features.map((n) => Number(n.toFixed(6)))]),
    ),
  )
}

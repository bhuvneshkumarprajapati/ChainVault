import { openStore } from './store.js'
import { createApp } from './http.js'

process.umask(0o077)
const port = Number(process.env.PORT || 3100)
const host = process.env.HOST || '127.0.0.1'
const origin = process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + port
if (host !== '127.0.0.1' && !origin.startsWith('https://'))
  throw Error('Configure PUBLIC_ORIGIN with HTTPS before exposing the server.')
if (new URL(origin).origin !== origin)
  throw Error('PUBLIC_ORIGIN must be a complete origin without a trailing slash or path.')
const store = openStore()
const server = await createApp({ store, origin })
server.listen(port, host, () => {
  console.log('ChainVault shared registry at', origin)
  if (!store.db.prepare('SELECT 1 FROM issuers LIMIT 1').get())
    console.log('Create your first issuer in another terminal with npm run issuer -- College')
})
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => server.close(() => store.close()))

import { createApp } from '../server/http.js'

const port = Number(process.env.PORT || 8099)
const origin = 'http://127.0.0.1:' + port
const server = await createApp({ origin })
server.listen(port, '127.0.0.1', () => console.log('ChainVault browser demo at', origin))

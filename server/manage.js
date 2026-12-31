import { backup, DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { openStore } from './store.js'

process.umask(0o077)
const [action, name] = process.argv.slice(2)
const store = openStore()
try {
  if (action === 'backup') {
    mkdirSync('backups', { recursive: true, mode: 0o700 })
    const path = 'backups/chainvault-' + Date.now() + '-' + randomUUID() + '.sqlite'
    await backup(store.db, path)
    const snapshot = new DatabaseSync(path)
    try {
      snapshot.exec('PRAGMA secure_delete=ON; DELETE FROM sessions; VACUUM;')
    } finally {
      snapshot.close()
    }
    console.log('Private database backup saved to', path)
  } else if (action === 'setup' && store.db.prepare('SELECT 1 FROM issuers LIMIT 1').get()) {
    console.log('Existing registry found. Use your saved issuer name and key.')
  } else if (action === 'create' || action === 'rotate' || action === 'setup') {
    const key = store.provision(name, action === 'rotate')
    console.log('Issuer:', name)
    console.log('Private issuer key (shown once):', key)
    console.log('Save it in a password manager. Do not share it or commit it to Git.')
  } else throw Error('Expected setup, create, rotate or backup.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  store.close()
}

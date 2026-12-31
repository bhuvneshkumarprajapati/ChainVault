import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openStore } from '../server/store.js'

test('first launch, backup without sessions and issuer rotation', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'data', 'registry.sqlite')
  const command = (action) =>
    execFileSync(process.execPath, [resolve('server/manage.js'), action, 'College'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, CHAINVAULT_DB: file },
    })
  const key = command('setup').match(/shown once\): (\S+)/)?.[1]
  assert.ok(key)
  assert.ok(!command('setup').includes(key))
  const store = openStore(file)
  const session = store.login('College', key)
  command('backup')
  const dirName = join(dir, 'backups')
  const copy = openStore(join(dirName, readdirSync(dirName)[0]))
  assert.equal(copy.session(session), null)
  copy.close()
  assert.equal(store.session(session), 'College')
  command('rotate')
  assert.equal(store.session(session), null)
  assert.throws(() => store.login('College', key))
  store.close()
})

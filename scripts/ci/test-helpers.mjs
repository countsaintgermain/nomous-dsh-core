import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const TEST_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Nomous Test',
  GIT_AUTHOR_EMAIL: 'test@nomous.invalid',
  GIT_COMMITTER_NAME: 'Nomous Test',
  GIT_COMMITTER_EMAIL: 'test@nomous.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
}

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: TEST_ENV, encoding: 'utf8' }).trim()
}

export function createGitRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nomous-ci-test-'))
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Nomous Test')
  git(root, 'config', 'user.email', 'test@nomous.invalid')
  return root
}

export function writeFiles(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
}

export function commitAll(root, message) {
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', message)
  return git(root, 'rev-parse', 'HEAD')
}

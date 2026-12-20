import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface PackageInfo {
  name: string
  version: string
  license?: string
  repository?: string | { url?: string }
  homepage?: string
}

function repositoryUrl(pkg: PackageInfo) {
  const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  const link = repository?.replace(/^git\+/, '').replace(/^(ssh:\/\/git@|git@)github.com[:/]/, 'https://github.com/')
    .replace(/^(github:)?([\w.-]+\/[\w.-]+)$/, 'https://github.com/$2')
    .replace(/^git:\/\//, 'https://').replace(/\.git$/, '')
  return [link, pkg.homepage].find(url => url?.startsWith('https://'))
    ?? `https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`
}

function readNotices(dir: string) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(file => file.isFile() && /^(licen[cs]es?|copying|notice|copyright|third[-_]party[-_]notices?)(?:[._-].*)?$/i.test(file.name))
    .filter(file => !/\.(?:js|ts|json|map|cjs|mjs)$/i.test(file.name))
    .map(file => ({ name: file.name, text: readFileSync(join(dir, file.name), 'utf8').trim() }))
    .filter(file => file.text)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function generateLicenses(root: string) {
  // pnpm の実行ファイルは環境によりネイティブ版と JS 版がある。
  const pnpm = process.env.npm_execpath || 'pnpm'
  const args = ['-r', 'licenses', 'list', '--prod', '--json']
  const js = /\.[cm]?js$/.test(pnpm)
  const output = execFileSync(js ? process.execPath : pnpm, js ? [pnpm, ...args] : args, {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })
  const groups: Record<string, { paths: string[]; license?: string }[]> = JSON.parse(output)
  const packages = new Map<string, {
    name: string; version: string; license: string; url: string; notices: ReturnType<typeof readNotices>
  }>()
  for (const dependency of Object.values(groups).flat()) {
    for (const dir of dependency.paths) {
      // 同じパッケージの複数バージョンを混同しないよう、各実体の情報を読む。
      const pkg: PackageInfo = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      const id = pkg.name + '@' + pkg.version
      if (packages.has(id)) continue
      const notices = readNotices(dir)
      const license = typeof pkg.license === 'string' ? pkg.license : dependency.license
      if (!license || /unknown/i.test(license) || !notices.some(file => /^(licen[cs]e|copying)/i.test(file.name))) {
        console.warn(`[licenses] ${id} のライセンス情報または本文を確認してください`)
      }
      packages.set(id, { name: pkg.name, version: pkg.version, license: license || '不明', url: repositoryUrl(pkg), notices })
    }
  }
  if (!packages.size) throw new Error('本番依存のライセンス一覧が空です')
  const app: PackageInfo = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const data = {
    app: { license: app.license, notices: readNotices(root) },
    packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)),
  }
  const dir = join(root, 'apps/web/public')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'licenses.json')
  const json = JSON.stringify(data)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== json) writeFileSync(file, json)
  console.info(`[licenses] ${packages.size} 件を収集しました`)
  return data
}

export type LicenseData = ReturnType<typeof generateLicenses>

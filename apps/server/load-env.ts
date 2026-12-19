import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// 既存のサーバー個別設定を優先し、未指定の値をワークスペースから補う。
for (const path of ['.env', '../../.env']) {
  if (!existsSync(path)) continue
  // Windows で作成した UTF-8 ファイルの BOM が先頭の変数名に混ざるのを防ぐ。
  const source = readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
  for (const [key, value] of Object.entries(parseEnv(source))) {
    process.env[key] ??= value
  }
}

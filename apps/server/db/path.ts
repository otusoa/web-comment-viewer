import { resolve } from 'node:path'
import { z } from 'zod'

const databaseUrl = z.string().regex(/^file:(?!\/\/)[^?#\0]+$/)

export function databasePath(url = process.env.DATABASE_URL ?? 'file:./data/cp-lt.sqlite') {
  if (!databaseUrl.safeParse(url).success) {
    throw new Error('DATABASE_URL に file: で始まる SQLite ファイルのパスを指定してください')
  }
  return resolve(url.slice('file:'.length))
}

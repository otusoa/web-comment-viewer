import { defineNitroPlugin } from 'nitropack/runtime'
import { openDatabase } from '../db'

export default defineNitroPlugin((nitro) => {
  const db = openDatabase()
  nitro.hooks.hook('close', () => db.$client.close())
})

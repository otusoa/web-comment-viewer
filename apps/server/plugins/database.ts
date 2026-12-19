import { defineNitroPlugin } from 'nitropack/runtime'
import { openDatabase } from '../db'
import { createAuth } from '../db/auth'

export default defineNitroPlugin((nitro) => {
  const db = openDatabase()
  const auth = createAuth(db)
  nitro.hooks.hook('request', (event) => {
    event.context.auth = auth
  })
  nitro.hooks.hook('close', () => db.$client.close())
})

import { defineWebSocketHandler } from 'h3'
import type { Hooks } from 'crossws'
import { adminId } from '../db/admin'
import { getVenueSession } from './venue-cookie'
import { attach, detach, sendToPeer, type Channel } from './socket-channels'
import { claimSlot } from './presenter-slot'
import { z } from 'zod'

const command = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('player.join'), token: z.string().regex(/^[\w-]{43}$/).optional() }),
  z.strictObject({ type: z.literal('player.leave') }),
])

export function socketHandler(channel: Channel) {
  return defineWebSocketHandler((event): Partial<Hooks> => {
    const { venue } = event.context
    const entry = () => getVenueSession(event)
    const adminExpiry = async () => {
      const auth = await event.context.auth
      const session = await auth?.api.getSession({
        headers: event.req.headers,
        query: { disableRefresh: true },
      })
      return session?.user.id === adminId ? session.session.expiresAt.getTime() : undefined
    }
    let expiresAt: number | undefined
    let joinTimer: ReturnType<typeof setTimeout> | undefined
    let joined = false
    return {
      async upgrade(request) {
        if (request.headers.get('origin') !== new URL(process.env.BETTER_AUTH_URL!).origin) {
          return new Response(null, { status: 403 })
        }
        if (channel === 'public') return
        expiresAt = channel === 'admin' ? await adminExpiry() : entry()?.expiresAt.getTime()
        if (!expiresAt) return new Response(null, { status: 401 })
      },
      open(peer) {
        // 握手中に入場権限が失効した接続を登録しない。
        if ((channel === 'participant' || channel === 'presenter') && !entry()) {
          peer.close(venue.settings().isOpen ? 4003 : 4004)
          return
        }
        if (channel === 'presenter') {
          // 復帰トークンを URL に含めず、最初のメッセージで受け取る。
          joinTimer = setTimeout(() => peer.close(1008, 'Join timeout'), 5000)
          return
        }
        attach(channel, peer, { expiresAt, refresh: channel === 'admin' ? adminExpiry : undefined })
        if (channel === 'public' || channel === 'admin') {
          const { isOpen, pinEnabled } = venue.settings()
          sendToPeer(channel, peer, { type: 'venue.updated', isOpen, pinEnabled })
        }
      },
      message(peer, message) {
        if (channel !== 'presenter') return
        clearTimeout(joinTimer)
        let input: unknown
        try {
          input = JSON.parse(message.text())
        } catch {
          peer.close(1008)
          return
        }
        const parsed = command.safeParse(input)
        if (!parsed.success) {
          peer.close(1008)
          return
        }
        if (parsed.data.type === 'player.leave') {
          detach(channel, peer, true)
          peer.close(1000)
          return
        }
        if (joined) return
        const session = entry()
        if (!session) {
          peer.close(venue.settings().isOpen ? 4003 : 4004)
          return
        }
        const token = claimSlot(peer, session.id, session.expiresAt.getTime(), parsed.data.token)
        if (!token) return
        joined = true
        attach(channel, peer, { expiresAt })
        sendToPeer(channel, peer, { type: 'player.accepted', token })
      },
      close(peer, { code }) {
        clearTimeout(joinTimer)
        detach(channel, peer, code === 1000)
      },
      error(peer) {
        clearTimeout(joinTimer)
        detach(channel, peer)
      },
    }
  })
}

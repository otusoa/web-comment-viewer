import { defineWebSocketHandler } from 'h3'
import type { Hooks } from 'crossws'
import { adminId } from '../db/admin'
import { getCoHost } from './require-admin'
import { getVenueSession } from './venue-cookie'
import { attach, detach, sendToPeer, type Channel } from './socket-channels'
import { claimSlot } from './presenter-slot'
import { z } from 'zod'

const command = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('player.join'), token: z.string().regex(/^[\w-]{43}$/).optional() }),
  z.strictObject({ type: z.literal('player.leave') }),
])

export function socketHandler(route: Exclude<Channel, 'cohost'>) {
  return defineWebSocketHandler((event): Partial<Hooks> => {
    const { venue } = event.context
    let channel: Channel = route
    let hostId: string | undefined
    const entry = () => getVenueSession(event)
    const adminExpiry = async () => {
      const auth = await event.context.auth
      const session = await auth?.api.getSession({
        headers: event.req.headers,
        query: { disableRefresh: true },
      })
      const u = session?.user as (typeof session extends null | undefined ? never : NonNullable<typeof session>['user']) & {
        role?: string | null
        banned?: boolean | null
      }
      if (!session || u.banned) return undefined
      const role = u.role
      if (role === 'admin' && u.id === adminId) {
        if (route === 'admin') channel = 'admin'
        return session.session.expiresAt.getTime()
      }
      if (role === 'operator') {
        if (route === 'admin') channel = 'operator'
        return session.session.expiresAt.getTime()
      }
      return undefined
    }
    let expiresAt: number | undefined
    let joinTimer: ReturnType<typeof setTimeout> | undefined
    let joined = false
    return {
      async upgrade(request) {
        if (!event.context.trustedOrigins.has(request.headers.get('origin') ?? '')) {
          return new Response(null, { status: 403 })
        }
        if (channel === 'public') return
        if (route === 'admin') {
          expiresAt = await adminExpiry()
          const host = getCoHost(event)
          if (host && expiresAt) return new Response(null, { status: 409 })
          if (host) {
            channel = 'cohost'
            hostId = host.id
            expiresAt = host.expiresAt?.getTime()
          }
        } else expiresAt = entry()?.expiresAt.getTime()
        if (!expiresAt && !hostId) return new Response(null, { status: 401 })
      },
      open(peer) {
        if (channel === 'cohost' && (!hostId || getCoHost(event)?.id !== hostId)) {
          peer.close(4003)
          return
        }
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
        attach(channel, peer, { expiresAt, hostId, refresh: (channel === 'admin' || channel === 'operator') ? adminExpiry : undefined })
        if (channel === 'public' || channel === 'admin' || channel === 'operator' || channel === 'cohost') {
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

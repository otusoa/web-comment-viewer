import { defineWebSocketHandler } from 'h3'
import type { Hooks } from 'crossws'
import { adminId } from '../db/admin'
import { getVenueSession } from './venue-cookie'
import { attach, detach, sendToPeer, type Channel } from './socket-channels'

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
        attach(channel, peer, { expiresAt, refresh: channel === 'admin' ? adminExpiry : undefined })
        if (channel === 'presenter') sendToPeer(channel, peer, { type: 'player.accepted' })
        if (channel === 'public' || channel === 'admin') {
          const { isOpen, pinEnabled } = venue.settings()
          sendToPeer(channel, peer, { type: 'venue.updated', isOpen, pinEnabled })
        }
      },
      close: peer => detach(channel, peer),
      error: peer => detach(channel, peer),
    }
  })
}

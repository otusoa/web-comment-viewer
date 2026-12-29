import { defineWebSocketHandler } from 'h3'
import type { Hooks } from 'crossws'
import { getCoHost } from './require-admin'
import { getVenueSession } from './venue-cookie'
import { attach, detach, disconnectReplacedPresenter, sendToPeer, trackPendingPresenter, untrackPendingPresenter, venueStateMessage, type Channel } from './socket-channels'
import { claimSlot } from './presenter-slot'
import { z } from 'zod'

const command = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('player.join'),
    token: z.string().regex(/^[\w-]{43}$/).optional(),
    nextToken: z.string().regex(/^[\w-]{43}$/).optional(),
  }),
  z.strictObject({ type: z.literal('player.leave') }),
])

export function socketHandler(route: Exclude<Channel, 'cohost'>) {
  return defineWebSocketHandler((event): Partial<Hooks> => {
    const { venue } = event.context
    let channel: Channel = route
    let hostId: string | undefined
    const entry = () => getVenueSession(event)
    let userId: string | undefined
    let sessionId: string | undefined
    const refresh = async () => sessionId ? venue.sessions.sourceExpiry(channel, sessionId, userId) : undefined
    const entryConnection = () => {
      const current = entry()
      if (!current || !('sourceId' in current)) return { expiresAt }
      return {
        expiresAt: current.expiresAt.getTime(), refresh: async () => entry()?.expiresAt.getTime(),
        sessionId: current.sourceId ?? undefined, userId: current.sourceUser ?? undefined,
        hostId: current.method === 'cohost' ? current.sourceId ?? undefined : undefined,
      }
    }
    const adminExpiry = async () => {
      const auth = await event.context.auth
      const session = await auth?.api.getSession({
        headers: event.req.headers,
        query: { disableRefresh: true },
      })
      if (!session || (session.user.role !== 'admin' && session.user.role !== 'operator')) return
      channel = session.user.role
      userId = session.user.id
      sessionId = session.session.id
      return venue.sessions.sourceExpiry(channel, sessionId, userId)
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
        if (route === 'presenter') trackPendingPresenter(peer)
        if (sessionId && !venue.sessions.sourceExpiry(channel, sessionId, userId)) {
          peer.close(4003)
          return
        }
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
        attach(channel, peer, channel === 'participant' ? entryConnection() :
          { expiresAt, hostId, userId, sessionId, refresh: sessionId ? refresh : undefined })
        sendToPeer(channel, peer, venueStateMessage(venue.settings()))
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
        const claim = claimSlot(peer, session.id, session.expiresAt.getTime(), parsed.data.token, parsed.data.nextToken,
          () => entry()?.expiresAt.getTime())
        if (!claim) return
        const { token, previousPeer } = claim
        joined = true
        untrackPendingPresenter(peer)
        if (previousPeer && previousPeer !== peer) disconnectReplacedPresenter(previousPeer)
        attach(channel, peer, entryConnection())
        sendToPeer(channel, peer, { type: 'player.accepted', token, commentsPaused: venue.settings().commentsPaused })
      },
      close(peer, { code }) {
        clearTimeout(joinTimer)
        untrackPendingPresenter(peer)
        detach(channel, peer, code === 1000)
      },
      error(peer) {
        clearTimeout(joinTimer)
        untrackPendingPresenter(peer)
        detach(channel, peer)
      },
    }
  })
}

import type { AdminVenue, CreateCommentRequest, VenueStatus } from 'shared'

export type EmergencyAction = 'pause' | 'resume' | 'clear'

export function prepareEmergency(action: EmergencyAction, { accessVersion }: AdminVenue) {
  return {
    action,
    accessVersion,
    isCurrent: (venue: AdminVenue) => venue.isOpen && venue.accessVersion === accessVersion,
  }
}

export function commentAvailability(status: VenueStatus | undefined, privileged: boolean) {
  const paused = status?.commentsPaused === true && !privileged
  return { paused, canSend: status?.isOpen === true && typeof status.commentsPaused === 'boolean' && !paused }
}

export async function postComment(body: CreateCommentRequest) {
  const response = await fetch('/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  // 拒否理由は送信時の結果として伝え、現在の受付状態は WebSocket に任せる。
  if (response.status === 409 && (await response.json()).data?.code === 'COMMENTS_PAUSED') {
    return { response, error: '投稿が一時停止されていたため、送信できませんでした。' }
  }
  return { response }
}

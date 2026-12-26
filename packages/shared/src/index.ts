export interface Comment {
  id: string
  text: string
  createdAt: string // ISO 8601
}

export type CreateCommentRequest = Pick<Comment, 'text'>

export interface HealthResponse {
  status: 'ok'
}

export interface AdminVenue {
  isOpen: boolean
  pinEnabled: boolean
  commentsPaused: boolean
  accessVersion: number
  openedAt: string | null
  revision: number
}

export type UpdateVenueRequest = Pick<AdminVenue, 'revision'> &
  Partial<Pick<AdminVenue, 'isOpen' | 'pinEnabled'>>

export interface AdminPin {
  pin: string
  revision: number
}

export type VenueEntryResult =
  | { code: 'OK' }
  | { code: 'VENUE_CLOSED' | 'PIN_REQUIRED' | 'ENTRY_CHANGED' }
  | { code: 'PIN_INVALID'; remaining: number }
  | { code: 'PIN_BLOCKED'; retryAfter: number }

export type VenueStatus = Pick<AdminVenue, 'isOpen' | 'pinEnabled' | 'commentsPaused'>

export interface VenueSessionStatus extends VenueStatus {
  requiresPin: boolean
  retryAfter?: number
  admitted: boolean
  expiresAt: string | null
}

export type VenueNotice =
  | { type: 'venue.closed' }
  | { type: 'venue.reauth'; reason: 'pin.regenerated' | 'pin.enabled' | 'session.expired' }

export type PresenterStatus =
  | { state: 'vacant' }
  | { state: 'connected'; joinedAt: string; elapsedSeconds: number }
  | { state: 'reconnecting'; joinedAt: string; elapsedSeconds: number; reconnectUntil: string }

export type OperatorRole = 'admin' | 'operator' | 'cohost'

export interface CoHostPin {
  revision: number
  pin: string | null
  expiresAt: string | null
}

export interface AdminStats {
  identity?: { id: string; name: string; username: string }
  // 管理者・運営者のみ。未発行・失効時はnull、開催限定はuntilClose、時間指定はISO日時。
  coHostExpiresAt?: string | null
  role: OperatorRole
  observedAt: string
  venue: AdminVenue
  connections: { public: number; participant: number; presenter: number; admin: number; operator: number; cohost: number; total: number }
  presenter: PresenterStatus
  commentCount: number
}

export type SocketMessage =
  | { type: 'admin.stats'; stats: AdminStats }
  | VenueNotice
  | ({ type: 'venue.updated' } & VenueStatus)
  | { type: 'comment.created'; comment: Comment }
  | { type: 'comments.cleared' }
  | { type: 'player.accepted'; token: string; commentsPaused: boolean }
  | { type: 'player.kicked' }

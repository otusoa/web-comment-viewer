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

export type VenueStatus = Pick<AdminVenue, 'isOpen' | 'pinEnabled'>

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
  // 管理者・運営者のみ。未発行・失効時はnull、開催限定はuntilClose、時間指定はISO日時。
  coHostExpiresAt?: string | null
  role: OperatorRole
  observedAt: string
  venue: AdminVenue
  connections: {
    public: number
    participant: number
    presenter: number
    admin: number
    operator: number
    cohost: number
    total: number
  }
  presenter: PresenterStatus
  commentCount: number
}

export const USERNAME_REGEX = /^[a-zA-Z0-9_.]{3,30}$/
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128
export const DISPLAY_NAME_MIN_LENGTH = 1
export const DISPLAY_NAME_MAX_LENGTH = 50

export function validateUsername(value: string): boolean {
  return USERNAME_REGEX.test(value)
}

export function validatePassword(value: string): boolean {
  return (
    value.length >= PASSWORD_MIN_LENGTH &&
    value.length <= PASSWORD_MAX_LENGTH &&
    value.trim().length > 0
  )
}

export function normalizeDisplayName(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length < DISPLAY_NAME_MIN_LENGTH || trimmed.length > DISPLAY_NAME_MAX_LENGTH) {
    return null
  }
  // 改行・制御文字を拒否する
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null
  }
  return trimmed
}

export type InvitationDurationHours = 1 | 6 | 24 | 72 | 168
export type TokenStatus = 'active' | 'used' | 'revoked' | 'expired'

export interface OperatorInvitationSummary {
  id: string
  status: TokenStatus
  createdAt: string
  expiresAt: string
  usedAt: string | null
  revokedAt: string | null
}

export interface PasswordResetSummary {
  id: string
  userId: string
  username: string
  displayName: string
  status: TokenStatus
  createdAt: string
  expiresAt: string
  usedAt: string | null
  revokedAt: string | null
}

export interface OperatorAccountSummary {
  id: string
  username: string
  displayName: string
  banned: boolean
  createdAt: string
  hasActiveReset: boolean
}

export interface AdminAccountInfo {
  role: OperatorRole
  id: string | null
  username: string | null
  displayName: string | null
}

export type SocketMessage =
  | { type: 'admin.stats'; stats: AdminStats }
  | VenueNotice
  | ({ type: 'venue.updated' } & VenueStatus)
  | { type: 'comment.created'; comment: Comment }
  | { type: 'player.accepted'; token: string }
  | { type: 'player.kicked' }

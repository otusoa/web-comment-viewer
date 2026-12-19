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

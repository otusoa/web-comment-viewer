export interface Comment {
  id: string
  text: string
  createdAt: string // ISO 8601
}

export type CreateCommentRequest = Pick<Comment, 'text'>

export interface HealthResponse {
  status: 'ok'
}

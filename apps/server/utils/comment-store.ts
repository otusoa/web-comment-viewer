import { randomUUID } from 'node:crypto'
import type { Comment } from 'shared'
import { statsChanged } from './stats-events'

const historyLimit = 100
const comments: Comment[] = []

export function addComment(text: string): Comment {
  const comment = {
    id: randomUUID(),
    text,
    createdAt: new Date().toISOString(),
  }

  comments.push(comment)
  if (comments.length > historyLimit) {
    comments.shift()
  } else {
    statsChanged()
  }

  return { ...comment }
}

export function listComments(): Comment[] {
  return comments.map(comment => ({ ...comment }))
}

export function clearComments(): void {
  comments.length = 0
  statsChanged()
}

export function commentCount() {
  return comments.length
}

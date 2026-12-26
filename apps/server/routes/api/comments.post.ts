import { defineHandler, HTTPError, readValidatedBody } from 'h3'
import { z } from 'zod'
import type { CreateCommentRequest, OperatorRole } from 'shared'
import { broadcastComment } from '../../utils/socket-channels'
import { enforceCommentRateLimit } from '../../utils/comment-rate-limit'
import { addComment } from '../../utils/comment-store'
import { requireVenueSession } from '../../utils/venue-cookie'
import { getOperatorSession } from '../../utils/require-admin'

const createCommentSchema = z.object({
  text: z.string()
    .regex(/\S/, 'コメントを入力してください')
    .refine(text => Array.from(text).length <= 25, 'コメントは25文字以内で入力してください'),
}) satisfies z.ZodType<CreateCommentRequest>

export default defineHandler(async (event) => {
  requireVenueSession(event)
  const origin = event.req.headers.get('origin')
  if (origin && !event.context.trustedOrigins.has(origin)) {
    throw new HTTPError({ status: 403 })
  }
  const body = await readValidatedBody(event, createCommentSchema.parse)
  // 本文の受信中に開催終了や PIN 再生成で失効していないか、保存直前に再確認する。
  let session = requireVenueSession(event)
  let role: OperatorRole | undefined
  if (origin && session.commentsPaused) {
    role = await getOperatorSession(event)
    session = requireVenueSession(event)
  }
  if (session.commentsPaused && role !== 'admin' && role !== 'cohost') {
    throw new HTTPError({ status: 409, data: { code: 'COMMENTS_PAUSED' } })
  }
  enforceCommentRateLimit(event, session.id)
  const comment = addComment(body.text)
  broadcastComment(comment)
  event.res.status = 201
  return comment
})

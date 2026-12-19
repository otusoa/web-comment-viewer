import { defineEventHandler, readValidatedBody, setResponseStatus } from 'h3'
import { z } from 'zod'
import type { CreateCommentRequest } from 'shared'
import { broadcastComment } from '../../utils/comment-broadcast'
import { enforceCommentRateLimit } from '../../utils/comment-rate-limit'
import { addComment } from '../../utils/comment-store'

const createCommentSchema = z.object({
  text: z.string()
    .regex(/\S/, 'コメントを入力してください')
    .refine(text => Array.from(text).length <= 200, 'コメントは200文字以内で入力してください'),
}) satisfies z.ZodType<CreateCommentRequest>

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, createCommentSchema.parse)
  enforceCommentRateLimit(event)
  const comment = addComment(body.text)
  broadcastComment(comment)
  setResponseStatus(event, 201)
  return comment
})

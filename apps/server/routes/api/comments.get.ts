import { defineEventHandler } from 'h3'
import { listComments } from '../../utils/comment-store'

export default defineEventHandler(() => listComments())

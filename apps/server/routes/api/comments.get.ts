import { defineHandler } from 'h3'
import { listComments } from '../../utils/comment-store'

export default defineHandler(() => listComments())

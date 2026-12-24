import { defineHandler } from 'h3'
import { getAdminStats } from '../../../utils/socket-channels'

export default defineHandler(event => getAdminStats(event.context.venue.settings(), event.context.operator))

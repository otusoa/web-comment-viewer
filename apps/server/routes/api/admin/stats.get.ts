import { defineHandler } from 'h3'
import { getAdminStats } from '../../../utils/socket-channels'

export default defineHandler(event => ({
  ...getAdminStats(event.context.venue.statsSettings(), event.context.operator),
  identity: event.context.identity,
}))

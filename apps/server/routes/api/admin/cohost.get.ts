import { defineHandler } from 'h3'

export default defineHandler(event => event.context.venue.coHosts.reveal())

// The database's clock, estimated from our own inserts, so every phone agrees on shared timers.

const SMOOTHING = 0.3 // weight of each new sample once we have one
let offset = 0 // server time minus local time, in ms
let noted = false

/** Call around an insert: when it was sent, when the reply came back, and the row's `created_at`. */
export function noteServerTime(sentAt: number, receivedAt: number, serverIso: string): void {
  const server = Date.parse(serverIso)
  if (!Number.isFinite(server) || receivedAt < sentAt) return
  const sample = server - (sentAt + receivedAt) / 2
  offset = noted ? offset + (sample - offset) * SMOOTHING : sample
  noted = true
}

/** Now, on the server's clock (local clock until the first noteServerTime). */
export function serverNow(): number {
  return Date.now() + offset
}

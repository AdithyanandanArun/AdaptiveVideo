import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket } from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { createPairingRelay, pairingPlugin } from '../../../server/pairing'
import type { PairingRelay, PairingRelayOptions } from '../../../server/pairing'
import type { PreviewServer } from 'vite'

type Json = Record<string, unknown>

interface Harness {
  relay: PairingRelay
  origin: string
  url: string
  stop(): Promise<void>
}

const open: Array<() => Promise<void>> = []

afterEach(async () => {
  while (open.length) await open.pop()!()
})

async function startRelay(options?: PairingRelayOptions): Promise<Harness> {
  const relay = createPairingRelay(options)
  const server = http.createServer((_, res) => {
    res.statusCode = 404
    res.end()
  })
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!relay.handleUpgrade(request, socket, head)) socket.destroy()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const harness: Harness = {
    relay,
    origin: `http://127.0.0.1:${port}`,
    url: `ws://127.0.0.1:${port}/api/pairing`,
    async stop() {
      relay.close()
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
  open.push(() => harness.stop())
  return harness
}

// Test client that records every frame and close event, so ordering can be asserted.
class Client {
  readonly ws: WebSocket
  private inbox: Json[] = []
  private waiters: Array<() => void> = []
  readonly closed: Promise<{ code: number; reason: string }>

  constructor(url: string, origin: string) {
    this.ws = new WebSocket(url, { headers: { origin } })
    this.ws.on('message', (data: Buffer) => {
      this.inbox.push(JSON.parse(data.toString()) as Json)
      this.waiters.splice(0).forEach(wake => wake())
    })
    this.ws.on('error', () => {})
    this.closed = new Promise(resolve => {
      this.ws.on('close', (code: number, reason: Buffer) => resolve({ code, reason: reason.toString() }))
    })
  }

  ready(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }

  send(value: unknown) {
    this.ws.send(typeof value === 'string' ? value : JSON.stringify(value))
  }

  // Resolves with the next frame of the given type, skipping others only if they are not queued.
  async next(type: string, timeout = 1500): Promise<Json> {
    const deadline = Date.now() + timeout
    for (;;) {
      const index = this.inbox.findIndex(message => message.type === type)
      if (index >= 0) return this.inbox.splice(index, 1)[0]
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error(`timed out waiting for ${type}`)
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, remaining)
        this.waiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }

  async noFrameOfType(type: string, wait = 120): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, wait))
    expect(this.inbox.some(message => message.type === type)).toBe(false)
  }
}

function connect(harness: Harness, origin = harness.origin): Client {
  return new Client(harness.url, origin)
}

async function openCode(harness: Harness) {
  const laptop = connect(harness)
  await laptop.ready()
  laptop.send({ type: 'create' })
  const code = await laptop.next('code')
  return { laptop, token: code.token as string, expiresAt: code.expiresAt as number }
}

async function pairPhone(harness: Harness) {
  const { laptop, token } = await openCode(harness)
  const phone = connect(harness)
  await phone.ready()
  phone.send({ type: 'join', token })
  expect((await phone.next('status')).state).toBe('paired')
  expect((await laptop.next('status')).state).toBe('paired')
  return { laptop, phone, token }
}

const movement = {
  tracked: true, confidence: 0.92, reps: 2, phase: 0.4, hold: false,
  lastRep: { start: 1, bottom: 1.4, end: 2 },
}

describe('origin and transport', () => {
  it('rejects a cross-origin upgrade with 403', async () => {
    const harness = await startRelay()
    const client = connect(harness, 'http://evil.example')
    const status = await new Promise<number>(resolve => {
      client.ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0))
    })
    expect(status).toBe(403)
  })

  it('rejects an upgrade without an Origin header', async () => {
    const harness = await startRelay()
    const ws = new WebSocket(harness.url)
    ws.on('error', () => {})
    const status = await new Promise<number>(resolve => {
      ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0))
    })
    expect(status).toBe(403)
  })

  it('leaves other upgrade paths unhandled', async () => {
    const relay = createPairingRelay()
    open.push(async () => relay.close())
    const request = { url: '/__vite_ping', headers: {} } as unknown as IncomingMessage
    const socket = {} as Duplex
    expect(relay.handleUpgrade(request, socket, Buffer.alloc(0))).toBe(false)
  })
})

describe('pairing lifecycle', () => {
  it('issues a 22-character code and relays a paired session in both directions', async () => {
    const harness = await startRelay()
    const { laptop, token, expiresAt } = await openCode(harness)
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(expiresAt).toBeGreaterThan(Date.now())

    const phone = connect(harness)
    await phone.ready()
    phone.send({ type: 'join', token })
    expect(await phone.next('status')).toEqual({ type: 'status', state: 'paired' })
    expect(await laptop.next('status')).toEqual({ type: 'status', state: 'paired' })

    laptop.send({ type: 'target', key: 'seg-1:0', exercise: 'squat' })
    expect(await phone.next('target')).toEqual({ type: 'target', key: 'seg-1:0', exercise: 'squat' })

    phone.send({ type: 'movement', key: 'seg-1:0', movement })
    expect(await laptop.next('movement')).toEqual({ type: 'movement', key: 'seg-1:0', movement })
    expect(harness.relay.stats()).toEqual({ pending: 0, paired: 1, sockets: 2 })
  })

  it('forwards an inactive target with a null exercise', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    laptop.send({ type: 'target', key: 'seg-2:1', exercise: null })
    expect(await phone.next('target')).toEqual({ type: 'target', key: 'seg-2:1', exercise: null })
  })

  it('strips unknown fields before forwarding', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    phone.send({ type: 'movement', key: 'seg-1', movement: { ...movement, feedback: 'hidden', frame: 'data' } })
    const received = await laptop.next('movement')
    expect(received.movement).toEqual(movement)
    expect(received).not.toHaveProperty('movement.feedback')
    expect(JSON.stringify(received)).not.toContain('hidden')
  })

  it('makes a code single-use: a second join is refused', async () => {
    const harness = await startRelay()
    const { laptop, token } = await openCode(harness)
    const first = connect(harness)
    await first.ready()
    first.send({ type: 'join', token })
    expect((await first.next('status')).state).toBe('paired')
    expect((await laptop.next('status')).state).toBe('paired')

    const second = connect(harness)
    await second.ready()
    second.send({ type: 'join', token })
    expect(await second.next('error')).toEqual({ type: 'error', reason: 'unavailable' })
    expect((await second.closed).code).toBe(1008)
    expect(first.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('refuses a join with a code that was never issued', async () => {
    const harness = await startRelay()
    const phone = connect(harness)
    await phone.ready()
    phone.send({ type: 'join', token: 'zzzzzzzzzzzzzzzzzzzzzz' })
    expect(await phone.next('error')).toEqual({ type: 'error', reason: 'unavailable' })
    expect((await phone.closed).code).toBe(1008)
  })

  it('invalidates a code when its laptop disconnects before a phone joins', async () => {
    const harness = await startRelay()
    const { laptop, token } = await openCode(harness)
    laptop.ws.close()
    await laptop.closed
    const phone = connect(harness)
    await phone.ready()
    phone.send({ type: 'join', token })
    expect(await phone.next('error')).toEqual({ type: 'error', reason: 'unavailable' })
    await phone.closed
    expect(harness.relay.stats().pending).toBe(0)
  })

  it('expires an unused code and tells the laptop', async () => {
    const harness = await startRelay({ ttlMs: 60 })
    const { laptop, token } = await openCode(harness)
    expect((await laptop.next('status')).state).toBe('expired')
    expect((await laptop.closed).code).toBe(1000)
    const phone = connect(harness)
    await phone.ready()
    phone.send({ type: 'join', token })
    expect(await phone.next('error')).toEqual({ type: 'error', reason: 'unavailable' })
  })

  it('ends the pairing on both sockets when the phone leaves', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    phone.ws.close()
    expect((await laptop.next('status')).state).toBe('closed')
    expect((await laptop.closed).code).toBe(1000)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.relay.stats()).toEqual({ pending: 0, paired: 0, sockets: 0 })
  })

  it('closes the phone when the laptop leaves a session', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    laptop.ws.close()
    expect((await phone.next('status')).state).toBe('closed')
    expect((await phone.closed).code).toBe(1000)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.relay.stats()).toEqual({ pending: 0, paired: 0, sockets: 0 })
  })
})

describe('message validation', () => {
  it.each([
    ['out-of-range confidence', { ...movement, confidence: 2 }],
    ['non-integer reps', { ...movement, reps: 1.5 }],
    ['reversed lastRep', { ...movement, lastRep: { start: 3, bottom: 1, end: 2 } }],
    ['non-boolean tracked', { ...movement, tracked: 'yes' }],
  ])('drops and closes the phone on %s', async (_label, bad) => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    phone.send({ type: 'movement', key: 'seg-1', movement: bad })
    expect((await phone.next('error')).reason).toBe('invalid')
    expect((await phone.closed).code).toBe(1008)
    expect((await laptop.next('status')).state).toBe('closed')
    await laptop.noFrameOfType('movement')
  })

  it('closes a laptop that sends an unknown exercise', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    laptop.send({ type: 'target', key: 'seg-1', exercise: 'burpee' })
    expect((await laptop.closed).code).toBe(1008)
    expect((await phone.next('status')).state).toBe('closed')
  })

  it('closes on malformed JSON and binary frames', async () => {
    const harness = await startRelay()
    const malformed = connect(harness)
    await malformed.ready()
    malformed.send('{not json')
    expect((await malformed.closed).code).toBe(1008)

    const binary = connect(harness)
    await binary.ready()
    binary.ws.send(Buffer.from([1, 2, 3]))
    expect((await binary.closed).code).toBe(1003)
  })

  it('refuses a second create on a laptop socket', async () => {
    const harness = await startRelay()
    const { laptop } = await openCode(harness)
    laptop.send({ type: 'create' })
    expect((await laptop.closed).code).toBe(1008)
  })

  it('refuses a phone sending a target and a laptop sending a movement', async () => {
    const harness = await startRelay()
    const { laptop, phone } = await pairPhone(harness)
    phone.send({ type: 'target', key: 'seg-1', exercise: 'squat' })
    expect((await phone.closed).code).toBe(1008)
    expect((await laptop.next('status')).state).toBe('closed')

    const other = await pairPhone(harness)
    other.laptop.send({ type: 'movement', key: 'seg-1', movement })
    expect((await other.laptop.closed).code).toBe(1008)
  })

  it('closes a socket that never creates or joins within the hello window', async () => {
    const harness = await startRelay({ helloMs: 50 })
    const idle = connect(harness)
    await idle.ready()
    expect((await idle.closed).code).toBe(1008)
  })

  it('closes a socket that exceeds the message rate', async () => {
    const harness = await startRelay({ burst: 3, ratePerSecond: 0.001 })
    const laptop = connect(harness)
    await laptop.ready()
    laptop.send({ type: 'create' })
    await laptop.next('code')
    // The create used one token of three; the next three targets exhaust the bucket.
    laptop.send({ type: 'target', key: 'seg-1', exercise: null })
    laptop.send({ type: 'target', key: 'seg-1', exercise: null })
    laptop.send({ type: 'target', key: 'seg-1', exercise: null })
    expect((await laptop.closed).code).toBe(1008)
  })
})

describe('resource limits', () => {
  it('refuses a new code when too many are pending', async () => {
    const harness = await startRelay({ maxPending: 1 })
    await openCode(harness)
    const extra = connect(harness)
    await extra.ready()
    extra.send({ type: 'create' })
    expect((await extra.next('error')).reason).toBe('busy')
    expect((await extra.closed).code).toBe(1013)
  })

  it('refuses a join when the pairing limit is reached', async () => {
    const harness = await startRelay({ maxPaired: 1 })
    await pairPhone(harness)
    const { token } = await openCode(harness)
    const late = connect(harness)
    await late.ready()
    late.send({ type: 'join', token })
    expect((await late.next('error')).reason).toBe('busy')
    expect((await late.closed).code).toBe(1013)
  })

  it('refuses sockets beyond the connection limit', async () => {
    const harness = await startRelay({ maxSockets: 1 })
    const first = connect(harness)
    await first.ready()
    const second = connect(harness)
    await second.ready()
    expect((await second.next('error')).reason).toBe('busy')
    expect((await second.closed).code).toBe(1013)
    expect(first.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('releases every pending code and socket on close', async () => {
    const harness = await startRelay()
    const { laptop } = await openCode(harness)
    harness.relay.close()
    expect((await laptop.closed).code).toBe(1006)
    expect(harness.relay.stats()).toEqual({ pending: 0, paired: 0, sockets: 0 })
  })
})

describe('heartbeat', () => {
  it('terminates a socket that stops answering pings and keeps a responsive one', async () => {
    const harness = await startRelay({ heartbeatMs: 40 })
    const silent = new WebSocket(harness.url, { headers: { origin: harness.origin }, autoPong: false })
    silent.on('error', () => {})
    const silentOpen = new Promise<void>(resolve => silent.once('open', () => resolve()))
    const responsive = connect(harness)
    await responsive.ready()
    await silentOpen
    const silentClosed = await new Promise<number>(resolve => {
      const timer = setTimeout(() => resolve(-1), 1500)
      silent.once('close', (code: number) => {
        clearTimeout(timer)
        resolve(code)
      })
    })
    expect(silentClosed).toBe(1006)
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(responsive.ws.readyState).toBe(WebSocket.OPEN)
  })
})

describe('pairingPlugin', () => {
  it('attaches the relay to the preview server for the pairing path only', async () => {
    const plugin = pairingPlugin()
    const server = http.createServer((_, res) => res.end())
    // Vite types a hook as either a function or { handler }; both must attach the relay.
    type Hook = (server: PreviewServer) => void
    const hook = plugin.configurePreviewServer as Hook | { handler: Hook } | undefined
    ;(typeof hook === 'function' ? hook : hook?.handler)?.({ httpServer: server } as unknown as PreviewServer)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    open.push(() => new Promise<void>(resolve => {
      server.closeAllConnections()
      server.close(() => resolve())
    }))
    const { port } = server.address() as AddressInfo
    const laptop = new Client(`ws://127.0.0.1:${port}/api/pairing`, `http://127.0.0.1:${port}`)
    await laptop.ready()
    laptop.send({ type: 'create' })
    expect((await laptop.next('code')).token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    laptop.ws.close()
    await laptop.closed
  })
})

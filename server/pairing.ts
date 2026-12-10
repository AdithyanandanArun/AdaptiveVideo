import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import type { Plugin, ViteDevServer } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'
import {
  PAIRING_PATH, parseDesktopRequest, parseFrame, parsePhoneRequest,
} from '../src/pairing/protocol'
import type { DesktopEvent, PairingReason, PhoneEvent } from '../src/pairing/protocol'

// Same-origin relay between a laptop display and a phone camera. It forwards only validated
// movement and target messages, never camera frames, and keeps no state after a pairing ends.

export interface PairingRelayOptions {
  ttlMs?: number // unused pairing codes expire after this long
  helloMs?: number // a socket must create or join a pairing within this time
  heartbeatMs?: number // dead sockets are terminated after one missed ping
  maxPending?: number // open codes waiting for a phone
  maxPaired?: number // concurrent laptop and phone pairs
  maxSockets?: number // all relay sockets, including ones not yet paired
  ratePerSecond?: number // sustained messages per socket
  burst?: number // messages allowed before the rate applies
}

export interface PairingRelay {
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean
  close(): void
  stats(): { pending: number; paired: number; sockets: number }
}

const DEFAULTS = {
  ttlMs: 120_000,
  helloMs: 10_000,
  heartbeatMs: 20_000,
  maxPending: 100,
  maxPaired: 100,
  maxSockets: 400,
  ratePerSecond: 60,
  burst: 120,
  maxPayload: 4096,
}

interface Connection {
  role: 'desktop' | 'phone' | null
  token: string | null
  peer: WebSocket | null
  tokens: number
  refilledAt: number
  alive: boolean
  hello: ReturnType<typeof setTimeout> | null
}

interface Pending {
  desktop: WebSocket
  timer: ReturnType<typeof setTimeout>
}

function send(socket: WebSocket, message: DesktopEvent | PhoneEvent) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 32_768) {
    socket.terminate()
    return
  }
  socket.send(JSON.stringify(message))
}

// Closes with a policy code. `error` is sent first so the client can say why.
function kick(socket: WebSocket, code: number, reason: string, error?: PairingReason) {
  if (error) send(socket, { type: 'error', reason: error })
  socket.close(code, reason)
}

export function createPairingRelay(options: PairingRelayOptions = {}): PairingRelay {
  const o = { ...DEFAULTS, ...options }
  const pending = new Map<string, Pending>()
  const connections = new Map<WebSocket, Connection>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: DEFAULTS.maxPayload, clientTracking: true })
  let paired = 0

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      const connection = connections.get(socket)
      // ping() throws on a socket that is not open, and an uncaught throw here would stop the dev server.
      if (!connection || socket.readyState !== WebSocket.OPEN) continue
      if (!connection.alive) {
        socket.terminate()
        continue
      }
      connection.alive = false
      socket.ping()
    }
  }, o.heartbeatMs)
  heartbeat.unref()

  function dropPending(token: string) {
    const entry = pending.get(token)
    if (!entry) return
    clearTimeout(entry.timer)
    pending.delete(token)
  }

  function endPairing(connection: Connection) {
    const peer = connection.peer
    if (!peer) return
    const other = connections.get(peer)
    connection.peer = null
    if (other) other.peer = null
    paired--
    send(peer, { type: 'status', state: 'closed' })
    peer.close(1000, 'peer closed')
  }

  function takeToken(connection: Connection, now: number): boolean {
    const elapsed = (now - connection.refilledAt) / 1000
    connection.tokens = Math.min(o.burst, connection.tokens + elapsed * o.ratePerSecond)
    connection.refilledAt = now
    if (connection.tokens < 1) return false
    connection.tokens -= 1
    return true
  }

  function createCode(socket: WebSocket, connection: Connection) {
    if (pending.size >= o.maxPending) {
      kick(socket, 1013, 'busy', 'busy')
      return
    }
    const token = randomBytes(16).toString('base64url')
    const expiresAt = Date.now() + o.ttlMs
    const timer = setTimeout(() => {
      if (pending.get(token)?.desktop !== socket) return
      dropPending(token)
      connection.token = null
      send(socket, { type: 'status', state: 'expired' })
      socket.close(1000, 'expired')
    }, o.ttlMs)
    pending.set(token, { desktop: socket, timer })
    connection.role = 'desktop'
    connection.token = token
    clearHello(connection)
    send(socket, { type: 'code', token, expiresAt })
  }

  function joinCode(socket: WebSocket, connection: Connection, token: string) {
    const entry = pending.get(token)
    if (!entry) {
      kick(socket, 1008, 'unavailable', 'unavailable')
      return
    }
    if (paired >= o.maxPaired) {
      kick(socket, 1013, 'busy', 'busy')
      return
    }
    // One use: the code is removed before the phone is attached.
    dropPending(token)
    const desktop = entry.desktop
    const laptop = connections.get(desktop)
    if (!laptop) {
      kick(socket, 1008, 'unavailable', 'unavailable')
      return
    }
    laptop.token = null
    laptop.peer = socket
    connection.peer = desktop
    connection.role = 'phone'
    clearHello(connection)
    paired++
    send(desktop, { type: 'status', state: 'paired' })
    send(socket, { type: 'status', state: 'paired' })
  }

  function clearHello(connection: Connection) {
    if (connection.hello) clearTimeout(connection.hello)
    connection.hello = null
  }

  function onMessage(socket: WebSocket, connection: Connection, data: unknown, isBinary: boolean) {
    // Frames that arrive after a kick or close are ignored so they cannot be forwarded.
    if (socket.readyState !== WebSocket.OPEN) return
    if (isBinary) {
      kick(socket, 1003, 'text only')
      return
    }
    if (!takeToken(connection, Date.now())) {
      kick(socket, 1008, 'rate-limited', 'rate-limited')
      return
    }
    const parsed = parseFrame(String(data))

    if (connection.role === null) {
      const desktop = parseDesktopRequest(parsed)
      if (desktop?.type === 'create') {
        createCode(socket, connection)
        return
      }
      const phone = parsePhoneRequest(parsed)
      if (phone?.type === 'join') {
        joinCode(socket, connection, phone.token)
        return
      }
      kick(socket, 1008, 'invalid', 'invalid')
      return
    }

    // Forwarded messages are rebuilt from validated fields, so extra input fields never pass through.
    if (connection.role === 'desktop') {
      const request = parseDesktopRequest(parsed)
      if (request?.type !== 'target') {
        kick(socket, 1008, 'invalid', 'invalid')
        return
      }
      // A target sent before a phone joins has nowhere to go; the laptop only sends targets once paired.
      if (connection.peer) send(connection.peer, { type: 'target', key: request.key, exercise: request.exercise })
      return
    }

    const request = parsePhoneRequest(parsed)
    if (request?.type !== 'movement') {
      kick(socket, 1008, 'invalid', 'invalid')
      return
    }
    if (connection.peer) send(connection.peer, { type: 'movement', key: request.key, movement: request.movement })
  }

  function onClose(socket: WebSocket) {
    const connection = connections.get(socket)
    connections.delete(socket)
    if (!connection) return
    clearHello(connection)
    if (connection.token) dropPending(connection.token)
    endPairing(connection)
  }

  wss.on('connection', (socket: WebSocket) => {
    if (connections.size >= o.maxSockets) {
      kick(socket, 1013, 'busy', 'busy')
      return
    }
    const connection: Connection = {
      role: null, token: null, peer: null, tokens: o.burst, refilledAt: Date.now(), alive: true, hello: null,
    }
    connection.hello = setTimeout(() => {
      connection.hello = null
      if (connection.role === null) kick(socket, 1008, 'timeout')
    }, o.helloMs)
    connections.set(socket, connection)
    socket.on('pong', () => {
      connection.alive = true
    })
    socket.on('message', (data: unknown, isBinary: boolean) => {
      onMessage(socket, connection, data, isBinary)
    })
    socket.on('close', () => onClose(socket))
    // Without a listener, a socket error would crash the host process.
    socket.on('error', () => socket.terminate())
  })

  wss.on('close', () => clearInterval(heartbeat))

  return {
    handleUpgrade(request, socket, head) {
      const path = new URL(request.url ?? '/', 'http://relay.invalid').pathname
      if (path !== PAIRING_PATH) return false
      const host = request.headers.host
      const origin = request.headers.origin
      if (!host || !origin || originHost(origin) !== host) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return true
      }
      // ws calls back without emitting 'connection', so the relay emits it itself.
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request))
      return true
    },
    close() {
      clearInterval(heartbeat)
      for (const entry of pending.values()) clearTimeout(entry.timer)
      pending.clear()
      for (const connection of connections.values()) clearHello(connection)
      connections.clear()
      paired = 0
      for (const socket of wss.clients) socket.terminate()
      wss.close()
    },
    stats() {
      return { pending: pending.size, paired, sockets: connections.size }
    },
  }
}

function originHost(origin: string): string | null {
  try {
    const url = new URL(origin)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === origin ? url.host : null
  } catch {
    return null
  }
}

// Attaches the relay to Vite's dev and preview HTTP servers. Other upgrade paths are left alone,
// so Vite's HMR socket keeps working.
export function pairingPlugin(options?: PairingRelayOptions): Plugin {
  const attach = (httpServer: ViteDevServer['httpServer']) => {
    if (!httpServer) return
    const relay = createPairingRelay(options)
    httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      relay.handleUpgrade(request, socket, head)
    })
    httpServer.on('close', () => relay.close())
  }
  return {
    name: 'adaptivevideo-pairing',
    configureServer(server) {
      attach(server.httpServer)
    },
    configurePreviewServer(server) {
      attach(server.httpServer)
    },
  }
}

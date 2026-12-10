import { useEffect, useRef, useState } from 'react'
import { Bluetooth, BluetoothConnected, HeartPulse, Unplug } from '../ui/ink-icons'
import { decodeHeartRateMeasurement, type HeartRateMeasurement } from './heart-rate'
import './wearables.css'

interface HeartRateCharacteristic extends EventTarget {
  value: DataView | null
  startNotifications(): Promise<HeartRateCharacteristic>
  stopNotifications(): Promise<HeartRateCharacteristic>
}

interface HeartRateService {
  getCharacteristic(uuid: string): Promise<HeartRateCharacteristic>
}

interface HeartRateGattServer {
  connected: boolean
  connect(): Promise<HeartRateGattServer>
  getPrimaryService(uuid: string): Promise<HeartRateService>
  disconnect(): void
}

interface HeartRateDevice extends EventTarget {
  name?: string
  gatt?: HeartRateGattServer
}

interface BrowserBluetooth {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<HeartRateDevice>
}

type ConnectionStatus = 'idle' | 'requesting' | 'connecting' | 'connected' | 'disconnected' | 'error'

function readableError(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotFoundError') return 'Device selection was cancelled.'
  return error instanceof Error ? error.message : 'The heart-rate device could not connect.'
}

export function WearableControl() {
  const [status, setStatus] = useState<ConnectionStatus>('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [measurement, setMeasurement] = useState<HeartRateMeasurement | null>(null)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)
  const mounted = useRef(false)
  const device = useRef<HeartRateDevice | null>(null)
  const characteristic = useRef<HeartRateCharacteristic | null>(null)
  const onDisconnect = useRef<(() => void) | null>(null)
  const onMeasurement = useRef<(() => void) | null>(null)
  const bluetooth = typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { bluetooth?: BrowserBluetooth }).bluetooth
  const secureContext = typeof window !== 'undefined' && window.isSecureContext
  const available = secureContext && bluetooth !== undefined

  function clearConnection(disconnect: boolean) {
    const currentDevice = device.current
    const currentCharacteristic = characteristic.current
    if (currentCharacteristic && onMeasurement.current) {
      currentCharacteristic.removeEventListener('characteristicvaluechanged', onMeasurement.current)
      if (currentDevice?.gatt?.connected) void currentCharacteristic.stopNotifications().catch(() => undefined)
    }
    if (currentDevice && onDisconnect.current) currentDevice.removeEventListener('gattserverdisconnected', onDisconnect.current)
    characteristic.current = null
    onMeasurement.current = null
    onDisconnect.current = null
    device.current = null
    if (disconnect && currentDevice?.gatt?.connected) currentDevice.gatt.disconnect()
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearConnection(true)
    }
  }, [])

  async function connect() {
    if (!available || !bluetooth) return
    setStatus('requesting')
    setStatusMessage('Choose a nearby device that broadcasts the standard Heart Rate Service.')
    setMeasurement(null)
    setDeviceName('')

    let requestedDevice: HeartRateDevice | undefined
    try {
      requestedDevice = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] })
      if (!mounted.current) {
        requestedDevice.gatt?.disconnect()
        return
      }
      device.current = requestedDevice
      setDeviceName(requestedDevice.name || 'Heart-rate sensor')
      setStatus('connecting')
      const disconnected = () => {
        if (device.current !== requestedDevice) return
        clearConnection(false)
        if (mounted.current) {
          setMeasurement(null)
          setLastUpdated(null)
          setDeviceName('')
          setStatusMessage('The wearable disconnected. Connect again to resume live readings.')
          setStatus('disconnected')
        }
      }
      onDisconnect.current = disconnected
      requestedDevice.addEventListener('gattserverdisconnected', disconnected)

      const server = await requestedDevice.gatt?.connect()
      if (!server) throw new Error('This device does not expose a Bluetooth GATT server.')
      if (!mounted.current || device.current !== requestedDevice) {
        if (server.connected) server.disconnect()
        return
      }
      const service = await server.getPrimaryService('heart_rate')
      const nextCharacteristic = await service.getCharacteristic('heart_rate_measurement')
      if (!mounted.current || device.current !== requestedDevice) return
      characteristic.current = nextCharacteristic
      const receiveMeasurement = () => {
        if (!mounted.current || !nextCharacteristic.value) return
        try {
          setMeasurement(decodeHeartRateMeasurement(nextCharacteristic.value))
          setLastUpdated(Date.now())
          setStatusMessage('Receiving live measurements for this session.')
        } catch {
          setStatusMessage('The device sent a heart-rate measurement that could not be read.')
        }
      }
      onMeasurement.current = receiveMeasurement
      nextCharacteristic.addEventListener('characteristicvaluechanged', receiveMeasurement)
      await nextCharacteristic.startNotifications()
      if (!mounted.current || device.current !== requestedDevice) {
        void nextCharacteristic.stopNotifications().catch(() => undefined)
        return
      }
      setStatusMessage('Receiving live measurements for this session.')
      setStatus('connected')
    } catch (error) {
      if (requestedDevice && device.current !== requestedDevice) return
      if (requestedDevice) clearConnection(true)
      if (mounted.current) {
        setDeviceName('')
        setStatusMessage(readableError(error))
        setStatus('error')
      }
    }
  }

  function disconnect() {
    clearConnection(true)
    setMeasurement(null)
    setLastUpdated(null)
    setDeviceName('')
    setStatusMessage('Disconnected. No heart-rate readings are retained.')
    setStatus('disconnected')
  }

  const connected = status === 'connected'
  const statusLabel = status === 'connected'
    ? `Connected${deviceName ? ` to ${deviceName}` : ''}`
    : status === 'requesting' ? 'Waiting for device selection'
      : status === 'connecting' ? 'Connecting to wearable'
        : status === 'disconnected' ? 'Disconnected'
          : status === 'error' ? 'Connection issue'
            : 'Not connected'

  return (
    <section className="wearable-control panel" aria-labelledby="wearable-title">
      <div className="wearable-heading">
        <span className="wearable-icon"><HeartPulse size={21} aria-hidden="true" /></span>
        <div>
          <span className="wearable-kicker">OPTIONAL DEVICE</span>
          <h2 id="wearable-title">Heart-rate wearable</h2>
        </div>
      </div>

      <p className="wearable-intro">Opt in to a secure browser connection with a compatible BLE sensor or watch broadcasting the standard Bluetooth Heart Rate Service.</p>

      {!secureContext && <p className="wearable-capability" role="note">Web Bluetooth needs a secure context (HTTPS or localhost).</p>}
      {secureContext && !bluetooth && <p className="wearable-capability" role="note">Web Bluetooth is unavailable in this browser or blocked by its Permissions Policy. Browser and operating-system support varies.</p>}

      <div className="wearable-status" role="status" aria-live="polite">
        {connected ? <BluetoothConnected size={18} aria-hidden="true" /> : <Bluetooth size={18} aria-hidden="true" />}
        <div><strong>{statusLabel}</strong>{statusMessage && <span>{statusMessage}</span>}</div>
      </div>

      {connected && measurement && (
        <div className="wearable-reading" aria-live="off">
          <strong>{measurement.heartRate}</strong><span>bpm</span>
          {measurement.contactDetected !== null && <small>Sensor contact {measurement.contactDetected ? 'detected' : 'not detected'}</small>}
          {lastUpdated !== null && <small>Updated {new Date(lastUpdated).toLocaleTimeString()}</small>}
        </div>
      )}
      {connected && !measurement && <p className="wearable-waiting">Connected. Waiting for the first measurement…</p>}

      <div className="wearable-actions">
        {!connected ? (
          <button className="button button-primary" type="button" onClick={() => { void connect() }} disabled={!available || status === 'requesting' || status === 'connecting'}>
            <Bluetooth size={16} aria-hidden="true" /> {status === 'requesting' ? 'Choose a device…' : status === 'connecting' ? 'Connecting…' : 'Connect wearable'}
          </button>
        ) : (
          <button className="button button-quiet" type="button" onClick={disconnect}><Unplug size={16} aria-hidden="true" /> Disconnect</button>
        )}
      </div>

      <p className="wearable-disclaimer">Use live heart-rate readings for workout reference. Readings stay in browser memory until disconnect.</p>
      <p className="wearable-native-note">Apple Watch native Health access and Wear OS native integrations require separate native apps; this browser control only supports compatible Bluetooth broadcasts.</p>
      <a className="wearable-spec-link" href="https://www.bluetooth.com/specifications/specs/heart-rate-service-1-0/" target="_blank" rel="noreferrer">Bluetooth SIG Heart Rate Service specification</a>
    </section>
  )
}

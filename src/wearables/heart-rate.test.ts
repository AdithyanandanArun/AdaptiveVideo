import { describe, expect, it } from 'vitest'
import { decodeHeartRateMeasurement } from './heart-rate'

function payload(...bytes: number[]) {
  return new DataView(Uint8Array.from(bytes).buffer)
}

describe('decodeHeartRateMeasurement', () => {
  it('decodes the 8-bit heart-rate format without contact support', () => {
    expect(decodeHeartRateMeasurement(payload(0x00, 72))).toEqual({
      heartRate: 72,
      contactSupported: false,
      contactDetected: null,
      rrIntervalsSeconds: [],
    })
  })

  it('decodes 16-bit rate, contact, energy, and little-endian RR intervals', () => {
    expect(decodeHeartRateMeasurement(payload(0x1f, 0x2c, 0x01, 0x26, 0x02, 0x00, 0x04, 0x00, 0x02))).toEqual({
      heartRate: 300,
      contactSupported: true,
      contactDetected: true,
      energyExpendedKj: 550,
      rrIntervalsSeconds: [1, 0.5],
    })
  })

  it('reports supported but undetected sensor contact', () => {
    expect(decodeHeartRateMeasurement(payload(0x04, 61)).contactDetected).toBe(false)
  })

  it('rejects truncated fields and invalid RR payloads', () => {
    expect(() => decodeHeartRateMeasurement(payload(0x00))).toThrow(RangeError)
    expect(() => decodeHeartRateMeasurement(payload(0x01, 90))).toThrow(RangeError)
    expect(() => decodeHeartRateMeasurement(payload(0x08, 90))).toThrow(RangeError)
    expect(() => decodeHeartRateMeasurement(payload(0x10, 90, 0x01))).toThrow(RangeError)
    expect(() => decodeHeartRateMeasurement(payload(0x10, 90))).toThrow(RangeError)
  })
})

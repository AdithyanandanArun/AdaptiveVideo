export interface HeartRateMeasurement {
  heartRate: number
  contactSupported: boolean
  contactDetected: boolean | null
  energyExpendedKj?: number
  rrIntervalsSeconds: number[]
}

export function decodeHeartRateMeasurement(value: DataView): HeartRateMeasurement {
  if (value.byteLength < 2) throw new RangeError('Heart rate measurement is incomplete.')

  const flags = value.getUint8(0)
  let offset = 1
  const is16Bit = (flags & 0x01) !== 0
  if (is16Bit && value.byteLength < offset + 2) throw new RangeError('Heart rate value is incomplete.')
  const heartRate = is16Bit ? value.getUint16(offset, true) : value.getUint8(offset)
  offset += is16Bit ? 2 : 1

  const contactSupported = (flags & 0x04) !== 0
  const contactDetected = contactSupported ? (flags & 0x02) !== 0 : null
  let energyExpendedKj: number | undefined
  if (flags & 0x08) {
    if (value.byteLength < offset + 2) throw new RangeError('Energy expended value is incomplete.')
    energyExpendedKj = value.getUint16(offset, true)
    offset += 2
  }

  const hasRrIntervals = (flags & 0x10) !== 0
  if (!hasRrIntervals && offset !== value.byteLength) throw new RangeError('Heart rate measurement contains unexpected data.')
  if (hasRrIntervals && (offset === value.byteLength || (value.byteLength - offset) % 2 !== 0)) {
    throw new RangeError('RR interval value is incomplete.')
  }
  const rrIntervalsSeconds: number[] = []
  while (hasRrIntervals && offset < value.byteLength) {
    rrIntervalsSeconds.push(value.getUint16(offset, true) / 1024)
    offset += 2
  }

  return {
    heartRate,
    contactSupported,
    contactDetected,
    ...(energyExpendedKj === undefined ? {} : { energyExpendedKj }),
    rrIntervalsSeconds,
  }
}

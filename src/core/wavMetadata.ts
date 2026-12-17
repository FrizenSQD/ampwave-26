export interface WavMetadata {
  readonly sampleRateHz: number;
  readonly channels: number;
  readonly bitrateKbps: number;
  readonly durationSec?: number;
}

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

/**
 * Parse sample rate, channel count, bitrate, and optional duration from a RIFF/WAVE header.
 * Returns null if the buffer is not a valid WAV header.
 */
export function parseWavMetadata(buffer: ArrayBuffer): WavMetadata | null {
  if (buffer.byteLength < 44) {
    return null;
  }

  const view = new DataView(buffer);
  if (readFourCC(view, 0) !== 'RIFF' || readFourCC(view, 8) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let channels = 0;
  let sampleRateHz = 0;
  let byteRate = 0;
  let bitsPerSample = 0;
  let dataSize: number | undefined;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readFourCC(view, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataOffset = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && dataOffset + 16 <= buffer.byteLength) {
      channels = view.getUint16(dataOffset + 2, true);
      sampleRateHz = view.getUint32(dataOffset + 4, true);
      byteRate = view.getUint32(dataOffset + 8, true);
      bitsPerSample = view.getUint16(dataOffset + 14, true);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
    }

    if (channels > 0 && sampleRateHz > 0 && dataSize !== undefined) {
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    const nextOffset = dataOffset + paddedSize;
    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  if (channels <= 0 || sampleRateHz <= 0) {
    return null;
  }

  const effectiveByteRate =
    byteRate > 0 ? byteRate : Math.round((sampleRateHz * channels * Math.max(bitsPerSample, 8)) / 8);
  const bitrateKbps = Math.max(1, Math.round((effectiveByteRate * 8) / 1000));
  const durationSec =
    dataSize !== undefined && effectiveByteRate > 0 ? dataSize / effectiveByteRate : undefined;

  return {
    sampleRateHz,
    channels,
    bitrateKbps,
    ...(durationSec !== undefined ? { durationSec } : {}),
  };
}

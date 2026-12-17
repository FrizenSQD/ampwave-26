import assert from 'node:assert/strict';
import test from 'node:test';
import { importPlaylistJson } from '../src/core/playlist.ts';
import { parseWavMetadata } from '../src/core/wavMetadata.ts';

function buildWavHeader(sampleRateHz: number, channels: number, bitsPerSample: number, dataBytes: number): ArrayBuffer {
  const buf = new ArrayBuffer(44);
  const view = new DataView(buf);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  const byteRate = (sampleRateHz * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);
  return buf;
}

test('parseWavMetadata extracts 16kHz mono vs 44.1kHz stereo WAV headers accurately', () => {
  const mono16k = parseWavMetadata(buildWavHeader(16000, 1, 16, 32000));
  assert.ok(mono16k);
  assert.equal(mono16k.sampleRateHz, 16000);
  assert.equal(mono16k.channels, 1);
  assert.equal(mono16k.bitrateKbps, 256);
  assert.equal(mono16k.durationSec, 1);

  const stereo44k = parseWavMetadata(buildWavHeader(44100, 2, 16, 176400 * 2));
  assert.ok(stereo44k);
  assert.equal(stereo44k.sampleRateHz, 44100);
  assert.equal(stereo44k.channels, 2);
  assert.equal(stereo44k.bitrateKbps, 1411);
  assert.equal(stereo44k.durationSec, 2);

  assert.equal(parseWavMetadata(new ArrayBuffer(16)), null);
});

test('importPlaylistJson marks local-file entries as requiring file reattachment without fake metadata', () => {
  const tracks = importPlaylistJson(
    JSON.stringify({
      format: 'ampwave-26-playlist',
      version: 1,
      tracks: [
        {
          id: 'local-1',
          title: 'Voice Note',
          artist: 'Field',
          durationSec: 12,
          source: 'local-file',
          uri: 'voice-note.wav',
        },
      ],
    }),
  );

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0]?.needsFileReattach, true);
  assert.equal(tracks[0]?.bitrateKbps, undefined);
  assert.equal(tracks[0]?.sampleRateHz, undefined);
});

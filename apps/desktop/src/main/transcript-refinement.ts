import { randomUUID } from 'node:crypto'
import { defaultSpeakerId, defaultSpeakerLabel } from '@repo/meetings-store'
import type { EngineChannel, TranscriptSegment } from '../shared/engine-events'

export interface RefinedChannelText {
  channel: EngineChannel
  text: string
  audioSeconds?: number
}

interface WordSlot {
  text: string
  normalized: string
  segmentIndex: number
}

function words(text: string): string[] {
  return text.trim().match(/\S+/g) ?? []
}

function normalize(text: string): string {
  return text.toLocaleLowerCase('en-US').replace(/[^a-z0-9']/g, '')
}

/**
 * Align final-model words to the live transcript's segment boundaries.
 * Whisper tiny.en does not expose word timestamps through sherpa-onnx, so the
 * reliable live timings remain authoritative while its corrected words replace
 * provisional text. Existing ids, speakers, echo flags and seek anchors survive.
 */
export function reconcileChannelSegments(
  provisional: TranscriptSegment[],
  refined: RefinedChannelText
): TranscriptSegment[] {
  const finalWords = words(refined.text)
  if (finalWords.length === 0) return provisional

  if (provisional.length === 0) {
    const endMs = Math.max(0, Math.round((refined.audioSeconds ?? 0) * 1000))
    return [
      {
        id: `refined_${randomUUID()}_${refined.channel}_1`,
        channel: refined.channel,
        speaker: defaultSpeakerLabel(refined.channel),
        speakerId: defaultSpeakerId(refined.channel),
        text: finalWords.join(' '),
        startMs: 0,
        endMs,
        confidence: 0.9
      }
    ]
  }

  const baseline: WordSlot[] = provisional.flatMap((segment, segmentIndex) =>
    words(segment.text).map((text) => ({ text, normalized: normalize(text), segmentIndex }))
  )
  if (baseline.length === 0) return provisional

  const candidate = finalWords.map((text) => ({ text, normalized: normalize(text) }))
  // Keep only the two current cost rows. Store a byte per traceback step
  // near the expected position instead of a meeting-sized word-pair matrix.
  const n = baseline.length
  const m = candidate.length
  const radius = 128
  const width = Math.min(m + 1, radius * 2 + 1)
  const start = (row: number): number =>
    Math.max(0, Math.min(m + 1 - width, Math.round((row * m) / n) - radius))
  // A wildly different decode cannot be placed on the existing timeline safely.
  if (m / n > radius && m >= width) return provisional
  const trace = new Uint8Array((n + 1) * width)
  let previousCost = new Uint32Array(width)
  let cost = new Uint32Array(width)
  for (let j = 0; j < width; j++) previousCost[j] = j
  for (let i = 1; i <= n; i++) {
    const first = start(i)
    const shift = first - start(i - 1)
    for (let k = 0; k < width; k++) {
      const j = first + k
      const prev = k + shift
      const diagonal =
        j > 0 && prev > 0 && prev <= width
          ? previousCost[prev - 1]! +
            (baseline[i - 1]!.normalized === candidate[j - 1]!.normalized ? 0 : 1)
          : Infinity
      const left = k > 0 ? cost[k - 1]! + 1 : Infinity
      const above = prev < width ? previousCost[prev]! + 1 : Infinity
      const best = Math.min(diagonal, left, above)
      cost[k] = best
      trace[i * width + k] = best === diagonal ? 0 : best === left ? 1 : 2
    }
    const swap = previousCost
    previousCost = cost
    cost = swap
  }

  const assignments = new Array<number | undefined>(m)
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    const k = j - start(i)
    const step = trace[i * width + k]
    if (step === 0) assignments[j - 1] = baseline[i - 1]!.segmentIndex
    if (step !== 1) i--
    if (step !== 2) j--
  }

  // Inserted words inherit the nearest aligned segment, preferring the word
  // immediately before them so punctuation and short additions stay together.
  let previous: number | undefined
  for (let k = 0; k < assignments.length; k++) {
    if (assignments[k] !== undefined) previous = assignments[k]
    else if (previous !== undefined) assignments[k] = previous
  }
  let next: number | undefined
  for (let k = assignments.length - 1; k >= 0; k--) {
    if (assignments[k] !== undefined) next = assignments[k]
    else if (next !== undefined) assignments[k] = next
  }
  for (let k = 0; k < assignments.length; k++) {
    assignments[k] ??= Math.min(
      provisional.length - 1,
      Math.floor((k * provisional.length) / assignments.length)
    )
  }

  const grouped = provisional.map(() => [] as string[])
  for (let k = 0; k < candidate.length; k++) {
    grouped[assignments[k]!]!.push(candidate[k]!.text)
  }

  return provisional.flatMap((segment, segmentIndex) => {
    const text = grouped[segmentIndex]!.join(' ').trim()
    return text.length > 0 ? [{ ...segment, text }] : []
  })
}

/** A nonempty partial decode can still erase a meeting. Allow ordinary
 * punctuation and number compression, but keep long channels on severe loss. */
export function usableRefinement(source: TranscriptSegment[], result: RefinedChannelText): boolean {
  const count = words(result.text).length
  const live = source.reduce(
    (n, segment) =>
      segment.channel === result.channel && !segment.echo ? n + words(segment.text).length : n,
    0
  )
  return count > 0 && (live < 20 || count * 2 >= live)
}

export function reconcileRefinedTranscript(
  provisional: TranscriptSegment[],
  refined: RefinedChannelText[]
): TranscriptSegment[] {
  const replacements = new Map<string, TranscriptSegment>()
  const removed = new Set<string>()
  const additions: TranscriptSegment[] = []

  for (const result of refined) {
    if (!usableRefinement(provisional, result)) continue
    const source = provisional.filter((segment) => segment.channel === result.channel)
    const next = reconcileChannelSegments(source, result)
    for (const segment of source) removed.add(segment.id)
    for (const segment of next) {
      if (removed.has(segment.id)) replacements.set(segment.id, segment)
      else additions.push(segment)
    }
  }

  return provisional
    .filter((segment) => !removed.has(segment.id) || replacements.has(segment.id))
    .map((segment) => replacements.get(segment.id) ?? segment)
    .concat(additions)
    .sort(
      (a, b) =>
        (a.absoluteStartMs ?? a.startMs) - (b.absoluteStartMs ?? b.startMs) ||
        a.channel.localeCompare(b.channel)
    )
}

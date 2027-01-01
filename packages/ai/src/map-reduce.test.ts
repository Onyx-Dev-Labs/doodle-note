import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CHUNK_SYSTEM_PROMPT, chunkSegments, generateMeetingNotes } from './map-reduce'
import { formatTranscript } from './prompt'
import type { MergedNotes, MergeInput, MergeSegment, NotesEngine, NotesProgress } from './types'

function makeSegments(count: number, textLength = 400): MergeSegment[] {
  return Array.from({ length: count }, (_, i) => ({
    speaker: i % 2 === 0 ? ('You' as const) : ('Them' as const),
    text: `segment ${i} ${'word '.repeat(Math.ceil(textLength / 5))}`.slice(0, textLength),
    startMs: i * 10_000
  }))
}

/** Records every runRaw call; fails the calls listed in failOn (1-based). */
class FakeEngine implements NotesEngine {
  id = 'fake'
  label = 'Fake'
  singlePassThresholdChars?: number
  calls: Array<{ system: string; prompt: string }> = []
  failOn = new Set<number>()

  async runRaw(
    system: string,
    prompt: string,
    onToken?: (t: string) => void
  ): Promise<MergedNotes> {
    this.calls.push({ system, prompt })
    if (this.failOn.has(this.calls.length)) throw new Error(`call ${this.calls.length} failed`)
    onToken?.('notes')
    return {
      markdown: `output-${this.calls.length}`,
      engine: this.id,
      elapsedMs: 1
    }
  }
  generateNotes(
    input: MergeInput,
    onToken?: (t: string) => void,
    onProgress?: (p: NotesProgress) => void
  ) {
    return generateMeetingNotes(this, input, onToken, onProgress)
  }
  askQuestion(): Promise<MergedNotes> {
    throw new Error('unused')
  }
  askAcrossMeetings(): Promise<MergedNotes> {
    throw new Error('unused')
  }
}

const baseInput = (segments: MergeSegment[]): MergeInput => ({
  title: 'Quarterly review',
  rawNotesMarkdown: 'pricing decision!',
  segments
})

describe('chunkSegments', () => {
  it('short input stays one chunk', () => {
    const chunks = chunkSegments(makeSegments(5))
    assert.equal(chunks.length, 1)
    assert.equal(chunks[0]!.length, 5)
  })

  it('cuts only at segment boundaries and covers every segment in order', () => {
    const segments = makeSegments(300)
    const chunks = chunkSegments(segments)
    assert.ok(chunks.length > 1)
    // Every original segment appears, in order, ignoring the overlap repeats.
    let cursor = 0
    for (const chunk of chunks) {
      for (const segment of chunk) {
        const index = segments.indexOf(segment)
        assert.ok(index >= 0)
        if (index === cursor) cursor += 1
      }
    }
    assert.equal(cursor, segments.length)
  })

  it('chunks after the first begin with overlap from the previous one', () => {
    const chunks = chunkSegments(makeSegments(300))
    for (let i = 1; i < chunks.length; i++) {
      const previousTail = chunks[i - 1]!.at(-1)!
      assert.ok(chunks[i]!.includes(previousTail), `chunk ${i} carries overlap`)
    }
  })

  it('respects the target size within one oversize segment', () => {
    const chunks = chunkSegments(makeSegments(200), 10_000, 500)
    for (const chunk of chunks) {
      const size = formatTranscript(chunk).length
      assert.ok(size < 12_000, `chunk of ${size} chars stays near target`)
    }
  })
})

describe('generateMeetingNotes', () => {
  it('short transcripts run single-pass with the merge prompt', async () => {
    const engine = new FakeEngine()
    const result = await engine.generateNotes(baseInput(makeSegments(10)))
    assert.equal(engine.calls.length, 1)
    assert.match(engine.calls[0]!.system, /note-writing engine/)
    assert.match(engine.calls[0]!.prompt, /=== TRANSCRIPT ===/)
    assert.equal(result.markdown, 'output-1')
  })

  it('long transcripts condense every chunk then reduce', async () => {
    const engine = new FakeEngine()
    const progress: NotesProgress[] = []
    const segments = makeSegments(300) // ~124K chars formatted
    await engine.generateNotes(baseInput(segments), undefined, (p) => progress.push(p))

    const condenseCalls = engine.calls.filter((c) => c.system === CHUNK_SYSTEM_PROMPT)
    assert.ok(condenseCalls.length >= 3, `condensed in ${condenseCalls.length} parts`)
    const reduce = engine.calls.at(-1)!
    assert.match(reduce.system, /note-writing engine/)
    assert.match(reduce.prompt, /CONDENSED TRANSCRIPT NOTES/)
    assert.match(reduce.prompt, /pricing decision!/)
    // Progress: one condensing tick per chunk, then the writing phase.
    assert.equal(progress.filter((p) => p.phase === 'condensing').length, condenseCalls.length)
    assert.equal(progress.at(-1)!.phase, 'writing')
  })

  it('every chunk feeds the reduce pass', async () => {
    const engine = new FakeEngine()
    await engine.generateNotes(baseInput(makeSegments(300)))
    const reduce = engine.calls.at(-1)!
    const condenseCount = engine.calls.length - 1
    for (let i = 1; i <= condenseCount; i++) {
      assert.match(reduce.prompt, new RegExp(`output-${i}\\b`))
    }
  })

  it('a failed chunk degrades to a marked gap, not a failed run', async () => {
    const engine = new FakeEngine()
    engine.failOn = new Set([2])
    const result = await engine.generateNotes(baseInput(makeSegments(300)))
    assert.ok(result.markdown.length > 0)
    const reduce = engine.calls.at(-1)!
    assert.match(reduce.prompt, /condensation failed/)
  })

  it('fails only when every chunk fails', async () => {
    const engine = new FakeEngine()
    const segments = makeSegments(300)
    const chunkCount = chunkSegments(segments).length
    engine.failOn = new Set(Array.from({ length: chunkCount }, (_, i) => i + 1))
    await assert.rejects(() => engine.generateNotes(baseInput(segments)), /every part/)
  })

  it('tokens stream only from the final pass', async () => {
    const engine = new FakeEngine()
    const tokens: string[] = []
    await engine.generateNotes(baseInput(makeSegments(300)), (t) => tokens.push(t))
    assert.equal(tokens.length, 1) // reduce pass only, not per chunk
  })

  it('a higher engine threshold keeps medium meetings single-pass', async () => {
    const engine = new FakeEngine()
    engine.singlePassThresholdChars = 400_000
    await engine.generateNotes(baseInput(makeSegments(300)))
    assert.equal(engine.calls.length, 1)
    // And the message respects the wider budget instead of 48K truncation.
    assert.doesNotMatch(engine.calls[0]!.prompt, /middle of a long transcript omitted/)
  })
})

it('cancellation in the first chunk stops every subsequent chunk and reduction', async () => {
  const engine = new FakeEngine()
  const controller = new AbortController()
  let calls = 0
  engine.runRaw = async () => {
    calls++
    controller.abort(new Error('User canceled'))
    throw controller.signal.reason
  }
  await assert.rejects(
    generateMeetingNotes(engine, baseInput(makeSegments(300)), undefined, undefined, {
      signal: controller.signal
    }),
    /User canceled/
  )
  assert.equal(calls, 1)
})

it('cancellation while writing rejects late output; retries can complete', async () => {
  const engine = new FakeEngine()
  const controller = new AbortController()
  const original = engine.runRaw.bind(engine)
  engine.runRaw = async (system, prompt, token) => {
    const result = await original(system, prompt, token)
    if (system !== CHUNK_SYSTEM_PROMPT) controller.abort(new Error('Canceled during writing'))
    return result
  }
  await assert.rejects(
    generateMeetingNotes(engine, baseInput(makeSegments(300)), undefined, undefined, {
      signal: controller.signal
    }),
    /Canceled during writing/
  )
  engine.runRaw = original
  assert.ok((await engine.generateNotes(baseInput(makeSegments(10)))).markdown)
})

it('deadline/output-limit errors cannot degrade into a successful summary with gaps', async () => {
  const { GenerationError } = await import('./generation-control')
  for (const code of ['timeout', 'output-limit'] as const) {
    const engine = new FakeEngine()
    let calls = 0
    engine.runRaw = async () => {
      calls++
      throw new GenerationError(code, code)
    }
    await assert.rejects(engine.generateNotes(baseInput(makeSegments(300))), new RegExp(code))
    assert.equal(calls, 1)
  }
})

describe('local General meeting notes', () => {
  function local(output: string): FakeEngine {
    const engine = new FakeEngine()
    engine.id = 'local:fixture'
    engine.runRaw = async (system, prompt, emit) => {
      engine.calls.push({ system, prompt })
      emit?.(output)
      return { markdown: output, engine: engine.id, elapsedMs: 1 }
    }
    return engine
  }

  it('never publishes the unsupported assignment from the Windows 749 meeting', async () => {
    const facts = '# QA project schedule\n\n- The final confirmation number is 749.'
    const engine = local(
      facts +
        '\n\n## Next steps\n**You**\n- Confirm the project schedule.\n\n' +
        '## Action items\n- [ ] You — confirm project schedule with final confirmation number 749'
    )
    const input = {
      rawNotesMarkdown: 'Keep this QA note through re-transcription.',
      segments: [
        {
          speaker: 'You',
          text: 'Today we are reviewing the project schedule. The final confirmation number is 749.'
        }
      ]
    }
    const tokens: string[] = []
    const result = await engine.generateNotes(input, (t) => tokens.push(t))
    assert.equal(result.markdown, facts)
    assert.equal(tokens.join(''), facts)
  })

  it('keeps a real commitment only for its speaker and preserves explicit typed tasks', async () => {
    const actual = "- [ ] Priya Patel — I'll send the revised budget to Mia by Friday."
    const typed = '- [ ] Sam — Book room 7'
    const engine = local(
      [
        '# Budget',
        '',
        '## Action items',
        actual,
        actual.replace('Priya Patel', 'You'),
        actual.replace('Friday', 'Monday'),
        typed,
        '- [ ] You — Call the printer',
        '- [ ] You — Maybe we should call on Tuesday.',
        '- [ ] You — I will send it.'
      ].join('\n')
    )
    const result = await engine.generateNotes({
      templateId: 'general',
      rawNotesMarkdown: typed,
      segments: [
        { speaker: 'Priya Patel', text: 'Okay. I’ll send the revised budget to Mia by Friday.' },
        {
          speaker: 'You',
          text: 'Could someone call the printer? Maybe we should call on Tuesday. I never said I will send it.'
        }
      ]
    })
    assert.equal(result.markdown, ['# Budget', '', '## Action items', actual, typed].join('\n'))
  })

  it('ignores empty checkboxes and preserves real tasks with varied spacing and CRLF', async () => {
    const blank = '[ ] ' + ' \t'.repeat(4096)
    const valid = '1. [ ]\tBook room 7'
    const unrelated = '- [ ] Pat' + ' '.repeat(8192) + 'Call back'
    const engine = local(['# Plan', '## Action items', blank, unrelated, valid, '- [ ]'].join('\r\n'))
    const result = await engine.generateNotes({
      rawNotesMarkdown: [blank, '  * [ ]   Book room 7', 'Done', blank].join('\r\n'),
      segments: []
    })
    assert.equal(result.markdown, ['# Plan', '## Action items', valid].join('\n'))
  })

  it('checks a reduction against original speech, even when condensation invented a task', async () => {
    const engine = local(
      '# Status\n\nThe check arrived.\n\n## Action items\n- [ ] You — I will mail the check.'
    )
    engine.singlePassThresholdChars = 12
    const result = await engine.generateNotes(
      baseInput([{ speaker: 'You', text: 'The check arrived.' }])
    )
    assert.equal(result.markdown, '# Status\n\nThe check arrived.')
  })

  it('does not overwrite existing notes with an empty result when the entire answer is fabricated', async () => {
    const engine = local('## Action items\n- [ ] You — I will call today.')
    await assert.rejects(engine.generateNotes(baseInput([])), /no supported/i)
  })

  it('filters alternate task formatting and resumes the next section without losing its facts', async () => {
    const engine = local(
      [
        '# Delivery',
        '',
        '**Next steps:**',
        '- You: order a truck.',
        '',
        '## Details',
        'The truck arrives at noon.',
        '1. [ ] You — Schedule another delivery.',
        '- [x] You — Paid.'
      ].join('\n')
    )
    const result = await engine.generateNotes(
      baseInput([{ speaker: 'You', text: 'The truck arrives at noon.' }])
    )
    assert.equal(result.markdown, '# Delivery\n\n## Details\nThe truck arrives at noon.')
  })

  it('keeps grounded tasks with bold labels or quoted evidence, including names with hyphens', async () => {
    const engine = local('# Plan\n\n## Action items\n- [ ] **Min-Ji**: “I will email José.”')
    const result = await engine.generateNotes(
      baseInput([{ speaker: 'Min-Ji', text: 'I will email José.' }])
    )
    assert.match(result.markdown, /Min-Ji.*I will email José/)
  })

  it('does not filter custom templates or cloud notes', async () => {
    const output = '## Next steps\n- [ ] Ask Sam for the updated design.'
    const engine = local(output)
    const input = baseInput([])
    assert.equal((await engine.generateNotes({ ...input, templateId: 'standup' })).markdown, output)
    engine.id = 'cloud:fixture'
    assert.equal((await engine.generateNotes(input)).markdown, output)
  })
  it('does not mistake the meeting title for the action section', async () => {
    const facts = '# Next steps\n\n- The venue closes at ten.'
    const engine = local(facts + '\n\n## Action items\n- [ ] You — Book a room.')
    const result = await engine.generateNotes({
      title: 'Next steps',
      rawNotesMarkdown: '',
      segments: [{ speaker: 'You', text: 'The venue closes at ten.' }]
    })
    assert.equal(result.markdown, facts)
  })

  it('does not replace a meeting with only a title after filtering', async () => {
    const engine = local('# Delivery\n\n## Action items\n- [ ] You — Call the truck driver.')
    await assert.rejects(engine.generateNotes(baseInput([])), /no supported/i)
  })
})

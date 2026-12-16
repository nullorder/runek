import { describe, expect, it } from 'vitest'
import { validateWorld } from '../validate'
import {
  checkDialogue,
  chooseLine,
  type DialogueLine,
  lineAt,
  nextLine,
  resolveGoto,
} from './state'
import { type Conversation, DialogueHub } from './store'

const mara: DialogueLine[] = [
  'Oh, a visitor.',
  {
    say: 'Here for the map?',
    choices: [
      { id: 'map', label: 'Yes.', goto: 'map' },
      { id: 'bye', label: 'Just looking.', goto: 'end' },
      { id: 'hm', label: 'Hm.' },
    ],
  },
  'Take your time.',
  { id: 'map', say: 'Third shelf from the window.' },
]

describe('stepping through a conversation', () => {
  it('reads plain and full lines alike', () => {
    expect(lineAt(mara, 0)).toEqual({ say: 'Oh, a visitor.', choices: [] })
    expect(lineAt(mara, 3)).toEqual({ say: 'Third shelf from the window.', id: 'map', choices: [] })
    expect(lineAt(mara, 9)).toBeNull()
  })

  it('goes on line by line and ends after the last', () => {
    expect(nextLine(mara, { index: 0, echo: null })).toEqual({ index: 1, echo: null })
    expect(nextLine(mara, { index: 3, echo: 'Yes.' })).toBe('end')
  })

  it('jumps from a plain line with its own goto', () => {
    const menu: DialogueLine[] = [
      { id: 'ask', say: 'Anything else?', choices: [{ id: 'a', label: 'A' }] },
      { say: 'About A.', goto: 'ask' },
      { say: 'Done.', goto: 'end' },
      'Never.',
    ]
    expect(nextLine(menu, { index: 1, echo: 'A' })).toEqual({ index: 0, echo: null })
    expect(nextLine(menu, { index: 2, echo: null })).toBe('end')
    expect(checkDialogue(menu).map((i) => i.path.join('.'))).toEqual(['2', '3'])
    expect(checkDialogue([{ say: 'x', goto: 'gone' }])[0]).toMatchObject({ path: [0, 'goto'] })
  })

  it('waits on a line with answers', () => {
    const at = { index: 1, echo: null }
    expect(nextLine(mara, at)).toBe(at)
  })

  it('follows an answer: goto a line, goto end, or on to the next line', () => {
    const at = { index: 1, echo: null }
    expect(chooseLine(mara, at, 0)).toEqual({
      next: { index: 3, echo: 'Yes.' },
      picked: mara[1] && (mara[1] as { choices: unknown[] }).choices[0],
    })
    expect(chooseLine(mara, at, 1)?.next).toBe('end')
    expect(chooseLine(mara, at, 2)?.next).toEqual({ index: 2, echo: 'Hm.' })
    expect(chooseLine(mara, at, 5)).toBeNull()
    expect(chooseLine(mara, { index: 0, echo: null }, 0)).toBeNull()
  })

  it('resolves goto names', () => {
    expect(resolveGoto(mara, 'map')).toBe(3)
    expect(resolveGoto(mara, 'end')).toBe('end')
    expect(resolveGoto(mara, 'nope')).toBeNull()
  })
})

describe('checkDialogue', () => {
  it('passes a sound conversation', () => {
    expect(checkDialogue(mara)).toEqual([])
  })

  it('finds a goto to nowhere, a repeated id, a missing answer id, and a line nothing reaches', () => {
    const issues = checkDialogue([
      {
        say: 'Pick.',
        choices: [
          { id: 'a', label: 'A', goto: 'nowhere' },
          { id: '', label: 'B', goto: 'end' },
        ],
      },
      'Never said.',
      { id: 'x', say: 'One.' },
      { id: 'x', say: 'Two.' },
      { id: 'end', say: 'Reserved.' },
    ])
    expect(issues.map((i) => [i.path.join('.'), i.severity])).toEqual([
      ['3.id', 'error'],
      ['4.id', 'error'],
      ['0.choices.0.goto', 'error'],
      ['0.choices.1.id', 'error'],
      ['1', 'warning'],
    ])
  })

  it('runs from validateWorld on a node prop named dialogue, with the full path', () => {
    const schema = {
      Person: {
        kind: 'component' as const,
        props: {
          dialogue: {
            type: 'array' as const,
            items: {
              type: 'union' as const,
              variants: [{ type: 'string' as const }, { type: 'object' as const, ref: 'Line' }],
            },
            optional: true,
          },
        },
        defs: { Line: { props: {} } },
      },
    }
    const issues = validateWorld(
      {
        version: 1,
        nodes: [
          {
            type: 'Person',
            props: {
              dialogue: [{ say: 'Go?', choices: [{ id: 'go', label: 'Go', goto: 'gone' }] }],
            },
          },
        ],
      },
      schema,
    )
    expect(issues).toEqual([
      expect.objectContaining({
        path: ['nodes', 0, 'props', 'dialogue', 0, 'choices', 0, 'goto'],
        severity: 'error',
      }),
    ])
  })
})

describe('DialogueHub', () => {
  const talk = (say: string): Conversation => ({
    speaker: null,
    say,
    choices: [],
    echo: null,
    key: 'E',
    next() {},
    choose() {},
    close() {},
  })

  it('holds one conversation at a time, by whose it is', () => {
    const hub = new DialogueHub()
    const a = {}
    const b = {}
    let calls = 0
    hub.subscribe(() => calls++)
    expect(hub.show(a, talk('one'))).toBe(true)
    expect(hub.busy(b)).toBe(true)
    expect(hub.busy(a)).toBe(false)
    expect(hub.show(b, talk('two'))).toBe(false)
    expect(hub.snapshot()?.say).toBe('one')
    hub.hide(b)
    expect(hub.isOpen(a)).toBe(true)
    hub.hide(a)
    expect(hub.snapshot()).toBeNull()
    expect(hub.show(b, talk('two'))).toBe(true)
    expect(calls).toBe(3)
  })
})

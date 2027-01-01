// A conversation as plain data and the rules for stepping through it. No imports: `validateWorld`
// checks a world file's conversations with `checkDialogue`, from the React-free `data` entry.

/** One answer the player can pick. */
export interface DialogueChoice {
  /** Reported to `onSelect` when picked. */
  id: string
  /** What the player says, shown on the button. */
  label: string
  /** The `id` of the line to go to, or `"end"`. Unset: the line after this one. */
  goto?: string
}

/** One thing a figure says: the words alone, or the words with a name to jump to and answers to
 *  pick from (the conversation waits until one is picked). */
export type DialogueLine =
  | string
  | {
      /** The words. */
      say: string
      /** A name for this line, for an answer's `goto`. */
      id?: string
      /** Answers to pick from; the conversation waits until one is picked. */
      choices?: DialogueChoice[]
      /** Where to go after this line (one without answers): a line's `id`, or `"end"`. Unset: the
       *  next line. */
      goto?: string
    }

/** What happened in a conversation, for `onDialogue`. */
export type DialogueEvent =
  | { type: 'open'; index: number }
  | { type: 'line'; index: number; id?: string }
  | { type: 'choice'; id: string; index: number }
  | { type: 'close'; reason: DialogueCloseReason }

/** Why a conversation closed: it ran out of lines (or reached `"end"`), the player walked away, or
 *  closed it (Escape). */
export type DialogueCloseReason = 'end' | 'away' | 'cancel'

/** Where a conversation is: the line showing, and the answer that led to it (shown above it). */
export interface DialogueState {
  index: number
  /** The label of the answer just picked, or null. */
  echo: string | null
}

export interface NormalLine {
  say: string
  id?: string
  choices: DialogueChoice[]
  goto?: string
}

export function lineAt(lines: readonly DialogueLine[], index: number): NormalLine | null {
  const line = lines[index]
  if (line === undefined) return null
  if (typeof line === 'string') return { say: line, choices: [] }
  return { say: line.say, id: line.id, choices: line.choices ?? [], goto: line.goto }
}

/** Where `goto` leads: a line index, `'end'`, or null when it names no line. */
export function resolveGoto(lines: readonly DialogueLine[], goto: string): number | 'end' | null {
  if (goto === 'end') return 'end'
  const index = lines.findIndex((l) => typeof l === 'object' && l.id === goto)
  return index < 0 ? null : index
}

/** The step from a line with no choices: the next line, or the end. */
export function nextLine(
  lines: readonly DialogueLine[],
  state: DialogueState,
): DialogueState | 'end' {
  const line = lineAt(lines, state.index)
  if (!line || line.choices.length > 0) return state
  const index = line.goto === undefined ? state.index + 1 : resolveGoto(lines, line.goto)
  return typeof index === 'number' && index < lines.length ? { index, echo: null } : 'end'
}

/** The step from picking answer `choice` on the current line: where its `goto` leads (or the next
 *  line), with the answer as the echo. Null when there is no such answer. */
export function chooseLine(
  lines: readonly DialogueLine[],
  state: DialogueState,
  choice: number,
): { next: DialogueState | 'end'; picked: DialogueChoice } | null {
  const picked = lineAt(lines, state.index)?.choices[choice]
  if (!picked) return null
  const to = picked.goto === undefined ? state.index + 1 : resolveGoto(lines, picked.goto)
  if (to === 'end' || to === null || to >= lines.length) return { next: 'end', picked }
  return { next: { index: to, echo: picked.label }, picked }
}

export interface DialogueIssue {
  /** Within the `dialogue` array: `[2, "choices", 0, "goto"]`. */
  path: (string | number)[]
  message: string
  severity: 'error' | 'warning'
}

/** What's wrong with a conversation: a `goto` that names no line, an `id` used twice, choices with
 *  no `id`, and lines nothing leads to. */
export function checkDialogue(lines: readonly DialogueLine[]): DialogueIssue[] {
  const issues: DialogueIssue[] = []
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  const add = (path: DialogueIssue['path'], message: string) =>
    issues.push({ path, message, severity: 'error' })
  for (const [index, value] of (lines as readonly unknown[]).entries()) {
    if (typeof value === 'string') continue
    if (!record(value)) {
      add([index], 'A line is a string or an object with "say".')
      continue
    }
    if (value.id !== undefined && typeof value.id !== 'string')
      add([index, 'id'], 'A line id is a string.')
    if (value.goto !== undefined && typeof value.goto !== 'string')
      add([index, 'goto'], 'A goto is a string.')
    if (value.choices === undefined) continue
    if (!Array.isArray(value.choices)) {
      add([index, 'choices'], 'Choices are a list of answers.')
      continue
    }
    for (const [choiceIndex, choice] of value.choices.entries()) {
      const path = [index, 'choices', choiceIndex]
      if (!record(choice)) {
        add(path, 'An answer is an object with "id" and "label".')
        continue
      }
      if (typeof choice.label !== 'string')
        add([...path, 'label'], 'An answer needs a string "label".')
      if (choice.goto !== undefined && typeof choice.goto !== 'string')
        add([...path, 'goto'], 'A goto is a string.')
    }
  }
  // The graph checks below assume lines and choices have their declared shape. Report malformed
  // inputs first, without navigating them or hiding an exception from the caller.
  if (issues.length) return issues
  const ids = new Map<string, number>()
  lines.forEach((line, i) => {
    if (typeof line === 'string') return
    if (typeof line.say !== 'string')
      issues.push({
        path: [i, 'say'],
        message: 'A line needs "say": the words.',
        severity: 'error',
      })
    if (line.id === undefined) return
    if (line.id === 'end')
      issues.push({
        path: [i, 'id'],
        message: '"end" is reserved: it ends the conversation.',
        severity: 'error',
      })
    else if (ids.has(line.id))
      issues.push({
        path: [i, 'id'],
        message: `The id "${line.id}" is already line ${ids.get(line.id)}.`,
        severity: 'error',
      })
    else ids.set(line.id, i)
  })

  const reached = new Set<number>([0])
  lines.forEach((line, i) => {
    const choices = typeof line === 'object' ? (line.choices ?? []) : []
    if (choices.length === 0) {
      const goto = typeof line === 'object' ? line.goto : undefined
      if (goto === undefined) reached.add(i + 1)
      else {
        const to = resolveGoto(lines, goto)
        if (to === null)
          issues.push({
            path: [i, 'goto'],
            message: `No line has the id "${goto}". Give one an "id", or use "end".`,
            severity: 'error',
          })
        else if (to !== 'end') reached.add(to)
      }
      return
    }
    const seen = new Set<string>()
    choices.forEach((choice, c) => {
      if (typeof choice.id !== 'string' || choice.id === '')
        issues.push({
          path: [i, 'choices', c, 'id'],
          message: 'An answer needs an "id" (what onSelect hears).',
          severity: 'error',
        })
      else if (seen.has(choice.id))
        issues.push({
          path: [i, 'choices', c, 'id'],
          message: `Two answers here use the id "${choice.id}".`,
          severity: 'warning',
        })
      else seen.add(choice.id)
      if (choice.goto === undefined) {
        reached.add(i + 1)
        return
      }
      const to = resolveGoto(lines, choice.goto)
      if (to === null)
        issues.push({
          path: [i, 'choices', c, 'goto'],
          message: `No line has the id "${choice.goto}". Give one an "id", or use "end".`,
          severity: 'error',
        })
      else if (to !== 'end') reached.add(to)
    })
  })
  lines.forEach((_, i) => {
    if (!reached.has(i))
      issues.push({
        path: [i],
        message:
          'Nothing leads to this line: the one before it ends or jumps elsewhere, and no goto names it.',
        severity: 'warning',
      })
  })
  return issues
}

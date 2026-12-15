/**
 * Tokenizer of the teaching Python subset used in the SPIKE Prime labs
 * (lib/labs/python). Indentation becomes INDENT / DEDENT tokens, brackets
 * join lines, comments are dropped. Pure functions: no DOM, no eval.
 */

export type TokKind = 'name' | 'num' | 'str' | 'fstr' | 'op' | 'newline' | 'indent' | 'dedent' | 'eof'

export interface Token {
  kind: TokKind
  value: string
  line: number
  col: number
}

export class PySyntaxError extends Error {
  constructor(
    readonly code: string,
    readonly line: number,
    readonly detail = '',
  ) {
    super(`${code} at line ${line}${detail ? `: ${detail}` : ''}`)
  }
}

const OPS3 = ['**=', '//=', '...']
const OPS2 = ['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '//', '**', '->']
const OPS1 = '+-*/%<>=()[]{},:.;'

export const MAX_SOURCE = 6000

export function tokenize(src: string): Token[] {
  if (src.length > MAX_SOURCE) throw new PySyntaxError('too_long', 1)
  const out: Token[] = []
  const lines = src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const indents = [0]
  let depth = 0
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln]
    const lineNo = ln + 1
    let i = 0
    if (depth === 0) {
      while (i < line.length && line[i] === ' ') i++
      const rest = line.slice(i)
      if (rest === '' || rest.startsWith('#')) continue
      const ind = i
      if (ind > indents[indents.length - 1]) {
        indents.push(ind)
        out.push({ kind: 'indent', value: '', line: lineNo, col: 0 })
      } else {
        while (ind < indents[indents.length - 1]) {
          indents.pop()
          out.push({ kind: 'dedent', value: '', line: lineNo, col: 0 })
        }
        if (ind !== indents[indents.length - 1]) throw new PySyntaxError('indent', lineNo)
      }
    }
    let joined = false
    while (i < line.length) {
      const c = line[i]
      if (c === ' ') {
        i++
        continue
      }
      if (c === '#') break
      if (c === '\\' && i === line.length - 1) {
        joined = true
        i++
        continue
      }
      const col = i
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] ?? ''))) {
        const m = /^(0[xX][0-9a-fA-F_]+|(?:\d[\d_]*)?\.?\d[\d_]*(?:[eE][+-]?\d+)?)/.exec(line.slice(i))
        if (!m) throw new PySyntaxError('number', lineNo)
        out.push({ kind: 'num', value: m[0].replace(/_/g, ''), line: lineNo, col })
        i += m[0].length
        continue
      }
      if (/[A-Za-z_]/.test(c)) {
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i))!
        const word = m[0]
        const q = line[i + word.length]
        if ((word === 'f' || word === 'F') && (q === '"' || q === "'")) {
          const [s, end] = readString(line, i + 1, lineNo)
          out.push({ kind: 'fstr', value: s, line: lineNo, col })
          i = end
          continue
        }
        out.push({ kind: 'name', value: word, line: lineNo, col })
        i += word.length
        continue
      }
      if (c === '"' || c === "'") {
        const [s, end] = readString(line, i, lineNo)
        out.push({ kind: 'str', value: s, line: lineNo, col })
        i = end
        continue
      }
      const three = line.slice(i, i + 3)
      const two = line.slice(i, i + 2)
      let op = ''
      if (OPS3.includes(three)) op = three
      else if (OPS2.includes(two)) op = two
      else if (OPS1.includes(c)) op = c
      else throw new PySyntaxError('char', lineNo, c)
      if (op === '(' || op === '[' || op === '{') depth++
      if (op === ')' || op === ']' || op === '}') depth = Math.max(0, depth - 1)
      out.push({ kind: 'op', value: op, line: lineNo, col })
      i += op.length
    }
    if (depth === 0 && !joined) {
      const last = out[out.length - 1]
      if (last && last.kind !== 'newline' && last.kind !== 'indent' && last.kind !== 'dedent') out.push({ kind: 'newline', value: '', line: lineNo, col: line.length })
    }
  }
  if (depth !== 0) throw new PySyntaxError('bracket', lines.length)
  const lastLine = lines.length
  while (indents.length > 1) {
    indents.pop()
    out.push({ kind: 'dedent', value: '', line: lastLine, col: 0 })
  }
  out.push({ kind: 'eof', value: '', line: lastLine, col: 0 })
  return out
}

function readString(line: string, start: number, lineNo: number): [string, number] {
  const q = line[start]
  let i = start + 1
  let s = ''
  while (i < line.length && line[i] !== q) {
    if (line[i] === '\\' && i + 1 < line.length) {
      const n = line[i + 1]
      s += n === 'n' ? '\n' : n === 't' ? '\t' : n
      i += 2
      continue
    }
    s += line[i]
    i++
  }
  if (line[i] !== q) throw new PySyntaxError('string', lineNo)
  return [s, i + 1]
}

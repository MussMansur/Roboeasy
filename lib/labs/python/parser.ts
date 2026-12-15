/**
 * Parser of the teaching Python subset (see ./runtime.ts for what runs).
 * Supported: import / from-import, def and async def (positional and
 * default parameters), return, if / elif / else, while, for … in, break,
 * continue, pass, global, assert, assignment (also a, b = …), += -= *= /=,
 * await, expressions with lists, tuples, dicts, indexing, attributes, calls
 * with keyword arguments, f-strings, conditional expressions.
 * Not supported (a clear error instead): classes, lambda, try, with, yield,
 * slices, decorators, comprehensions.
 */

import { PySyntaxError, type Token, tokenize } from './lexer'

export type Expr =
  | { k: 'num'; v: number; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'fstr'; parts: (string | Expr)[]; line: number }
  | { k: 'const'; v: boolean | null; line: number }
  | { k: 'name'; id: string; line: number }
  | { k: 'list'; items: Expr[]; line: number }
  | { k: 'tuple'; items: Expr[]; line: number }
  | { k: 'dict'; keys: Expr[]; values: Expr[]; line: number }
  | { k: 'index'; obj: Expr; index: Expr; line: number }
  | { k: 'attr'; obj: Expr; name: string; line: number }
  | { k: 'call'; fn: Expr; args: Expr[]; kwargs: { name: string; value: Expr }[]; line: number }
  | { k: 'bin'; op: string; a: Expr; b: Expr; line: number }
  | { k: 'unary'; op: string; a: Expr; line: number }
  | { k: 'bool'; op: 'and' | 'or'; a: Expr; b: Expr; line: number }
  | { k: 'cmp'; ops: string[]; items: Expr[]; line: number }
  | { k: 'ifexp'; test: Expr; a: Expr; b: Expr; line: number }
  | { k: 'await'; a: Expr; line: number }

export type Stmt =
  | { k: 'expr'; e: Expr; line: number }
  | { k: 'assign'; targets: Expr[]; value: Expr; line: number }
  | { k: 'aug'; target: Expr; op: string; value: Expr; line: number }
  | { k: 'if'; test: Expr; body: Stmt[]; orelse: Stmt[]; line: number }
  | { k: 'while'; test: Expr; body: Stmt[]; line: number }
  | { k: 'for'; target: Expr; iter: Expr; body: Stmt[]; line: number }
  | { k: 'def'; name: string; params: { name: string; def?: Expr }[]; body: Stmt[]; async: boolean; line: number }
  | { k: 'return'; value?: Expr; line: number }
  | { k: 'pass' | 'break' | 'continue'; line: number }
  | { k: 'import'; names: { name: string; as: string }[]; line: number }
  | { k: 'from'; module: string; names: { name: string; as: string }[]; line: number }
  | { k: 'global'; names: string[]; line: number }
  | { k: 'assert'; test: Expr; msg?: Expr; line: number }

const UNSUPPORTED = new Set(['class', 'lambda', 'try', 'except', 'finally', 'with', 'yield', 'del', 'raise', 'nonlocal'])
const MAX_DEPTH = 60

export function parse(src: string): Stmt[] {
  return new Parser(tokenize(src)).module()
}

class Parser {
  private i = 0
  private depth = 0
  constructor(private readonly toks: Token[]) {}

  private get t(): Token {
    return this.toks[this.i]
  }
  private peek(n = 1): Token {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)]
  }
  private next(): Token {
    return this.toks[this.i++]
  }
  private isOp(v: string): boolean {
    return this.t.kind === 'op' && this.t.value === v
  }
  private isName(v: string): boolean {
    return this.t.kind === 'name' && this.t.value === v
  }
  private expectOp(v: string): Token {
    if (!this.isOp(v)) throw new PySyntaxError('expected', this.t.line, v)
    return this.next()
  }
  private expectName(v?: string): string {
    if (this.t.kind !== 'name' || (v && this.t.value !== v)) throw new PySyntaxError('expected', this.t.line, v ?? 'name')
    return this.next().value
  }

  module(): Stmt[] {
    const out: Stmt[] = []
    while (this.t.kind !== 'eof') {
      if (this.t.kind === 'newline') {
        this.next()
        continue
      }
      if (this.t.kind === 'indent') throw new PySyntaxError('indent', this.t.line)
      out.push(...this.statement())
    }
    return out
  }

  private block(): Stmt[] {
    this.expectOp(':')
    if (this.t.kind !== 'newline') {
      const simple = this.simpleLine()
      return simple
    }
    this.next()
    const tk = (): string => this.t.kind
    if (tk() !== 'indent') throw new PySyntaxError('need_indent', this.t.line)
    this.next()
    const out: Stmt[] = []
    while (tk() !== 'dedent' && tk() !== 'eof') {
      if (tk() === 'newline') {
        this.next()
        continue
      }
      out.push(...this.statement())
    }
    if (tk() === 'dedent') this.next()
    return out
  }

  private statement(): Stmt[] {
    const t = this.t
    if (++this.depth > MAX_DEPTH) throw new PySyntaxError('too_deep', t.line)
    try {
      if (t.kind === 'name' && UNSUPPORTED.has(t.value)) throw new PySyntaxError('unsupported', t.line, t.value)
      if (t.kind === 'op' && t.value === '@') throw new PySyntaxError('unsupported', t.line, '@')
      if (this.isName('if')) return [this.ifStmt()]
      if (this.isName('while')) {
        this.next()
        const test = this.expr()
        return [{ k: 'while', test, body: this.block(), line: t.line }]
      }
      if (this.isName('for')) {
        this.next()
        const target = this.targetList()
        this.expectName('in')
        const iter = this.expr()
        return [{ k: 'for', target, iter, body: this.block(), line: t.line }]
      }
      if (this.isName('def') || (this.isName('async') && this.peek().value === 'def')) {
        const isAsync = this.isName('async')
        if (isAsync) this.next()
        this.next()
        const name = this.expectName()
        this.expectOp('(')
        const params: { name: string; def?: Expr }[] = []
        while (!this.isOp(')')) {
          const p = this.expectName()
          if (this.isOp('=')) {
            this.next()
            params.push({ name: p, def: this.expr() })
          } else params.push({ name: p })
          if (!this.isOp(')')) this.expectOp(',')
        }
        this.next()
        if (this.isOp('->')) {
          this.next()
          this.expr()
        }
        return [{ k: 'def', name, params, body: this.block(), async: isAsync, line: t.line }]
      }
      return this.simpleLine()
    } finally {
      this.depth--
    }
  }

  private ifStmt(): Stmt {
    const line = this.t.line
    this.next()
    const test = this.expr()
    const body = this.block()
    let orelse: Stmt[] = []
    if (this.isName('elif')) orelse = [this.ifStmt()]
    else if (this.isName('else')) {
      this.next()
      orelse = this.block()
    }
    return { k: 'if', test, body, orelse, line }
  }

  private simpleLine(): Stmt[] {
    const out = [this.simple()]
    while (this.isOp(';')) {
      this.next()
      if (this.t.kind === 'newline' || this.t.kind === 'eof') break
      out.push(this.simple())
    }
    if (this.t.kind === 'newline') this.next()
    else if (this.t.kind !== 'eof' && this.t.kind !== 'dedent') throw new PySyntaxError('unexpected', this.t.line, this.t.value)
    return out
  }

  private simple(): Stmt {
    const t = this.t
    const line = t.line
    if (t.kind === 'name' && UNSUPPORTED.has(t.value)) throw new PySyntaxError('unsupported', line, t.value)
    if (this.isName('pass') || this.isName('break') || this.isName('continue')) return { k: this.next().value as 'pass', line }
    if (this.isName('return')) {
      this.next()
      if (this.t.kind === 'newline' || this.isOp(';') || this.t.kind === 'eof') return { k: 'return', line }
      return { k: 'return', value: this.exprList(), line }
    }
    if (this.isName('global')) {
      this.next()
      const names = [this.expectName()]
      while (this.isOp(',')) {
        this.next()
        names.push(this.expectName())
      }
      return { k: 'global', names, line }
    }
    if (this.isName('assert')) {
      this.next()
      const test = this.expr()
      let msg: Expr | undefined
      if (this.isOp(',')) {
        this.next()
        msg = this.expr()
      }
      return { k: 'assert', test, msg, line }
    }
    if (this.isName('import')) {
      this.next()
      const names = [this.dotted()]
      while (this.isOp(',')) {
        this.next()
        names.push(this.dotted())
      }
      return { k: 'import', names, line }
    }
    if (this.isName('from')) {
      this.next()
      const module = this.dotted().name
      this.expectName('import')
      const paren = this.isOp('(')
      if (paren) this.next()
      const names: { name: string; as: string }[] = []
      do {
        if (this.isOp(',')) this.next()
        if (paren && this.isOp(')')) break
        const name = this.isOp('*') ? (this.next(), '*') : this.expectName()
        let as = name
        if (this.isName('as')) {
          this.next()
          as = this.expectName()
        }
        names.push({ name, as })
      } while (this.isOp(','))
      if (paren) this.expectOp(')')
      return { k: 'from', module, names, line }
    }
    const first = this.exprList()
    if (this.t.kind === 'op' && ['+=', '-=', '*=', '/=', '//=', '%=', '**='].includes(this.t.value)) {
      const op = this.next().value.slice(0, -1)
      checkTarget(first, line)
      return { k: 'aug', target: first, op, value: this.exprList(), line }
    }
    if (this.isOp('=')) {
      const targets = [first]
      let value: Expr = first
      while (this.isOp('=')) {
        this.next()
        value = this.exprList()
        targets.push(value)
      }
      targets.pop()
      for (const tg of targets) checkTarget(tg, line)
      return { k: 'assign', targets, value, line }
    }
    return { k: 'expr', e: first, line }
  }

  private dotted(): { name: string; as: string } {
    let name = this.expectName()
    while (this.isOp('.')) {
      this.next()
      name += `.${this.expectName()}`
    }
    let as = name
    if (this.isName('as')) {
      this.next()
      as = this.expectName()
    }
    return { name, as }
  }

  private targetList(): Expr {
    const line = this.t.line
    const items = [this.postfix()]
    while (this.isOp(',')) {
      this.next()
      if (this.isName('in')) break
      items.push(this.postfix())
    }
    const tg: Expr = items.length === 1 ? items[0] : { k: 'tuple', items, line }
    checkTarget(tg, line)
    return tg
  }

  private exprList(): Expr {
    const line = this.t.line
    const first = this.expr()
    if (!this.isOp(',')) return first
    const items = [first]
    while (this.isOp(',')) {
      this.next()
      if (this.t.kind === 'newline' || this.isOp('=') || this.isOp(')') || this.t.kind === 'eof') break
      items.push(this.expr())
    }
    return { k: 'tuple', items, line }
  }

  expr(): Expr {
    if (++this.depth > MAX_DEPTH) throw new PySyntaxError('too_deep', this.t.line)
    try {
      const line = this.t.line
      if (this.isName('lambda')) throw new PySyntaxError('unsupported', line, 'lambda')
      const a = this.orExpr()
      if (this.isName('if')) {
        this.next()
        const test = this.orExpr()
        this.expectName('else')
        const b = this.expr()
        return { k: 'ifexp', test, a, b, line }
      }
      return a
    } finally {
      this.depth--
    }
  }

  private orExpr(): Expr {
    let a = this.andExpr()
    while (this.isName('or')) {
      const line = this.next().line
      a = { k: 'bool', op: 'or', a, b: this.andExpr(), line }
    }
    return a
  }
  private andExpr(): Expr {
    let a = this.notExpr()
    while (this.isName('and')) {
      const line = this.next().line
      a = { k: 'bool', op: 'and', a, b: this.notExpr(), line }
    }
    return a
  }
  private notExpr(): Expr {
    if (this.isName('not')) {
      const line = this.next().line
      return { k: 'unary', op: 'not', a: this.notExpr(), line }
    }
    return this.comparison()
  }
  private comparison(): Expr {
    const line = this.t.line
    const first = this.arith()
    const ops: string[] = []
    const items = [first]
    for (;;) {
      let op = ''
      if (this.t.kind === 'op' && ['<', '>', '==', '!=', '<=', '>='].includes(this.t.value)) op = this.next().value
      else if (this.isName('in')) op = (this.next(), 'in')
      else if (this.isName('not') && this.peek().value === 'in') op = (this.next(), this.next(), 'not in')
      else if (this.isName('is')) {
        this.next()
        op = this.isName('not') ? (this.next(), 'is not') : 'is'
      } else break
      ops.push(op)
      items.push(this.arith())
    }
    return ops.length ? { k: 'cmp', ops, items, line } : first
  }
  private arith(): Expr {
    let a = this.term()
    while (this.isOp('+') || this.isOp('-')) {
      const t = this.next()
      a = { k: 'bin', op: t.value, a, b: this.term(), line: t.line }
    }
    return a
  }
  private term(): Expr {
    let a = this.factor()
    while (this.isOp('*') || this.isOp('/') || this.isOp('//') || this.isOp('%')) {
      const t = this.next()
      a = { k: 'bin', op: t.value, a, b: this.factor(), line: t.line }
    }
    return a
  }
  private factor(): Expr {
    if (this.isOp('-') || this.isOp('+')) {
      const t = this.next()
      return { k: 'unary', op: t.value, a: this.factor(), line: t.line }
    }
    return this.power()
  }
  private power(): Expr {
    const a = this.awaitExpr()
    if (this.isOp('**')) {
      const t = this.next()
      return { k: 'bin', op: '**', a, b: this.factor(), line: t.line }
    }
    return a
  }
  private awaitExpr(): Expr {
    if (this.isName('await')) {
      const line = this.next().line
      return { k: 'await', a: this.postfix(), line }
    }
    return this.postfix()
  }
  private postfix(): Expr {
    let e = this.atom()
    for (;;) {
      const line = this.t.line
      if (this.isOp('.')) {
        this.next()
        e = { k: 'attr', obj: e, name: this.expectName(), line }
      } else if (this.isOp('(')) {
        this.next()
        const args: Expr[] = []
        const kwargs: { name: string; value: Expr }[] = []
        while (!this.isOp(')')) {
          if (this.t.kind === 'name' && this.peek().kind === 'op' && this.peek().value === '=') {
            const name = this.next().value
            this.next()
            kwargs.push({ name, value: this.expr() })
          } else {
            if (kwargs.length) throw new PySyntaxError('arg_order', line)
            if (this.isOp('*')) throw new PySyntaxError('unsupported', line, '*args')
            args.push(this.expr())
          }
          if (!this.isOp(')')) this.expectOp(',')
        }
        this.next()
        e = { k: 'call', fn: e, args, kwargs, line }
      } else if (this.isOp('[')) {
        this.next()
        if (this.isOp(':')) throw new PySyntaxError('unsupported', line, 'slice')
        const index = this.exprList()
        if (this.isOp(':')) throw new PySyntaxError('unsupported', line, 'slice')
        this.expectOp(']')
        e = { k: 'index', obj: e, index, line }
      } else return e
    }
  }
  private atom(): Expr {
    const t = this.t
    const line = t.line
    if (t.kind === 'num') {
      this.next()
      const v = t.value.startsWith('0x') || t.value.startsWith('0X') ? parseInt(t.value, 16) : Number(t.value)
      return { k: 'num', v, line }
    }
    if (t.kind === 'str') {
      this.next()
      let v = t.value
      while (this.t.kind === 'str') v += this.next().value
      return { k: 'str', v, line }
    }
    if (t.kind === 'fstr') {
      this.next()
      return { k: 'fstr', parts: fstringParts(t.value, line), line }
    }
    if (t.kind === 'name') {
      if (t.value === 'True' || t.value === 'False') return (this.next(), { k: 'const', v: t.value === 'True', line })
      if (t.value === 'None') return (this.next(), { k: 'const', v: null, line })
      if (UNSUPPORTED.has(t.value)) throw new PySyntaxError('unsupported', line, t.value)
      this.next()
      return { k: 'name', id: t.value, line }
    }
    if (this.isOp('(')) {
      this.next()
      if (this.isOp(')')) return (this.next(), { k: 'tuple', items: [], line })
      const first = this.expr()
      if (this.isName('for')) throw new PySyntaxError('unsupported', line, 'comprehension')
      if (this.isOp(')')) return (this.next(), first)
      const items = [first]
      while (this.isOp(',')) {
        this.next()
        if (this.isOp(')')) break
        items.push(this.expr())
      }
      this.expectOp(')')
      return { k: 'tuple', items, line }
    }
    if (this.isOp('[')) {
      this.next()
      const items: Expr[] = []
      while (!this.isOp(']')) {
        items.push(this.expr())
        if (this.isName('for')) throw new PySyntaxError('unsupported', line, 'comprehension')
        if (!this.isOp(']')) this.expectOp(',')
      }
      this.next()
      return { k: 'list', items, line }
    }
    if (this.isOp('{')) {
      this.next()
      const keys: Expr[] = []
      const values: Expr[] = []
      while (!this.isOp('}')) {
        keys.push(this.expr())
        this.expectOp(':')
        values.push(this.expr())
        if (!this.isOp('}')) this.expectOp(',')
      }
      this.next()
      return { k: 'dict', keys, values, line }
    }
    throw new PySyntaxError('unexpected', line, t.value || t.kind)
  }
}

function checkTarget(e: Expr, line: number) {
  if (e.k === 'name' || e.k === 'index' || e.k === 'attr') return
  if (e.k === 'tuple' || e.k === 'list') {
    e.items.forEach((x) => checkTarget(x, line))
    return
  }
  throw new PySyntaxError('bad_target', line)
}

/** Splits f"a {x} b {y:.1f}" into text and parsed expressions (format specs: .Nf only). */
function fstringParts(s: string, line: number): (string | Expr)[] {
  const parts: (string | Expr)[] = []
  let text = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '{' && s[i + 1] === '{') {
      text += '{'
      i++
      continue
    }
    if (c === '}' && s[i + 1] === '}') {
      text += '}'
      i++
      continue
    }
    if (c === '{') {
      const end = s.indexOf('}', i)
      if (end < 0) throw new PySyntaxError('string', line)
      let inner = s.slice(i + 1, end)
      let spec = ''
      const colon = inner.lastIndexOf(':')
      if (colon > 0 && /^\.\d+f$|^d$/.test(inner.slice(colon + 1))) {
        spec = inner.slice(colon + 1)
        inner = inner.slice(0, colon)
      }
      if (text) parts.push(text)
      text = ''
      const p = new Parser(tokenize(inner)).expr()
      parts.push(spec ? { k: 'call', fn: { k: 'name', id: '__fmt', line }, args: [p, { k: 'str', v: spec, line }], kwargs: [], line } : p)
      i = end
      continue
    }
    text += c
  }
  if (text) parts.push(text)
  return parts
}

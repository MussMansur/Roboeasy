import type { ReactNode } from 'react'

/**
 * Lesson text: paragraphs split by blank lines, "1. " numbered lists,
 * "- " bullet lists, simple "| a | b |" tables, **bold**, _italic_,
 * `code` and fenced code blocks (lines starting with + / - are shown as an
 * added / removed line of a patch). Deliberately tiny — lesson content never
 * contains HTML.
 */
function emphasis(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).flatMap((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return [<strong key={`${key}b${i}`}>{part.slice(2, -2)}</strong>]
    // _italic_ only between spaces / line edges, so snake_case words stay as they are.
    return part.split(/((?:^|(?<=\s))_[^_\n]+_(?=$|[\s.,;:!?)]))/g).map((p, j) =>
      p.length > 2 && p.startsWith('_') && p.endsWith('_') ? <em key={`${key}i${i}-${j}`}>{p.slice(1, -1)}</em> : p,
    )
  })
}

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`)/g).flatMap((part, i) =>
    part.length > 2 && part.startsWith('`') && part.endsWith('`')
      ? [
          <code key={`c${i}`} className="rounded-(--radius-xs) bg-surface-2 px-1 py-0.5 font-mono text-[0.9em]">
            {part.slice(1, -1)}
          </code>,
        ]
      : emphasis(part, `t${i}`),
  )
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())

function CodeBlock({ code }: { code: string }) {
  const lines = code.replace(/\n$/, '').split('\n')
  return (
    <pre className="my-3 overflow-x-auto rounded-(--radius-sm) bg-surface-2 p-3 font-mono text-[0.85em] leading-snug">
      <code>
        {lines.map((l, j) => (
          <span key={j} className={cnLine(l)}>
            {l || ' '}
          </span>
        ))}
      </code>
    </pre>
  )
}

const cnLine = (l: string) => (/^\+(?!\+)/.test(l) ? 'block bg-[color-mix(in_oklab,var(--color-success,#2e7d32)_18%,transparent)]' : /^-(?!-)/.test(l) ? 'block bg-[color-mix(in_oklab,var(--color-danger-bg)_90%,transparent)]' : 'block')

export function RichText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/```[^\n]*\n([\s\S]*?)```/g)
  return (
    <div className={className}>
      {parts.map((part, n) => (n % 2 === 1 ? <CodeBlock key={'code' + n} code={part} /> : <Blocks key={'text' + n} text={part} />))}
    </div>
  )
}

function Blocks({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/).filter((b) => b.trim() !== '')
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split('\n')
        if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|')) && /^\|?\s*:?-{2,}/.test(lines[1].trim())) {
          const head = cells(lines[0])
          const rows = lines.slice(2).map(cells)
          return (
            <div key={i} className="my-3 overflow-x-auto">
              <table className="w-full border-collapse text-[0.95em]">
                <thead>
                  <tr>
                    {head.map((c, j) => (
                      <th key={j} scope="col" className="border-b-(length:--stroke-thin) border-outline px-2 py-1 text-left font-extrabold">
                        {inline(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, k) => (
                    <tr key={k}>
                      {r.map((c, j) => (
                        <td key={j} className="border-b-(length:--stroke-thin) border-outline/40 px-2 py-1 align-top">
                          {inline(c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        if (lines.every((l) => /^\d+\.\s/.test(l)))
          return (
            <ol key={i} className="my-3 grid list-decimal gap-1 pl-6">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\d+\.\s/, ''))}</li>
              ))}
            </ol>
          )
        if (lines.every((l) => /^[-•]\s/.test(l)))
          return (
            <ul key={i} className="my-3 grid list-disc gap-1 pl-6">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^[-•]\s/, ''))}</li>
              ))}
            </ul>
          )
        return (
          <p key={i} className="my-3 leading-relaxed">
            {inline(block)}
          </p>
        )
      })}
    </>
  )
}

import katex from 'katex'
import 'katex/dist/katex.min.css'

export default function ProblemFormula({ latex }: { latex: string }) {
  const html = katex.renderToString(latex, { throwOnError: false, trust: false })
  return <span className="inline-block max-w-full overflow-x-auto align-middle" dangerouslySetInnerHTML={{ __html: html }} />
}

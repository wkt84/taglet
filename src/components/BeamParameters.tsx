import type { Parameter } from '../data/beamParameters'

function ParameterList({ parameters }: { parameters: Parameter[] }) {
  return (
    <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2">
      {parameters.map(({ name, values, calculated, problem }) => (
        <div key={name} className="contents">
          <dt className="text-slate-500">{name}</dt>
          <dd className={`min-w-0 break-words ${problem ? 'text-amber-700' : calculated ? 'italic' : ''}`}>
            {values.map((value, index) => (
              <div key={index}>{calculated && !problem && value !== '-' ? `${value} (calculated)` : value}</div>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

type Props = {
  title: string
  main: Parameter[]
  more: Parameter[]
}

export default function BeamParameters({ title, main, more }: Props) {
  return (
    <section aria-label={title}>
      <div className="mb-2 font-semibold">{title}</div>
      <ParameterList parameters={main} />
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-slate-600">More</summary>
        <div className="mt-2">
          <ParameterList parameters={more} />
        </div>
      </details>
    </section>
  )
}

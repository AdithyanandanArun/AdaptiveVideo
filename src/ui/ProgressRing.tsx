interface Props {
  label: string
  value?: number
}

// The outline fills like the perimeter of an ink stamp, with a native progress role.
export function ProgressRing({ label, value }: Props) {
  const percent = value === undefined ? undefined : Math.round(Math.min(1, Math.max(0, value)) * 100)
  return <div className="ui-progress-ring" role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <svg viewBox="0 0 40 40" aria-hidden="true" fill="none">
      <rect className="ui-ring-track" x="5" y="7" width="29" height="29" rx="2" />
      <rect className="ui-ring-fill" x="7" y="5" width="29" height="29" rx="2" pathLength="100"
        strokeDasharray={percent === undefined ? '18 82' : `${percent} 100`} />
    </svg>
  </div>
}

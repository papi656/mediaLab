import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

const MODES = ['system', 'light', 'dark'] as const
type Mode = (typeof MODES)[number]

const OPTIONS = [
  { mode: 'system', label: 'System', Icon: Monitor },
  { mode: 'light', label: 'Light', Icon: Sun },
  { mode: 'dark', label: 'Dark', Icon: Moon },
] as const

function isMode(value: string | undefined): value is Mode {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  // `theme` is undefined on the first render (next-themes reads storage in an
  // effect), which shows as "system" — the value the init script already applied.
  const mode: Mode = isMode(theme) ? theme : 'system'

  return (
    <SegmentedControl
      aria-label="Theme"
      value={mode}
      onValueChange={(next) => {
        if (next) setTheme(next)
      }}
    >
      <SegmentedControlIndicator />
      {OPTIONS.map(({ mode: value, label, Icon }) => (
        <SegmentedControlItem key={value} value={value}>
          <Icon aria-hidden="true" />
          {/* The name is the text, which agents and screen readers read even when
              it is only visually hidden on narrow screens. */}
          <span className="sr-only sm:not-sr-only sm:ml-1.5">{label}</span>
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

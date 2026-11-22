import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'next-themes'
import { describe, expect, test } from 'vitest'

import { ThemeToggle } from '@/components/theme-toggle'

function renderToggle() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <ThemeToggle />
    </ThemeProvider>,
  )
}

const item = (name: string) => screen.getByRole('radio', { name })

describe('ThemeToggle', () => {
  test('shows the three modes with one tab stop on the checked one', async () => {
    renderToggle()

    await waitFor(() => expect(item('Light').getAttribute('aria-checked')).toBe('true'))
    expect(item('System').getAttribute('aria-checked')).toBe('false')
    expect(item('Dark').getAttribute('aria-checked')).toBe('false')

    const stops = [item('System'), item('Light'), item('Dark')].filter(
      (el) => el.getAttribute('tabindex') === '0',
    )
    expect(stops).toHaveLength(1)
    expect(stops[0]).toBe(item('Light'))
  })

  test('applies the chosen mode to the document and remembers it', async () => {
    const user = userEvent.setup()
    renderToggle()
    await waitFor(() => expect(item('Light').getAttribute('aria-checked')).toBe('true'))

    await user.click(item('Dark'))
    await waitFor(() =>
      expect(document.documentElement.classList.contains('dark')).toBe(true),
    )

    await user.click(item('System'))
    await waitFor(() => expect(localStorage.getItem('theme')).toBe('system'))
    await waitFor(() =>
      expect(document.documentElement.classList.contains('dark')).toBe(false),
    )
  })

  test('arrow keys move the choice, as in a radio group', async () => {
    const user = userEvent.setup()
    renderToggle()
    await waitFor(() => expect(item('Light').getAttribute('aria-checked')).toBe('true'))

    item('Light').focus()
    await user.keyboard('{ArrowRight}')

    await waitFor(() => expect(item('Dark').getAttribute('aria-checked')).toBe('true'))
    expect(document.activeElement).toBe(item('Dark'))
  })
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import LoginPage from '@/routes/Login'

const mocks = vi.hoisted(() => ({ mutate: vi.fn() }))

vi.mock('@/lib/hooks', () => ({
  useLogin: () => ({ mutate: mocks.mutate, isPending: false, error: null }),
}))

describe('LoginPage', () => {
  test('signs in with the typed password', async () => {
    const user = userEvent.setup()
    render(<LoginPage />)

    await user.type(screen.getByLabelText('Password'), 'medialab-test')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(mocks.mutate).toHaveBeenCalledWith('medialab-test')
  })

  test('reveals the password without losing the caret', async () => {
    const user = userEvent.setup()
    render(<LoginPage />)

    const input = screen.getByLabelText<HTMLInputElement>('Password')
    await user.type(input, 'secret')
    expect(input.type).toBe('password')

    const toggle = screen.getByRole('button', { name: 'Show password' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await user.click(toggle)

    expect(input.type).toBe('text')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(input)

    await user.click(toggle)
    expect(input.type).toBe('password')
    expect(input.value).toBe('secret')
  })

  test('keeps Sign in disabled until a password is typed', async () => {
    const user = userEvent.setup()
    render(<LoginPage />)
    const submit = screen.getByRole('button', { name: 'Sign in' })
    expect(submit.hasAttribute('disabled')).toBe(true)

    await user.type(screen.getByLabelText('Password'), 'x')
    expect(submit.hasAttribute('disabled')).toBe(false)
  })
})

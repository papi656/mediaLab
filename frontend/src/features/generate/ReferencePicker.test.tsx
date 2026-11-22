import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { ReferencePicker } from '@/features/generate/ReferencePicker'
import type { Asset } from '@/lib/api'
import { asset } from '@/test/fixtures'

const mocks = vi.hoisted(() => ({ upload: vi.fn() }))

vi.mock('@/lib/hooks', () => ({
  useUploadReference: () => ({ mutateAsync: mocks.upload, isPending: false }),
}))

function Harness({
  maxRefs = 3,
  initial = [],
  onError,
}: {
  maxRefs?: number
  initial?: Asset[]
  onError?: (message: string) => void
}) {
  const [value, setValue] = useState<Asset[]>(initial)
  return (
    <ReferencePicker maxRefs={maxRefs} value={value} onChange={setValue} onError={onError} />
  )
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('file input missing')
  return input
}

beforeEach(() => {
  mocks.upload.mockReset()
})

describe('ReferencePicker', () => {
  test('uploads a chosen image and shows it as a reference', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mocks.upload.mockResolvedValue(asset('a1'))

    const { container } = render(<Harness />)
    const file = new File(['pixels'], 'panda.png', { type: 'image/png' })
    await user.upload(fileInput(container), file)

    await waitFor(() => expect(screen.getByAltText('reference 1')).toBeTruthy())
    expect(mocks.upload).toHaveBeenCalledTimes(1)
    expect(mocks.upload.mock.calls[0][0]).toBe(file)
    expect(screen.getByText('1 / 3')).toBeTruthy()
  })

  test('reports a file the picker does not accept instead of uploading it', async () => {
    // applyAccept: false so a text file reaches the component, which is what
    // rejects it; userEvent would otherwise drop it silently.
    const user = userEvent.setup({ pointerEventsCheck: 0, applyAccept: false })
    const onError = vi.fn()
    const { container } = render(<Harness onError={onError} />)

    await user.upload(
      fileInput(container),
      new File(['text'], 'notes.txt', { type: 'text/plain' }),
    )

    await waitFor(() => expect(onError).toHaveBeenCalled())
    expect(onError.mock.calls[0][0]).toMatch(/PNG, JPEG, WebP or GIF/)
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(screen.queryByAltText('reference 1')).toBeNull()
  })

  test('removes a reference from the job it belongs to', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    render(<Harness initial={[asset('a1')]} />)

    expect(screen.getByAltText('reference 1')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Remove reference 1' }))
    await waitFor(() => expect(screen.queryByAltText('reference 1')).toBeNull())
  })

  test('offers no trigger once the model cap is reached', () => {
    render(<Harness maxRefs={1} initial={[asset('a1')]} />)
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
    expect(screen.queryByText(/more allowed/)).toBeNull()
  })

  test('rejects the files past the model cap with the limit in the message', async () => {
    // applyAccept: false so a text file reaches the component, which is what
    // rejects it; userEvent would otherwise drop it silently.
    const user = userEvent.setup({ pointerEventsCheck: 0, applyAccept: false })
    const onError = vi.fn()
    mocks.upload.mockResolvedValue(asset('a2'))
    const { container } = render(<Harness maxRefs={1} onError={onError} />)

    await user.upload(fileInput(container), [
      new File(['a'], 'one.png', { type: 'image/png' }),
      new File(['b'], 'two.png', { type: 'image/png' }),
    ])

    await waitFor(() => expect(onError).toHaveBeenCalled())
    expect(onError.mock.calls[0][0]).toBe('Limit is 1 reference image(s)')
    expect(mocks.upload).toHaveBeenCalledTimes(1)
  })
})

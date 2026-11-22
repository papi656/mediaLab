import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { DEFAULT_PARAMS, ParamFields, type Params } from '@/features/generate/ParamFields'
import { caps } from '@/test/fixtures'

function Harness({ model }: { model: ReturnType<typeof caps> }) {
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS)
  return (
    <>
      <ParamFields
        caps={model}
        value={params}
        onChange={(patch) => setParams((current) => ({ ...current, ...patch }))}
      />
      <output data-testid="params">{JSON.stringify(params)}</output>
    </>
  )
}

const params = () => JSON.parse(screen.getByTestId('params').textContent ?? '{}') as Params

describe('ParamFields', () => {
  test('renders only the controls the model advertises', () => {
    render(<Harness model={caps()} />)
    expect(screen.queryByRole('textbox', { name: 'Images' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Seed' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Compression' })).toBeNull()
  })

  test('steps and clamps the image count to the model cap', async () => {
    const user = userEvent.setup()
    render(<Harness model={caps({ n: { min: 1, max: 4 } })} />)

    const images = screen.getByRole('textbox', { name: 'Images' })
    expect(images.getAttribute('value') ?? (images as HTMLInputElement).value).toBe('1')

    await user.click(screen.getByRole('button', { name: 'More images' }))
    await waitFor(() => expect(params().n).toBe(2))

    await user.clear(images)
    await user.type(images, '99')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(params().n).toBe(4))

    expect(screen.getByRole('button', { name: 'Fewer images' }).getAttribute('aria-disabled')).not.toBe('true')
  })

  test('disables each step button at its bound', async () => {
    const user = userEvent.setup()
    render(<Harness model={caps({ n: { min: 1, max: 2 } })} />)

    const decrease = screen.getByRole('button', { name: 'Fewer images' })
    const increase = screen.getByRole('button', { name: 'More images' })
    expect(decrease.getAttribute('aria-disabled')).toBe('true')
    expect(increase.getAttribute('aria-disabled')).not.toBe('true')

    await user.click(increase)
    await waitFor(() => expect(params().n).toBe(2))
    expect(increase.getAttribute('aria-disabled')).toBe('true')
    expect(decrease.getAttribute('aria-disabled')).not.toBe('true')

    await user.click(decrease)
    await waitFor(() => expect(params().n).toBe(1))
  })

  test('keeps the seed empty until a number is typed', async () => {
    const user = userEvent.setup()
    render(<Harness model={caps({ supports_seed: true })} />)

    const seed = screen.getByRole('textbox', { name: 'Seed' })
    expect(params().seed).toBeNull()

    await user.type(seed, '42')
    await waitFor(() => expect(params().seed).toBe(42))

    await user.clear(seed)
    await waitFor(() => expect(params().seed).toBeNull())
  })

  test('clamps compression to 0–100 and describes it in the field', async () => {
    const user = userEvent.setup()
    render(<Harness model={caps({ supports_compression: true })} />)

    const compression = screen.getByRole('textbox', { name: 'Compression' })
    await user.type(compression, '500')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(params().output_compression).toBe(100))
    expect(screen.getByText('0–100. Higher means a smaller file.')).toBeTruthy()
  })
})

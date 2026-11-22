import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { describe, expect, test, vi } from 'vitest'

import { DEFAULT_PARAMS, ParamFields, type Params } from '@/features/generate/ParamFields'
import { ReferencePicker } from '@/features/generate/ReferencePicker'
import { caps } from '@/test/fixtures'

vi.mock('@/lib/hooks', () => ({
  useUploadReference: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function Harness() {
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS)
  return (
    <>
      <ParamFields
        caps={caps({ n: { min: 1, max: 4 }, supports_seed: true, supports_compression: true })}
        value={params}
        onChange={(patch) => setParams((current) => ({ ...current, ...patch }))}
      />
      <ReferencePicker maxRefs={2} value={[]} onChange={() => {}} />
      <output data-testid="params">{JSON.stringify(params)}</output>
    </>
  )
}

const params = () => JSON.parse(screen.getByTestId('params').textContent ?? '{}') as Params

describe('agent bridge', () => {
  test('an agent can name and change every ui-sdk control', async () => {
    const agent = createAgent()
    render(<Harness />)

    const entries = agent.snapshot().filter((entry) => !entry.offPage)
    for (const entry of entries) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    }

    const labels = entries.map((entry) => entry.label)
    for (const label of ['Images', 'Seed', 'Compression', 'References']) {
      expect(labels, `${label} is missing from the snapshot`).toContain(label)
    }

    const result = await agent.act({
      steps: [
        { ref: 'Images', action: 'setValue', args: [3] },
        { ref: 'Seed', action: 'setValue', args: [42] },
      ],
    })
    expect(result.ok, result.error?.message).toBe(true)

    await waitFor(() => {
      expect(params().n).toBe(3)
      expect(params().seed).toBe(42)
    })
  })
})

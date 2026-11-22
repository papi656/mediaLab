import type { Asset, ModelCaps } from '@/lib/api'

export function caps(overrides: Partial<ModelCaps> = {}): ModelCaps {
  return {
    id: 'test/model',
    name: 'Test Model',
    description: '',
    input_modalities: ['text'],
    max_refs: 0,
    n: { min: 1, max: 1 },
    resolutions: [],
    aspect_ratios: [],
    formats: [],
    backgrounds: [],
    qualities: [],
    supports_compression: false,
    supports_seed: false,
    supports_size_flag: false,
    passthrough_keys: [],
    provider_tags: [],
    endpoint_count: 1,
    pricing: [],
    ...overrides,
  }
}

export function asset(id: string): Asset {
  return {
    id,
    role: 'input',
    content_type: 'image/png',
    bytes: 1024,
    width: 64,
    height: 64,
    created_at: '2026-01-01T00:00:00',
    url: `/api/assets/${id}`,
    download_url: `/api/assets/${id}/download`,
  }
}

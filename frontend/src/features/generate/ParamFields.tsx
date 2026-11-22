import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from '@ui-sdk/react/number-input'
import { Minus, Plus } from 'lucide-react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { ModelCaps } from '@/lib/api'

export type Params = {
  n: number
  aspect_ratio: string | null
  resolution: string | null
  output_format: string | null
  background: string | null
  quality: string | null
  seed: number | null
  output_compression: number | null
}

export const DEFAULT_PARAMS: Params = {
  n: 1,
  aspect_ratio: null,
  resolution: null,
  output_format: null,
  background: null,
  quality: null,
  seed: null,
  output_compression: null,
}

const UNSET = '__default__'

function SelectField({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: string | null
  options: string[]
  onChange: (value: string | null) => void
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value ?? UNSET}
        onValueChange={(next) => onChange(next === UNSET ? null : next)}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNSET}>Default</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/**
 * Every control here exists because the selected model advertises it.
 * A model that cannot do X never renders X at all.
 */
export function ParamFields({
  caps,
  value,
  onChange,
}: {
  caps: ModelCaps
  value: Params
  onChange: (patch: Partial<Params>) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {caps.aspect_ratios.length > 0 ? (
        <SelectField
          id="aspect_ratio"
          label="Aspect ratio"
          value={value.aspect_ratio}
          options={caps.aspect_ratios}
          onChange={(aspect_ratio) => onChange({ aspect_ratio })}
        />
      ) : null}

      {caps.resolutions.length > 0 ? (
        <SelectField
          id="resolution"
          label="Resolution"
          value={value.resolution}
          options={caps.resolutions}
          onChange={(resolution) => onChange({ resolution })}
        />
      ) : null}

      {caps.formats.length > 0 ? (
        <SelectField
          id="output_format"
          label="Format"
          value={value.output_format}
          options={caps.formats}
          onChange={(output_format) => onChange({ output_format })}
        />
      ) : null}

      {caps.backgrounds.length > 0 ? (
        <SelectField
          id="background"
          label="Background"
          value={value.background}
          options={caps.backgrounds}
          onChange={(background) => onChange({ background })}
        />
      ) : null}

      {caps.qualities.length > 0 ? (
        <SelectField
          id="quality"
          label="Quality"
          value={value.quality}
          options={caps.qualities}
          onChange={(quality) => onChange({ quality })}
        />
      ) : null}

      {caps.n.max > 1 ? (
        <Field>
          <FieldLabel>Images</FieldLabel>
          <NumberInput
            value={value.n}
            min={caps.n.min}
            max={caps.n.max}
            onValueChange={(next) => onChange({ n: next ?? caps.n.min })}
          >
            <NumberInputGroup>
              <NumberInputDecrement aria-label="Fewer images">
                <Minus aria-hidden="true" />
              </NumberInputDecrement>
              <NumberInputControl />
              <NumberInputIncrement aria-label="More images">
                <Plus aria-hidden="true" />
              </NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
          <FieldDescription>
            {caps.n.min}–{caps.n.max} per request
          </FieldDescription>
        </Field>
      ) : null}

      {caps.supports_seed ? (
        <Field>
          <FieldLabel>Seed</FieldLabel>
          <NumberInput
            value={value.seed}
            onValueChange={(next) => onChange({ seed: next })}
          >
            <NumberInputGroup>
              <NumberInputControl placeholder="random" />
            </NumberInputGroup>
          </NumberInput>
        </Field>
      ) : null}

      {caps.supports_compression ? (
        <Field>
          <FieldLabel>Compression</FieldLabel>
          <NumberInput
            value={value.output_compression}
            min={0}
            max={100}
            onValueChange={(next) => onChange({ output_compression: next })}
          >
            <NumberInputGroup>
              <NumberInputDecrement aria-label="Less compression">
                <Minus aria-hidden="true" />
              </NumberInputDecrement>
              <NumberInputControl placeholder="default" />
              <NumberInputIncrement aria-label="More compression">
                <Plus aria-hidden="true" />
              </NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
          <FieldDescription>0–100. Higher means a smaller file.</FieldDescription>
        </Field>
      ) : null}
    </div>
  )
}

import { useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
  FileInputTrigger,
  type FileRejection,
} from '@ui-sdk/react/file-input'

import { Button } from '@/components/ui/button'
import type { Asset } from '@/lib/api'
import { useUploadReference } from '@/lib/hooks'

const ACCEPT = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

function rejectionMessage(rejected: readonly FileRejection[], maxRefs: number): string {
  const reasons = new Set(rejected.flatMap((entry) => entry.reasons))
  if (reasons.has('too-many-files')) return `Limit is ${maxRefs} reference image(s)`
  if (reasons.has('file-too-large')) return 'That image is too large'
  return 'Only PNG, JPEG, WebP or GIF images are accepted'
}

/**
 * Rendered only when the selected model accepts references.
 * The limit is the model's own `input_references` max, not a guess.
 */
export function ReferencePicker({
  maxRefs,
  value,
  onChange,
  onError,
}: {
  maxRefs: number
  value: Asset[]
  onChange: (next: Asset[]) => void
  onError?: (message: string) => void
}) {
  // The files live on the server, so the picker is only a chooser: each batch is
  // uploaded and then cleared, and the thumbnails come from the assets we get back.
  const [chooser] = useState(createFileInputController)
  const upload = useUploadReference()

  if (maxRefs <= 0) return null

  const remaining = maxRefs - value.length

  const addFiles = async (files: readonly File[]) => {
    const accepted: Asset[] = []
    for (const file of files) {
      try {
        accepted.push(await upload.mutateAsync(file))
      } catch (error) {
        onError?.(error instanceof Error ? error.message : 'Upload failed')
        break
      }
    }
    if (accepted.length) onChange([...value, ...accepted])
    chooser.clear()
  }

  return (
    <FileInput
      controller={chooser}
      className="w-full max-w-none"
      aria-label="References"
      multiple
      accept={ACCEPT}
      maxFiles={Math.max(remaining, 1)}
      disabled={upload.isPending}
      onValueChange={(_files, details) => {
        if (details.added?.length) void addFiles(details.added)
      }}
      onReject={(rejected) => onError?.(rejectionMessage(rejected, maxRefs))}
    >
      <FileInputDropzone className="grid gap-2 rounded-lg border-0 p-0 text-left text-foreground data-dragging:bg-muted/50">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">Reference images</span>
          <span className="text-xs text-muted-foreground">
            {value.length} / {maxRefs}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {value.map((asset, index) => (
            <div
              key={asset.id}
              className="group relative size-20 overflow-hidden rounded-md border"
            >
              <img
                src={asset.url}
                alt={`reference ${index + 1}`}
                className="size-full object-cover"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove reference ${index + 1}`}
                onClick={() => onChange(value.filter((a) => a.id !== asset.id))}
                className="absolute right-1 top-1 rounded-full bg-background/90 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X />
              </Button>
            </div>
          ))}

          {remaining > 0 ? (
            <FileInputTrigger className="flex size-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-input text-sm hover:bg-muted data-dragging:border-ring data-dragging:bg-muted">
              <ImagePlus className="size-4" aria-hidden="true" />
              <span className="text-xs">{upload.isPending ? 'Uploading…' : 'Add'}</span>
            </FileInputTrigger>
          ) : null}
        </div>

        {remaining > 0 ? (
          <p className="text-xs text-muted-foreground">
            Drag, drop, paste or browse — {remaining} more allowed
          </p>
        ) : null}
      </FileInputDropzone>
    </FileInput>
  )
}

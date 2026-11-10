'use client';

import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, Reorder, motion, useDragControls } from 'framer-motion';
import { AlertCircle, ArrowDown, ArrowUp, GripVertical, ImagePlus, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ProductImage } from '@/components/ui/ProductImage';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { cartLine, overlay } from '@/lib/motion';
import { api, errorMessage, isApiError } from '@/services';
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_MAX_COUNT, PRODUCT_IMAGE_TYPES, type ProductImage as ProductImageValue } from '@/validators/product';

export interface ImageUploaderProps {
  value: ProductImageValue[];
  onChange: (images: ProductImageValue[]) => void;
  /** Per-image field errors from the form (alt text). */
  errors?: ({ alt?: { message?: string }; url?: { message?: string } } | undefined)[];
  /** True while any file is still uploading, so the form can hold its submit. */
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  disabledReason?: string;
}

interface Upload {
  id: string;
  file: File;
  preview: string;
  progress: number;
  error?: string;
  controller: AbortController;
}

const MB = 1024 * 1024;
const TYPE_LABEL = 'JPG, PNG or WebP';

/** Client-side checks; the server repeats them (api-contract §3.4). */
function rejectReason(file: File): string | null {
  if (!(PRODUCT_IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name} isn’t a ${TYPE_LABEL} photo.`;
  if (file.size > PRODUCT_IMAGE_MAX_BYTES) return `${file.name} is ${(file.size / MB).toFixed(1)} MB. Use photos of ${PRODUCT_IMAGE_MAX_BYTES / MB} MB or less.`;
  return null;
}

/**
 * Product photos (AD-03): pick or drop several files, see each upload's progress, then
 * reorder by dragging the handle or with the keyboard (arrow keys on the handle, or the
 * move buttons). The first photo is the primary one (D-102). Each photo needs alt text.
 */
export function ImageUploader({ value, onChange, errors, onBusyChange, disabled, disabledReason }: ImageUploaderProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  // Latest images for upload callbacks that resolve after later edits.
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const busy = uploads.some((u) => !u.error);
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  // Cancel in-flight uploads and free previews when the form goes away.
  const uploadsRef = useRef(uploads);
  useEffect(() => {
    uploadsRef.current = uploads;
  }, [uploads]);
  useEffect(
    () => () => {
      for (const u of uploadsRef.current) {
        u.controller.abort();
        URL.revokeObjectURL(u.preview);
      }
    },
    []
  );

  const room = PRODUCT_IMAGE_MAX_COUNT - value.length - uploads.length;

  function start(upload: Upload) {
    api.products
      .uploadImage(upload.file, {
        signal: upload.controller.signal,
        onProgress: (progress) => setUploads((us) => us.map((u) => (u.id === upload.id ? { ...u, progress } : u))),
      })
      .then(({ image }) => {
        URL.revokeObjectURL(upload.preview);
        setUploads((us) => us.filter((u) => u.id !== upload.id));
        // Several uploads can finish before the next render: update the ref now so none is lost.
        const next = [...valueRef.current, { url: image.url, alt: '' }];
        valueRef.current = next;
        onChange(next);
        setAnnouncement(`${upload.file.name} uploaded. Add a description for it.`);
      })
      .catch((e: unknown) => {
        if (isApiError(e, 'ABORTED')) return;
        setUploads((us) => us.map((u) => (u.id === upload.id ? { ...u, error: errorMessage(e) } : u)));
      });
  }

  function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    const problems: string[] = [];
    const accepted: Upload[] = [];
    for (const file of list) {
      const reason = rejectReason(file);
      if (reason) problems.push(reason);
      else if (accepted.length >= room) problems.push(`${file.name} wasn’t added: a product can have ${PRODUCT_IMAGE_MAX_COUNT} photos.`);
      else accepted.push({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file), progress: 0, controller: new AbortController() });
    }
    setRejected(problems);
    if (accepted.length) {
      setUploads((us) => [...us, ...accepted]);
      accepted.forEach(start);
      setAnnouncement(`Uploading ${accepted.length} ${accepted.length === 1 ? 'photo' : 'photos'}.`);
    }
  }

  function cancel(u: Upload) {
    u.controller.abort();
    URL.revokeObjectURL(u.preview);
    setUploads((us) => us.filter((x) => x.id !== u.id));
  }

  function retry(u: Upload) {
    const next = { ...u, error: undefined, progress: 0, controller: new AbortController() };
    setUploads((us) => us.map((x) => (x.id === u.id ? next : x)));
    start(next);
  }

  function move(from: number, to: number, focus: 'handle' | 'up' | 'down' = 'handle') {
    if (to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
    setAnnouncement(`Photo moved to position ${to + 1} of ${value.length}.${to === 0 ? ' It’s now the primary photo.' : ''}`);
    // Keep focus on the moved photo's control so repeated presses keep moving it.
    requestAnimationFrame(() => {
      const row = listRef.current?.children[to];
      const target = focus === 'handle' ? row?.querySelector<HTMLElement>('[data-handle]') : row?.querySelector<HTMLElement>(`[data-move="${focus}"]:not([disabled])`) ?? row?.querySelector<HTMLElement>('[data-handle]');
      target?.focus();
    });
  }

  function remove(i: number) {
    onChange(value.filter((_, j) => j !== i));
    setAnnouncement(`Photo ${i + 1} removed.`);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (!disabled && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes('Files')) setDragOver(true);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center gap-3 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors duration-fast',
          dragOver ? 'border-ink bg-surface-hover' : 'border-line-strong bg-surface-muted',
          disabled && 'opacity-60'
        )}
      >
        <ImagePlus className="size-8 text-fg-subtle" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-fg">{dragOver ? 'Drop the photos to upload them' : 'Drag photos here, or choose them'}</p>
          <p id={`${inputId}-rules`} className="text-sm text-fg-subtle">
            {TYPE_LABEL}, up to {PRODUCT_IMAGE_MAX_BYTES / MB} MB each, {PRODUCT_IMAGE_MAX_COUNT} photos per product. Portrait (3:4) looks best.
          </p>
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={PRODUCT_IMAGE_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<ImagePlus className="size-4" />}
          onClick={() => inputRef.current?.click()}
          disabled={disabled || room <= 0}
          disabledReason={disabled ? disabledReason : `A product can have ${PRODUCT_IMAGE_MAX_COUNT} photos. Remove one to add another.`}
          aria-describedby={`${inputId}-rules`}
        >
          Choose photos
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {rejected.length > 0 && (
          <motion.div key="rejected" variants={overlay} initial="hidden" animate="show" exit="exit">
            <Alert
              tone="warning"
              title={rejected.length === 1 ? 'One file wasn’t added' : `${rejected.length} files weren’t added`}
              action={
                <Button type="button" variant="ghost" size="sm" onClick={() => setRejected([])}>
                  Dismiss
                </Button>
              }
            >
              <ul className="list-disc pl-5">
                {rejected.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </Alert>
          </motion.div>
        )}
      </AnimatePresence>

      {value.length > 0 && (
        <Reorder.Group as="ol" ref={listRef} axis="y" values={value} onReorder={onChange} className="flex flex-col gap-2" aria-label="Product photos, in display order">
          {value.map((img, i) => (
            <PhotoRow
              key={img.url}
              image={img}
              index={i}
              count={value.length}
              error={errors?.[i]?.alt?.message ?? errors?.[i]?.url?.message}
              disabled={disabled}
              onAltChange={(alt) => onChange(value.map((x, j) => (j === i ? { ...x, alt } : x)))}
              onMove={move}
              onRemove={() => remove(i)}
            />
          ))}
        </Reorder.Group>
      )}

      {uploads.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploading">
          <AnimatePresence initial={false}>
            {uploads.map((u) => (
              <motion.li key={u.id} variants={cartLine} initial="hidden" animate="show" exit="exit" className="flex items-center gap-3 rounded-md border border-line bg-surface p-2">
                <ProductImage src={u.preview} alt="" sizes="48px" className="w-12 shrink-0 rounded-sm" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <p className="truncate text-sm font-medium text-fg">{u.file.name}</p>
                  {u.error ? (
                    <p className="flex items-center gap-1.5 text-sm font-medium text-danger-text">
                      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                      <span className="sr-only">Error: </span>
                      {u.error}
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div
                        role="progressbar"
                        aria-label={`Uploading ${u.file.name}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(u.progress * 100)}
                        className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken"
                      >
                        <motion.div className="h-full origin-left rounded-full bg-ink" initial={false} animate={{ scaleX: u.progress }} transition={{ duration: 0.15 }} />
                      </div>
                      <span className="w-10 text-right text-xs tabular text-fg-subtle">{Math.round(u.progress * 100)}%</span>
                    </div>
                  )}
                </div>
                {u.error && <IconButton label={`Retry ${u.file.name}`} icon={<RotateCcw />} size="sm" onClick={() => retry(u)} />}
                <IconButton label={u.error ? `Remove ${u.file.name}` : `Cancel uploading ${u.file.name}`} icon={<X />} size="sm" onClick={() => cancel(u)} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

function PhotoRow({
  image,
  index,
  count,
  error,
  disabled,
  onAltChange,
  onMove,
  onRemove,
}: {
  image: ProductImageValue;
  index: number;
  count: number;
  error?: string;
  disabled?: boolean;
  onAltChange: (alt: string) => void;
  onMove: (from: number, to: number, focus?: 'handle' | 'up' | 'down') => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  const primary = index === 0;

  function onHandleKey(e: KeyboardEvent) {
    const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: count - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onMove(index, to);
  }

  return (
    <Reorder.Item value={image} dragListener={false} dragControls={controls} className="flex items-start gap-2 rounded-md border border-line bg-surface p-2 sm:items-center sm:gap-3">
      <button
        type="button"
        data-handle=""
        disabled={disabled || count < 2}
        onPointerDown={(e) => !disabled && controls.start(e)}
        onKeyDown={onHandleKey}
        aria-label={`Photo ${index + 1} of ${count}${primary ? ', primary' : ''}. Drag, or use the up and down arrow keys, to reorder.`}
        className={cn('inline-flex h-target w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-fg-subtle hover:text-fg active:cursor-grabbing disabled:cursor-default disabled:opacity-40', focusRing)}
      >
        <GripVertical className="size-5" aria-hidden="true" />
      </button>
      <ProductImage src={image.url} alt="" sizes="64px" className="w-16 shrink-0 rounded-sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-fg tabular">Photo {index + 1}</span>
          {primary ? (
            <Badge size="sm" tone="dark" icon={<Star />}>
              Primary
            </Badge>
          ) : (
            <Button type="button" variant="ghost" size="sm" leftIcon={<Star className="size-4" />} onClick={() => onMove(index, 0)} disabled={disabled}>
              Make primary
            </Button>
          )}
        </div>
        <FormField label={`Photo ${index + 1} description (alt text)`} hideLabel error={error} required>
          <Input value={image.alt} onChange={(e) => onAltChange(e.target.value)} placeholder="Describe the photo, e.g. “Ruby lehenga, back view”" maxLength={200} disabled={disabled} />
        </FormField>
      </div>
      <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
        <IconButton label={`Move photo ${index + 1} up`} icon={<ArrowUp />} size="sm" data-move="up" disabled={disabled || index === 0} onClick={() => onMove(index, index - 1, 'up')} />
        <IconButton label={`Move photo ${index + 1} down`} icon={<ArrowDown />} size="sm" data-move="down" disabled={disabled || index === count - 1} onClick={() => onMove(index, index + 1, 'down')} />
        <IconButton label={`Remove photo ${index + 1}`} icon={<Trash2 />} size="sm" disabled={disabled} onClick={onRemove} />
      </div>
    </Reorder.Item>
  );
}

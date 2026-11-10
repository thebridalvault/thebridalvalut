'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage, isApiError, type CategoryDTO } from '@/services';
import { categoryInputSchema, type CategoryInput } from '@/validators/category';
import { FieldGroup } from './shared';

/** Product categories (D-80): add, rename, and delete when no product uses them. */
export function CategoriesTab({ online }: { online: boolean }) {
  const { toast } = useToast();
  const { data, error, loading, reload } = useQuery('categories', () => api.categories.list());
  const [renaming, setRenaming] = useState<CategoryDTO | null>(null);
  const [deleting, setDeleting] = useState<CategoryDTO | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const add = useForm<CategoryInput>({ resolver: zodResolver(categoryInputSchema), defaultValues: { name: '' } });

  const onAdd = add.handleSubmit(async (input) => {
    try {
      const { category } = await api.categories.create(input);
      add.reset({ name: '' });
      toast({ tone: 'success', title: `Added “${category.name}”` });
      reload();
    } catch (e) {
      add.setError('name', { message: errorMessage(e) });
    }
  });

  const columns: DataTableColumn<CategoryDTO>[] = [
    { id: 'name', header: 'Category', sortValue: (c) => c.name, cell: (c) => <span className="font-medium">{c.name}</span> },
    {
      id: 'count',
      header: 'Products',
      align: 'right',
      sortValue: (c) => c.productCount,
      cell: (c) => <span className="tabular text-fg-secondary">{c.productCount}</span>,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      className: 'w-28',
      cell: (c) => (
        <span className="flex justify-end gap-1">
          <IconButton label={`Rename ${c.name}`} icon={<Pencil />} size="sm" disabled={!online} disabledReason="You’re offline." onClick={() => setRenaming(c)} />
          <IconButton
            label={`Delete ${c.name}`}
            icon={<Trash2 />}
            size="sm"
            disabled={!online || c.productCount > 0}
            disabledReason={c.productCount > 0 ? `${c.productCount} ${c.productCount === 1 ? 'product uses' : 'products use'} it. Move them first.` : 'You’re offline.'}
            onClick={() => setDeleting(c)}
          />
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <FieldGroup title="Add a category" description="Categories group products in the inventory, on the POS and on the kiosk.">
        <form noValidate onSubmit={onAdd} className="flex flex-wrap items-start gap-2">
          <FormField label="Category name" hideLabel error={add.formState.errors.name?.message} className="w-full sm:w-80">
            <Input placeholder="e.g. Sherwanis" {...add.register('name')} />
          </FormField>
          <Button type="submit" variant="dark" leftIcon={<Plus className="size-4" />} loading={add.formState.isSubmitting} disabled={!online} disabledReason="You’re offline.">
            Add category
          </Button>
        </form>
      </FieldGroup>

      <FieldGroup title="Categories" description="A category in use can be renamed but not deleted.">
        <DataTable
          caption="Categories"
          columns={columns}
          rows={data?.items ?? []}
          getRowId={(c) => c.id}
          loading={loading && !data}
          error={error ? { message: errorMessage(error), onRetry: reload } : null}
          pageSize={10}
          initialSort={{ columnId: 'name', direction: 'asc' }}
          empty={{ title: 'No categories yet', description: 'Add one above, such as Lehengas or Jewellery.' }}
        />
      </FieldGroup>

      <RenameModal category={renaming} onClose={() => setRenaming(null)} onSaved={(c) => { reload(); toast({ tone: 'success', title: `Renamed to “${c.name}”` }); }} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
        destructive
        title={deleting ? `Delete the “${deleting.name}” category?` : ''}
        description="No products use it. This can’t be undone, but you can add it again later."
        confirmLabel="Delete category"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api.categories.remove(deleting.id);
            toast({ tone: 'success', title: `Deleted “${deleting.name}”` });
            reload();
          } catch (e) {
            setDeleteError(errorMessage(e));
            if (isApiError(e, 'CATEGORY_IN_USE')) reload();
            throw e;
          }
        }}
      >
        {deleteError && <Alert tone="error">{deleteError}</Alert>}
      </ConfirmDialog>
    </div>
  );
}

function RenameModal({ category, onClose, onSaved }: { category: CategoryDTO | null; onClose: () => void; onSaved: (c: CategoryDTO) => void }) {
  return (
    <Modal open={category !== null} onOpenChange={(open) => !open && onClose()} title={category ? `Rename “${category.name}”` : 'Rename'} size="sm">
      {/* Keyed so the field starts from the chosen category each time. */}
      {category && <RenameForm key={category.id} category={category} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function RenameForm({ category, onClose, onSaved }: { category: CategoryDTO; onClose: () => void; onSaved: (c: CategoryDTO) => void }) {
  const { register, handleSubmit, setError, formState } = useForm<CategoryInput>({ resolver: zodResolver(categoryInputSchema), defaultValues: { name: category.name } });
  const submit = handleSubmit(async (input) => {
    try {
      const { category: saved } = await api.categories.update(category.id, input);
      onSaved(saved);
      onClose();
    } catch (e) {
      setError('name', { message: errorMessage(e) });
    }
  });
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4 pb-2">
      <FormField label="New name" error={formState.errors.name?.message} hint={category.productCount > 0 ? `${category.productCount} products move with it.` : undefined} required>
        <Input autoFocus {...register('name')} />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={formState.isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={formState.isSubmitting} loadingText="Saving">
          Save name
        </Button>
      </div>
    </form>
  );
}

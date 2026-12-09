'use client';

import { useState, type FormEvent } from 'react';
import type { CategoryView, MediaRef } from '@cosmospos/types';
import { categoryCreateSchema } from '@cosmospos/validation';
import { ImageUpload } from '../../../../components/menu/image-upload';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Select, Switch, Textarea } from '../../../../components/ui/form';
import { Drawer } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { confirmDiscard } from '../../../../lib/forms';
import { errorMessage, fieldErrors } from '../../../../lib/use-api';

export function CategoryDrawer({
  category,
  parents,
  onClose,
  onSaved,
  onDone,
}: {
  category: CategoryView | null;
  parents: CategoryView[];
  onClose: () => void;
  onSaved: (message: string | null) => Promise<void>;
  onDone: () => void;
}) {
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [image, setImage] = useState<MediaRef | null>(category?.image ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty =
    name !== (category?.name ?? '') ||
    description !== (category?.description ?? '') ||
    parentId !== (category?.parentId ?? '') ||
    isActive !== (category?.isActive ?? true);
  // A category with sub-categories cannot itself become a sub-category.
  const hasChildren = category ? parents.some((p) => p.parentId === category.id) : false;

  const close = () => {
    if (confirmDiscard(dirty)) onClose();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = {
      name,
      description: description || null,
      parentId: parentId || null,
      isActive,
    };
    const parsed = categoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      if (category) {
        await api(`/categories/${category.id}`, { method: 'PATCH', body: parsed.data });
        await onSaved('Kategori güncellendi.');
      } else {
        await api('/categories', { method: 'POST', body: parsed.data });
        await onSaved('Kategori eklendi.');
      }
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open
      onClose={close}
      title={category ? 'Kategoriyi düzenle' : 'Yeni kategori'}
      description="QR menüde ve POS'ta bu adla görünür."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={saving}>
            Vazgeç
          </Button>
          <Button type="submit" form="category-form" loading={saving}>
            Kaydet
          </Button>
        </div>
      }
    >
      <form id="category-form" onSubmit={submit} className="space-y-5" noValidate>
        {formError ? (
          <p role="alert" className="rounded-lg bg-danger/8 px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        ) : null}
        <FormField label="Kategori adı" required error={errors.name}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoFocus
            placeholder="ör. Ana Yemekler"
          />
        </FormField>
        <FormField
          label="Üst kategori"
          optional
          hint={
            hasChildren
              ? 'Alt kategorileri olan bir kategori başka bir kategorinin altına taşınamaz.'
              : 'Boş bırakırsanız ana kategori olur.'
          }
          error={errors.parentId}
        >
          <Select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            disabled={hasChildren}
          >
            <option value="">— Ana kategori —</option>
            {parents
              .filter((p) => !p.parentId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        </FormField>
        <FormField label="Açıklama" optional error={errors.description}>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={500}
          />
        </FormField>
        <Switch
          checked={isActive}
          onChange={setIsActive}
          label="Menüde göster"
          description="Kapalıysa kategori ve içindeki ürünler müşteriye gösterilmez."
        />
        {category ? (
          <FormField label="Kategori görseli" optional>
            <ImageUpload
              image={image}
              endpoint={`/categories/${category.id}/image`}
              alt={category.name}
              onChange={(img) => {
                setImage(img);
                void onSaved(null);
              }}
            />
          </FormField>
        ) : (
          <p className="text-xs text-muted">Görsel, kategori kaydedildikten sonra eklenebilir.</p>
        )}
      </form>
    </Drawer>
  );
}

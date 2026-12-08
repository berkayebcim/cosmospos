-- AlterTable
ALTER TABLE "files" ADD COLUMN     "height" INTEGER,
ADD COLUMN     "is_public" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "width" INTEGER;

-- Image dimensions are positive when known.
ALTER TABLE "files" ADD CONSTRAINT files_dimensions_positive
  CHECK ((width IS NULL OR width > 0) AND (height IS NULL OR height > 0));

-- One live category name per parent (case-insensitive); deleted categories free their name.
CREATE UNIQUE INDEX categories_unique_live_name
  ON categories (tenant_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE deleted_at IS NULL;

-- Menu values that cannot be negative.
ALTER TABLE products ADD CONSTRAINT products_weight_positive
  CHECK (weight_grams IS NULL OR weight_grams > 0);
ALTER TABLE product_variants ADD CONSTRAINT product_variants_weight_positive
  CHECK (weight_grams IS NULL OR weight_grams > 0);

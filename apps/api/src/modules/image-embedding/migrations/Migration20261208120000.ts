import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261208120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "image_embedding" ("id" text not null, "image_id" text not null, "product_id" text not null, "url" text not null, "model_version" text not null, "vector" jsonb null, "skip_reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "image_embedding_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_image_embedding_deleted_at" ON "image_embedding" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_image_embedding_image_id_unique" ON "image_embedding" ("image_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_image_embedding_product_id" ON "image_embedding" ("product_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "image_embedding" cascade;`);
  }

}

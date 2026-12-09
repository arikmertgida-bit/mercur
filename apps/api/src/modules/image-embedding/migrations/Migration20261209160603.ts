import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261209160603 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "image_embedding_pending" drop constraint if exists "image_embedding_pending_product_id_unique";`);
    this.addSql(`alter table if exists "image_embedding_pass" drop constraint if exists "image_embedding_pass_model_version_unique";`);
    this.addSql(`create table if not exists "image_embedding_pass" ("id" text not null, "model_version" text not null, "phase" text check ("phase" in ('products', 'sweep')) not null default 'products', "cursor" text null, "completed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "image_embedding_pass_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_image_embedding_pass_deleted_at" ON "image_embedding_pass" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_image_embedding_pass_model_version_unique" ON "image_embedding_pass" ("model_version") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "image_embedding_pending" ("id" text not null, "product_id" text not null, "reason" text check ("reason" in ('embed_failed', 'remove_failed')) not null, "marks" integer not null default 0, "attempts" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "image_embedding_pending_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_image_embedding_pending_deleted_at" ON "image_embedding_pending" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_image_embedding_pending_product_id_unique" ON "image_embedding_pending" ("product_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_image_embedding_pending_updated_at" ON "image_embedding_pending" ("updated_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "image_embedding_pass" cascade;`);

    this.addSql(`drop table if exists "image_embedding_pending" cascade;`);
  }

}

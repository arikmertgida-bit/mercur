import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "admin_user_grant" ("id" text not null, "user_id" text null, "invite_id" text null, "role_id" text check ("role_id" in ('role_admin_administration', 'role_admin_support', 'role_admin_catalog', 'role_admin_accounting')) not null, "custom_permissions" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "admin_user_grant_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_admin_user_grant_user_id_unique" ON "admin_user_grant" ("user_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_admin_user_grant_invite_id_unique" ON "admin_user_grant" ("invite_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_admin_user_grant_deleted_at" ON "admin_user_grant" ("deleted_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "admin_user_grant" cascade;`)
  }
}

import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_apps_scopes" AS ENUM('email', 'username');
  CREATE TYPE "public"."enum_app_permissions_scopes" AS ENUM('email', 'username');
  CREATE TABLE "apps_origins" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"origin" varchar NOT NULL
  );
  
  CREATE TABLE "apps_scopes" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_apps_scopes",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "apps" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"slug" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "app_permissions_scopes" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_app_permissions_scopes",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "app_permissions" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"user_id" integer NOT NULL,
  	"app_id" integer NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "users" ADD COLUMN "username" varchar;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "apps_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "app_permissions_id" integer;
  ALTER TABLE "apps_origins" ADD CONSTRAINT "apps_origins_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "apps_scopes" ADD CONSTRAINT "apps_scopes_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "app_permissions_scopes" ADD CONSTRAINT "app_permissions_scopes_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."app_permissions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "app_permissions" ADD CONSTRAINT "app_permissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "app_permissions" ADD CONSTRAINT "app_permissions_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "apps_origins_order_idx" ON "apps_origins" USING btree ("_order");
  CREATE INDEX "apps_origins_parent_id_idx" ON "apps_origins" USING btree ("_parent_id");
  CREATE INDEX "apps_scopes_order_idx" ON "apps_scopes" USING btree ("order");
  CREATE INDEX "apps_scopes_parent_idx" ON "apps_scopes" USING btree ("parent_id");
  CREATE UNIQUE INDEX "apps_slug_idx" ON "apps" USING btree ("slug");
  CREATE INDEX "apps_updated_at_idx" ON "apps" USING btree ("updated_at");
  CREATE INDEX "apps_created_at_idx" ON "apps" USING btree ("created_at");
  CREATE INDEX "app_permissions_scopes_order_idx" ON "app_permissions_scopes" USING btree ("order");
  CREATE INDEX "app_permissions_scopes_parent_idx" ON "app_permissions_scopes" USING btree ("parent_id");
  CREATE INDEX "app_permissions_user_idx" ON "app_permissions" USING btree ("user_id");
  CREATE INDEX "app_permissions_app_idx" ON "app_permissions" USING btree ("app_id");
  CREATE INDEX "app_permissions_updated_at_idx" ON "app_permissions" USING btree ("updated_at");
  CREATE INDEX "app_permissions_created_at_idx" ON "app_permissions" USING btree ("created_at");
  CREATE UNIQUE INDEX "user_app_idx" ON "app_permissions" USING btree ("user_id","app_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_apps_fk" FOREIGN KEY ("apps_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_app_permissions_fk" FOREIGN KEY ("app_permissions_id") REFERENCES "public"."app_permissions"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "users_username_idx" ON "users" USING btree ("username");
  CREATE INDEX "payload_locked_documents_rels_apps_id_idx" ON "payload_locked_documents_rels" USING btree ("apps_id");
  CREATE INDEX "payload_locked_documents_rels_app_permissions_id_idx" ON "payload_locked_documents_rels" USING btree ("app_permissions_id");`)

  await payload.create({
    collection: 'apps',
    data: {
      name: 'app-one',
      slug: 'app-one',
      origins: [{ origin: 'https://app-one-eta-three.vercel.app' }],
      scopes: ['email', 'username'],
    },
    req,
  })
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "apps_origins" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "apps_scopes" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "apps" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "app_permissions_scopes" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "app_permissions" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "apps_origins" CASCADE;
  DROP TABLE "apps_scopes" CASCADE;
  DROP TABLE "apps" CASCADE;
  DROP TABLE "app_permissions_scopes" CASCADE;
  DROP TABLE "app_permissions" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_apps_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_app_permissions_fk";
  
  DROP INDEX "users_username_idx";
  DROP INDEX "payload_locked_documents_rels_apps_id_idx";
  DROP INDEX "payload_locked_documents_rels_app_permissions_id_idx";
  ALTER TABLE "users" DROP COLUMN "username";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "apps_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "app_permissions_id";
  DROP TYPE "public"."enum_apps_scopes";
  DROP TYPE "public"."enum_app_permissions_scopes";`)
}

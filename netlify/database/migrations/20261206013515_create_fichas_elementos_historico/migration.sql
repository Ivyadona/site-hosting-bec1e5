CREATE TABLE "elementos" (
	"id" text PRIMARY KEY,
	"nome" text NOT NULL,
	"cor" text DEFAULT '#d9a552' NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"poder" text DEFAULT '' NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fichas" (
	"id" text PRIMARY KEY,
	"dono" text NOT NULL,
	"dono_nome" text DEFAULT '' NOT NULL,
	"d" jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "historico" (
	"id" serial PRIMARY KEY,
	"ficha_id" text NOT NULL,
	"quando" bigint NOT NULL,
	"autor" text NOT NULL,
	"autor_uid" text NOT NULL,
	"mestre" boolean DEFAULT false NOT NULL,
	"mudancas" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "fichas_dono_idx" ON "fichas" ("dono");--> statement-breakpoint
CREATE INDEX "historico_ficha_idx" ON "historico" ("ficha_id","quando");--> statement-breakpoint
ALTER TABLE "historico" ADD CONSTRAINT "historico_ficha_id_fichas_id_fkey" FOREIGN KEY ("ficha_id") REFERENCES "fichas"("id") ON DELETE CASCADE;
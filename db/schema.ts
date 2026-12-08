import { pgTable, text, jsonb, timestamp, bigint, boolean, serial, index } from "drizzle-orm/pg-core";

// Ficha de personagem. Os campos da ficha ficam em `d` (JSON), como no site original.
export const fichas = pgTable(
  "fichas",
  {
    id: text().primaryKey(),
    dono: text().notNull(), // id do usuário no Netlify Identity
    donoNome: text("dono_nome").notNull().default(""),
    d: jsonb().notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fichas_dono_idx").on(t.dono)],
);

// Elementos cadastrados pelo mestre.
export const elementos = pgTable("elementos", {
  id: text().primaryKey(),
  nome: text().notNull(),
  cor: text().notNull().default("#d9a552"),
  descricao: text().notNull().default(""),
  poder: text().notNull().default(""),
  foto: text().notNull().default(""), // data URL JPEG (no máximo 400 px)
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

// Histórico de edições de cada ficha (só o mestre lê; ninguém altera ou apaga).
export const historico = pgTable(
  "historico",
  {
    id: serial().primaryKey(),
    fichaId: text("ficha_id")
      .notNull()
      .references(() => fichas.id, { onDelete: "cascade" }),
    quando: bigint({ mode: "number" }).notNull(),
    autor: text().notNull(),
    autorUid: text("autor_uid").notNull(),
    mestre: boolean().notNull().default(false),
    mudancas: jsonb().notNull(),
  },
  (t) => [index("historico_ficha_idx").on(t.fichaId, t.quando)],
);

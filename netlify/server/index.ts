import { Hono, type Context as HonoContext } from "hono";
import { getCookie } from "hono/cookie";
import type { Config } from "@netlify/server";
import { count, desc, eq, sql, type AnyColumn } from "drizzle-orm";
import { db } from "../../db/index.js";
import { elementos, fichas, historico } from "../../db/schema.js";

/* ---------- Autenticação (Netlify Identity) ---------- */

type Usuario = { uid: string; nome: string; mestre: boolean };

// O token é validado pelo próprio Netlify Identity (endpoint /user), que também
// devolve os papéis atuais. Guardamos o resultado por pouco tempo para não
// consultar o Identity a cada atualização automática da tela.
const cache = new Map<string, { usuario: Usuario; ate: number }>();
const CACHE_MS = 30_000;

function tokenDaRequisicao(c: HonoContext): string | null {
  const h = c.req.header("authorization");
  if (h?.startsWith("Bearer ")) return h.slice(7);
  return getCookie(c, "nf_jwt") ?? null;
}

async function usuarioAtual(c: HonoContext): Promise<Usuario | null> {
  const token = tokenDaRequisicao(c);
  if (!token) return null;
  const guardado = cache.get(token);
  if (guardado && guardado.ate > Date.now()) return guardado.usuario;

  const url = new URL("/.netlify/identity/user", new URL(c.req.url).origin);
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    return null;
  }
  if (!res.ok) {
    cache.delete(token);
    return null;
  }
  const u = (await res.json()) as {
    id: string;
    email?: string;
    user_metadata?: { full_name?: string; name?: string };
    app_metadata?: { roles?: string[] };
  };
  const nome = (u.user_metadata?.full_name || u.user_metadata?.name || u.email?.split("@")[0] || "Viajante").slice(0, 30);
  const usuario: Usuario = { uid: u.id, nome, mestre: (u.app_metadata?.roles ?? []).includes("mestre") };

  if (cache.size > 500) cache.clear();
  cache.set(token, { usuario, ate: Date.now() + CACHE_MS });
  return usuario;
}

const app = new Hono<{ Variables: { usuario: Usuario } }>().basePath("/api");

app.use("*", async (c, next) => {
  const usuario = await usuarioAtual(c);
  if (!usuario) return c.json({ erro: "Faça login para continuar." }, 401);
  c.set("usuario", usuario);
  await next();
});

const soMestre = (c: HonoContext<{ Variables: { usuario: Usuario } }>) =>
  c.get("usuario").mestre ? null : c.json({ erro: "Só o mestre pode fazer isso." }, 403);

// Marca de tempo (em microssegundos) da última alteração, usada para saber se algo mudou.
const ultimaMudanca = (col: AnyColumn) =>
  sql<string>`coalesce((extract(epoch from max(${col})) * 1000000)::bigint, 0)::text`;

const novoId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);
const texto = (v: unknown, max: number) => String(v ?? "").slice(0, max);
// Foto do elemento: só aceita data URL de imagem e com tamanho limitado.
const fotoOk = (v: unknown) => {
  const s = String(v ?? "");
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 700_000 ? s : "";
};
const MAX_FICHA = 2_000_000; // caracteres de JSON (inclui o retrato)

/* ---------- Usuário ---------- */

app.get("/eu", (c) => c.json(c.get("usuario")));

/* ---------- Estado (fichas + elementos) ---------- */

// Devolve as listas só quando mudaram desde a versão que o navegador já tem.
app.get("/estado", async (c) => {
  const u = c.get("usuario");
  const filtro = u.mestre ? undefined : eq(fichas.dono, u.uid);

  const [[vf], [ve]] = await Promise.all([
    db.select({ n: count(), m: ultimaMudanca(fichas.atualizadoEm) }).from(fichas).where(filtro),
    db.select({ n: count(), m: ultimaMudanca(elementos.atualizadoEm) }).from(elementos),
  ]);
  const versaoFichas = `${vf.n}:${vf.m}`;
  const versaoElementos = `${ve.n}:${ve.m}`;

  const resposta: Record<string, unknown> = { vf: versaoFichas, ve: versaoElementos };
  if (c.req.query("vf") !== versaoFichas) {
    resposta.fichas = await db
      .select({ id: fichas.id, dono: fichas.dono, donoNome: fichas.donoNome, d: fichas.d })
      .from(fichas)
      .where(filtro);
  }
  if (c.req.query("ve") !== versaoElementos) {
    const lista = await db.select().from(elementos);
    resposta.elementos = lista.map((e) => ({ id: e.id, nome: e.nome, cor: e.cor, desc: e.descricao, poder: e.poder, foto: e.foto }));
  }
  return c.json(resposta, 200, { "Cache-Control": "no-store" });
});

/* ---------- Fichas ---------- */

async function fichaPermitida(id: string, u: Usuario) {
  const [f] = await db.select({ dono: fichas.dono }).from(fichas).where(eq(fichas.id, id));
  if (!f) return null;
  return u.mestre || f.dono === u.uid ? f : null;
}

app.post("/fichas", async (c) => {
  const u = c.get("usuario");
  const corpo = await c.req.json().catch(() => null);
  const d = corpo?.d;
  if (!d || typeof d !== "object" || Array.isArray(d)) return c.json({ erro: "Ficha inválida." }, 400);
  if (JSON.stringify(d).length > MAX_FICHA) return c.json({ erro: "Ficha grande demais." }, 413);
  const id = novoId();
  // O dono é sempre quem criou a ficha.
  await db.insert(fichas).values({ id, dono: u.uid, donoNome: u.nome, d });
  return c.json({ id }, 201);
});

app.patch("/fichas/:id", async (c) => {
  const u = c.get("usuario");
  const id = c.req.param("id");
  const corpo = await c.req.json().catch(() => null);
  const campos = corpo?.campos;
  if (!campos || typeof campos !== "object" || Array.isArray(campos)) return c.json({ erro: "Dados inválidos." }, 400);
  if (JSON.stringify(campos).length > MAX_FICHA) return c.json({ erro: "Ficha grande demais." }, 413);
  if (!(await fichaPermitida(id, u))) return c.json({ erro: "Ficha não encontrada." }, 404);

  const mudancas = (Array.isArray(corpo?.mudancas) ? corpo.mudancas : []).slice(0, 100).map((m: unknown) => texto(m, 400));

  await db.transaction(async (tx) => {
    await tx
      .update(fichas)
      .set({ d: sql`${fichas.d} || ${JSON.stringify(campos)}::jsonb`, atualizadoEm: new Date() })
      .where(eq(fichas.id, id));
    // Autor e papel vêm do login, nunca do navegador.
    await tx.insert(historico).values({
      fichaId: id,
      quando: Date.now(),
      autor: u.nome,
      autorUid: u.uid,
      mestre: u.mestre,
      mudancas,
    });
  });
  return c.json({ ok: true });
});

app.delete("/fichas/:id", async (c) => {
  const u = c.get("usuario");
  const id = c.req.param("id");
  if (!(await fichaPermitida(id, u))) return c.json({ erro: "Ficha não encontrada." }, 404);
  await db.delete(fichas).where(eq(fichas.id, id));
  return c.json({ ok: true });
});

app.get("/fichas/:id/historico", async (c) => {
  const negado = soMestre(c);
  if (negado) return negado;
  const lista = await db
    .select({
      quando: historico.quando,
      autor: historico.autor,
      autorUid: historico.autorUid,
      mestre: historico.mestre,
      mudancas: historico.mudancas,
    })
    .from(historico)
    .where(eq(historico.fichaId, c.req.param("id")))
    .orderBy(desc(historico.quando), desc(historico.id))
    .limit(100);
  return c.json(lista, 200, { "Cache-Control": "no-store" });
});

/* ---------- Elementos (só o mestre altera) ---------- */

app.post("/elementos", async (c) => {
  const negado = soMestre(c);
  if (negado) return negado;
  const e = await c.req.json().catch(() => null);
  if (!e || !String(e.nome ?? "").trim()) return c.json({ erro: "Dê um nome ao elemento." }, 400);
  const valores = {
    nome: texto(e.nome, 40),
    cor: /^#[0-9a-f]{6}$/i.test(e.cor) ? e.cor : "#d9a552",
    descricao: texto(e.desc, 5000),
    poder: texto(e.poder, 5000),
    foto: fotoOk(e.foto),
    atualizadoEm: new Date(),
  };
  const id = e.id ? texto(e.id, 40) : novoId();
  await db
    .insert(elementos)
    .values({ id, ...valores })
    .onConflictDoUpdate({ target: elementos.id, set: valores });
  return c.json({ id });
});

app.delete("/elementos/:id", async (c) => {
  const negado = soMestre(c);
  if (negado) return negado;
  await db.delete(elementos).where(eq(elementos.id, c.req.param("id")));
  return c.json({ ok: true });
});

app.notFound((c) => c.json({ erro: "Rota não encontrada." }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ erro: "Erro no servidor. Tente de novo." }, 500);
});

export default app;

export const config: Config = { path: "/api/*" };

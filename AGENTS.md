# AGENTS.md

## O que é
Site de fichas de RPG em português ("Histórias de um Tempo Extinto"). Originalmente usava Firebase; agora roda todo na Netlify: Identity para login, Netlify Database para os dados e Netlify Server para a API.

## Estrutura
- `index.html`: estilos (fontes embutidas em base64, por isso o arquivo é grande) e o contêiner `#app`. Não tem lógica.
- `src/main.js`: o app inteiro (renderização por template strings, eventos delegados por `data-a`). A camada de dados é `apiNetlify()`: todas as chamadas de rede passam por ela, e o resto do arquivo não sabe de onde vêm os dados.
- `netlify/server/index.ts`: API Hono em `/api/*` (`/eu`, `/estado`, `/fichas`, `/fichas/:id/historico`, `/elementos`).
- `db/schema.ts`: tabelas `fichas` (campos da ficha em JSONB `d`), `elementos` e `historico`. As migrações ficam em `netlify/database/migrations/` (gere com `npx drizzle-kit generate --name <nome>`; nunca edite uma migração já aplicada).

## Decisões que não são óbvias
- **Autenticação**: o navegador usa `@netlify/identity`, que grava o cookie `nf_jwt`. O servidor lê esse cookie (ou `Authorization: Bearer`) e o valida chamando `/.netlify/identity/user`, que também devolve os papéis atuais. O resultado fica em cache por 30 s.
- **Papel de mestre** = role `mestre` em `app_metadata.roles`. Por escolha do dono do site, quem marca "Sou mestre" no cadastro vira mestre: o navegador manda `user_metadata.mestre = true` e a função de evento `netlify/functions/identidade.mts` (`userSignup`) adiciona o papel quando a conta é confirmada. O dono também pode dar ou tirar o papel pelo painel do Identity. Fora do cadastro, o jogador não muda o próprio papel.
- **Permissões** (iguais às antigas regras do Firestore): o jogador só vê e edita as próprias fichas; o mestre vê e edita todas; só o mestre altera elementos e lê o histórico. Autor e papel do histórico são definidos pelo servidor, nunca pelo navegador.
- **Atualização em tempo quase real**: o navegador consulta `/api/estado?vf=&ve=` a cada 4 s (20 s com a aba em segundo plano). O servidor responde com versões (contagem + último `atualizado_em`) e só envia as listas quando algo mudou. Respostas que chegam durante uma gravação são descartadas (contador `geracao`).
- **Edição**: `PATCH /api/fichas/:id` faz merge raso em `d` (`d || campos::jsonb`) e grava o histórico na mesma transação.
- O retrato é uma data URL JPEG (no máximo 500 px) dentro de `d.retrato`. A foto do elemento segue o mesmo formato (no máximo 400 px) na coluna `elementos.foto`; o servidor só aceita data URL de imagem.

## Convenções
- Textos de interface e nomes de variáveis em português, no estilo compacto já usado em `src/main.js`.
- Mudanças de esquema sempre com migração nova.

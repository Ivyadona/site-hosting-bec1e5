# Histórias de um Tempo Extinto · Fichas

Site de fichas de personagem para a mesa de RPG *Histórias de um Tempo Extinto*. Os jogadores criam conta, montam e editam suas fichas (atributos, perícias, armas, inventário, habilidades, retrato) e rolam d20 direto na ficha. O mestre vê todas as fichas, cadastra os elementos e lê o histórico de edições de cada ficha.

## Tecnologias

- **Página**: HTML/CSS/JavaScript puro (`index.html` + `src/main.js`), empacotado com Vite.
- **Login**: Netlify Identity (`@netlify/identity`): cadastro, login, confirmação de e-mail, recuperação de senha e convites.
- **Dados**: Netlify Database (Postgres gerenciado) com Drizzle ORM: fichas, elementos e histórico.
- **API**: Netlify Server (`netlify/server/index.ts`, com Hono) em `/api/*`, que confere o login e as permissões.

## Como virar mestre

1. Crie sua conta no site e confirme o e-mail.
2. No painel da Netlify, abra **Manage** e pesquise por 'Identity'. Abra seu usuário e adicione o papel (role) `mestre`.
3. Recarregue o site. O botão **Mesa do Mestre** aparece.

## Rodar localmente

Requer Node.js 24+.

```bash
npm install
npm run dev   # netlify dev --port 8889
```

O `netlify dev` emula o banco de dados e o servidor. O Netlify Identity não roda localmente, então o login só funciona no site publicado.

# Labs Bonsono

App de crossposting para Instagram/Facebook via Meta Graph API.

## Rodar localmente

1. Instale as dependencias:
   `npm install`
2. Copie `.env.example` para `.env` e preencha as variaveis.
3. Rode:
   `npm run dev`

## Deploy no EasyPanel

Este projeto precisa rodar como app Node/Express, porque as rotas `/api/*` ficam no `server.ts`.
Nao publique apenas a pasta `dist` como site estatico, senao chamadas como `/api/accounts/validate`
vao retornar HTML/404 e o app nao conseguira validar tokens.

Opcoes recomendadas:

- Deploy por Dockerfile: o arquivo `Dockerfile` ja faz build e inicia `node dist/server.cjs`.
- Deploy por Node: use `npm ci`, `npm run build` e comando de start `npm start`.

Depois do deploy, teste:

`https://labs.grupobonsono.com.br/api/health`

A resposta deve ser JSON parecido com:

`{"ok":true,"app":"Labs Bonsono","service":"api"}`

Se aparecer uma pagina HTML ou erro 404, o EasyPanel ainda esta servindo apenas o frontend estatico.

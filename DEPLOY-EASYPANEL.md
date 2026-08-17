# Deploy no EasyPanel

O erro `Unexpected token '<', "<!DOCTYPE"... is not valid JSON` acontece quando o frontend chama
`/api/accounts/validate`, mas o servidor responde uma pagina HTML/404. Isso significa que a API Node
nao esta rodando no dominio.

## Caminho recomendado

1. Suba estes arquivos para um repositorio no GitHub.
2. No EasyPanel, crie um App novo usando esse repositorio.
3. Escolha deploy por Dockerfile, nao Static Site.
4. Porta interna: `3000`.
5. Comando de start, se o EasyPanel pedir: `npm start`.
6. Dominio: `labs.grupobonsono.com.br`.
7. Variaveis de ambiente obrigatorias:

```env
APP_URL=https://labs.grupobonsono.com.br
ADMIN_EMAIL=marketing@bonsonocolchoes.com.br
ADMIN_PASSWORD=uma-senha-forte
ADMIN_TOKEN=um-token-aleatorio-longo
FACEBOOK_APP_ID=seu-app-id-da-meta
FACEBOOK_APP_SECRET=seu-app-secret-da-meta
GEMINI_API_KEY=sua-chave-se-usar-recursos-de-ia
```

Para gerar `ADMIN_TOKEN`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Teste obrigatorio depois do deploy

Abra:

```text
https://labs.grupobonsono.com.br/api/health
```

Resultado correto:

```json
{"ok":true,"app":"Labs Bonsono","service":"api"}
```

Se aparecer HTML, pagina em branco ou 404, o EasyPanel ainda esta servindo apenas o frontend estatico.

# Quickstart & Validation Guide: Deploy no GitHub Pages (`018-web-pages-deploy`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md) | **Contracts**: [pages-workflow-and-readme.md](./contracts/pages-workflow-and-readme.md)

## 1. Validação Local do Pipeline de Build do Workflow

Execute localmente os mesmos passos do job `build` do workflow `.github/workflows/deploy-pages.yml`:

```sh
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

Verifique que `web/dist/index.html` foi gerado e referencia os assets sob `/opspilot/assets/...`.

## 2. Gates Completos do Repositório

```sh
npm run typecheck
npm test
npm run web:typecheck
npm run web:test
npm run web:build
```

## 3. Ativação no GitHub Pages

1. No repositório do GitHub, abra **Settings → Pages**.
2. Em **Build and deployment → Source**, selecione **GitHub Actions**.
3. Faça push na branch `master` (ou dispare manualmente **Actions → Deploy War Room to GitHub Pages → Run workflow**).
4. Acesse a URL publicada pelo step `deployment` (sob `/opspilot/`) e use o ícone de **engrenagem** para apontar a War Room para a URL da sua API OpsPilot (com CORS habilitado).

<p align="center">
  <a href="https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thebridgedev/bridge-nestjs/main/.github/assets/banner.png"><img src="https://raw.githubusercontent.com/thebridgedev/bridge-nestjs/main/.github/assets/banner-light.png" alt="The Bridge for NestJS" width="100%"></picture></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nebulr-group/bridge-nestjs"><img src="https://img.shields.io/npm/v/@nebulr-group/bridge-nestjs?color=20006b&label=npm" alt="npm version"></a>
  <a href="https://github.com/thebridgedev/bridge-nestjs/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@nebulr-group/bridge-nestjs?color=20006b" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs"><b>Website</b></a> ·
  <a href="https://thebridge.dev/docs/quickstart/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs"><b>Quickstart</b></a> ·
  <a href="https://thebridge.dev/docs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs"><b>Docs</b></a> ·
  <a href="https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs"><b>Set up with your AI assistant</b></a>
</p>

# The Bridge for NestJS

`@nebulr-group/bridge-nestjs` protects a NestJS API with Bridge: token verification, flag-gated endpoints, plan limits and tenant data, as a module, a guard and decorators.

**Supported versions:** NestJS 10, 11 and 12, on Node 20.19 or later (peer ranges `@nestjs/common ^10.0.0 || ^11.0.0 || ^12.0.0`, `@nestjs/core ^10.0.0 || ^11.0.0 || ^12.0.0`; `engines.node >=20.19.0`). The oldest and newest are installed and booted from the packed package before every publish.

**[The Bridge](https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)** is a hosted backend for SaaS apps. It gives you sign-in (passwords, magic links, passkeys, social login and SSO), multi-tenant workspaces with roles, Stripe subscriptions with plan limits, and feature flags, all managed from one dashboard. Your AI coding assistant can set it up for you through the [Bridge MCP server](https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs).

> **Let your AI assistant set it up.** Connect the [Bridge MCP server](https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs) to Claude, Cursor, Copilot or Gemini CLI and ask it to add Bridge to your app. Not using MCP? Run `npx @nebulr-group/bridge-cli guide add-login` in your project: it detects your framework from `package.json` and prints the steps for your assistant to follow. `npx @nebulr-group/bridge-cli doctor` checks the result.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains "users:write"`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and the owner can change a flag's rule in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, `@RequireQuota` on the backend), and **permission on one specific record** stays in app code ("only the author edits their post").

Before calling the work done, run `npx @nebulr-group/bridge-cli check gates` in the project. It lists every direct role, privilege, plan or plan-feature check with the flag to use instead. Fix each one.

In NestJS, an endpoint is `@RequireFeatureFlag('…')` on the handler (or a route rule with `featureFlag`).

## Structure

```
bridge-nestjs/
├── bridge-nestjs/    # The publishable @nebulr-group/bridge-nestjs library
├── demo/             # Demo NestJS application
├── docker-compose.yml
└── Dockerfile
```

## Development

Builds and tests run in a container:

```bash
docker compose run --rm bridge-nestjs zsh
# inside the container
cd bridge-nestjs && npm install && cd ..
npm run build        # the library
npm test             # unit tests, against a signing issuer in memory
npm run e2e:test     # the demo app end to end
```

`npm run e2e:test` runs the demo against a signing issuer in memory: tokens signed as Bridge signs them, the four lanes of the revocation list, flags and usage. Point it at a real issuer too with `E2E_ISSUER` (your test app's issuer); add `E2E_ACCESS_TOKEN`, a person's token for that app, to check the signed-in path. Never commit either.

## Demo App

`demo/` shows the whole surface:

- a public health check that reports whether the revocation list is current (`/`);
- the caller (`/me`);
- flag-gated tickets, counted with `@Meter` (`/tickets`);
- the team, read and managed as the caller with the management client (`/team/*`);
- a webhook receiver (`/webhooks/bridge`).

### Environment Variables

```bash
BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
BRIDGE_APP_KEY=…              # required: token checks, "count this" and the management client
BRIDGE_WEBHOOK_SECRETS=whsec_…
BRIDGE_DEBUG=true
```

## Publishing

```bash
# Build and pack the library
npm run package

# This creates @nebulr-group/bridge-nestjs-x.x.x.tgz in the root
```

## Documentation

See [bridge-nestjs/README.md](./bridge-nestjs/README.md) for the full API and [`learning/`](learning/README.md) for the guides.

## Learn more

- [Quickstart](https://thebridge.dev/docs/quickstart/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Authentication](https://thebridge.dev/docs/auth/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Feature flags](https://thebridge.dev/docs/feature-flags/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Plan limits](https://thebridge.dev/docs/plan-limits/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Tenant data](https://thebridge.dev/docs/bridge-service/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Multi-tenancy](https://thebridge.dev/docs/multi-tenancy/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Error handling](https://thebridge.dev/docs/error-handling/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)
- [Examples](https://thebridge.dev/docs/examples/nestjs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs)

## Other Bridge packages

| Package | For |
|---|---|
| [`@nebulr-group/bridge-svelte`](https://www.npmjs.com/package/@nebulr-group/bridge-svelte) | SvelteKit |
| [`@nebulr-group/bridge-react`](https://www.npmjs.com/package/@nebulr-group/bridge-react) | React |
| [`@nebulr-group/bridge-nextjs`](https://www.npmjs.com/package/@nebulr-group/bridge-nextjs) | Next.js |
| [`@nebulr-group/bridge-angular`](https://www.npmjs.com/package/@nebulr-group/bridge-angular) | Angular |
| [`@nebulr-group/bridge-express`](https://www.npmjs.com/package/@nebulr-group/bridge-express) | Express |
| [`@nebulr-group/bridge-cli`](https://www.npmjs.com/package/@nebulr-group/bridge-cli) | CLI for people and AI agents |
| [`@nebulr-group/bridge-auth-core`](https://www.npmjs.com/package/@nebulr-group/bridge-auth-core) | Any JavaScript app (core) |

## License

[MIT](https://github.com/thebridgedev/bridge-nestjs/blob/main/LICENSE) © Nebulr. Built by [The Bridge](https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-nestjs).

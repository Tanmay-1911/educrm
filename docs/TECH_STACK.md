# Tech stack

| Part | Tool | Why |
|---|---|---|
| Screens | React, TypeScript, Vite | Fast, and no per-user fee |
| Server | Cloudflare Workers, Hono | One small shared monthly fee |
| Database | Cloudflare D1 (SQLite) | Included in the same fee |
| Security | Web Crypto: ECDSA device keys, AES-256-GCM, PBKDF2, HMAC | Built into the browser and server, so nothing extra to buy |
| Tests | Node.js test runner | Built in |
| Deployment | GitHub Actions, Wrangler | Repeatable, one click |
| AI used to build it | Claude (Opus 5.6) through Claude Code: planning, code, tests and documents | AI model used |

No AI model runs inside the product, so student data is not sent to one and there is no AI cost per user.

Open source packages are listed in `package.json`. No template was used.

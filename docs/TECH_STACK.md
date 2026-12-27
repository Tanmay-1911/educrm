# Tech stack

| Part | Tool | Why |
|---|---|---|
| Screens | React, TypeScript, Vite | Fast, and no per-user fee |
| Server | Cloudflare Workers, Hono | Free for 20 counsellors, then one small shared monthly fee |
| Database | Cloudflare D1 (SQLite) | Included in the same plan |
| Security | Web Crypto: ECDSA device keys, AES-256-GCM, PBKDF2, HMAC | Built into the browser and server, so nothing extra to buy |
| Live calls | WebRTC, with public STUN servers from Cloudflare and Google | Browser to browser, so no per-minute fee |
| Email | Gmail through Google Apps Script, when connected | Free, up to 100 recipients a day on a personal account |
| WhatsApp | Meta WhatsApp Cloud API, when connected | Direct from Meta, with no reseller fee |
| SMS | SMS Gateway for Android (open source, Apache 2.0) on an Android phone, when connected | Uses the phone's own SIM, so no SMS company account |
| Phone calls | Exotel, when connected | Indian provider that joins two phones and hides both numbers |
| Tests | Node.js test runner | Built in |
| Deployment | GitHub Actions, Wrangler | Repeatable, one click |
| AI used to build it | Claude (Opus 5.6) through Claude Code: planning, code, tests and documents | AI model used |

No AI model runs inside the product, so student data is not sent to one and there is no AI cost per user.

Open source packages are listed in `package.json`. No template was used.

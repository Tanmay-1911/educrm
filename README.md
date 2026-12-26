# EduCRM

A CRM for admission counsellors. Student data opens only on a registered office device, on the office network. Calls, WhatsApp, SMS, email, web chat, video and walk-ins all land on one student timeline.

Built for the NOVA '26 AI Hackathon, on the TAWG Creatology problem statement.

## What is real and what is simulated

| Part | Status |
|---|---|
| Device lock, network lock, masking, access log, roles | Real |
| Web chat, website form, walk-ins | Real |
| Allocation, pipeline, follow-ups, team report | Real |
| WhatsApp, SMS, calls, email, video | **Simulated**, and labelled so on screen. They pass through the same gateway code that a real provider would use. |

## Try it

1. Open the live link and sign in with a test account from the submission form. All use `@educrm.example`: `divya` and `kabir` are counsellors, `arjun` and `farah` are team leads, `meera` is the manager.
2. You are blocked, because your device is not registered. Name the device and enter the reviewer code.
3. Press **Pretend I left the office** to see the network lock.
4. Open `/apply` in another window, start a chat as a student, then answer it from EduCRM.
5. Sign in as `meera` and open **Security** to see every view and every blocked attempt.

## Architecture

```mermaid
flowchart LR
  subgraph Office["Office network"]
    B["Counsellor's browser<br/>device key that cannot be exported"]
  end
  S["Student<br/>website form and web chat"]
  P["WhatsApp, SMS, call, email<br/>and video providers<br/>(simulated today)"]
  subgraph CF["One Cloudflare Worker"]
    G{"Access check<br/>1 session  2 signed by an approved device<br/>3 office network  4 role"}
    A["CRM routes<br/>masked data only"]
    GW["Channel gateway<br/>receive() and send()"]
    AL["Match by phone, then allocate"]
  end
  D[("D1 database<br/>contacts and messages encrypted<br/>access log that cannot be edited")]
  B -->|"signed request"| G -->|allowed| A --> D
  G -->|"blocked and logged"| D
  A --> GW
  S --> GW
  P -->|"signed webhook"| GW
  GW --> P
  GW --> AL --> D
```

| Folder | What is in it |
|---|---|
| `worker/access.ts` | The access check, roles, log and rate limits |
| `worker/gateway.ts` | The one gateway, allocation and channel adapters |
| `worker/privacy.ts` | Masking, and hiding of numbers typed inside messages |
| `worker/index.ts` | All routes |
| `src/` | The React screens |
| `migrations/` | Database tables |
| `scripts/setup.ts` | Makes the synthetic data and local keys |

## Run it on your computer

Needs Node.js 22.18 or newer.

```sh
npm install
npm run setup                                                  # makes .dev.vars and seed.sql
npx wrangler d1 migrations apply educrm --local
npx wrangler d1 execute educrm --local --file seed.sql
npm run dev                                                    # http://localhost:8787
```

The demo password and reviewer code are in `.dev.vars`, which Git ignores.

Tests: `npm test` checks masking and network rules. With the app running, `npm run test:api` attacks it: stolen cookies, replayed requests, wrong roles, full numbers in responses, bulk opening.

## Put it online

1. In the GitHub repository, open **Settings, Secrets and variables, Actions** and add `CLOUDFLARE_API_TOKEN` (with permission to edit Workers and D1), `CLOUDFLARE_ACCOUNT_ID`, `DEMO_PASSWORD` and `REVIEWER_CODE`.
2. Open **Actions, Deploy, Run workflow** and tick the fresh box the first time. It deletes any old EduCRM data and loads the synthetic students.

For a real office: set `DEMO_MODE` to `false`, add the office's internet address under Security, and approve each device.

## Connect a real channel

Write an adapter with a `deliver(to, body)` function in `worker/gateway.ts`, and point the provider's webhook, through a small signing step, at `POST /api/gateway/<channel>`. The student's number is decrypted only inside that call.

## Data

`scripts/setup.ts` makes 64 invented students and 7 invented staff. No real person's data is used.

More: [security note](docs/SECURITY.md), [tech stack](docs/TECH_STACK.md), [cost per user](docs/cost-per-user.xlsx).

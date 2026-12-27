# EduCRM

A CRM for admission counsellors. Student data opens only on a registered office device, on the office network. Calls, WhatsApp, SMS, email, web chat, video and walk-ins all land on one student timeline.

Built for the NOVA '26 AI Hackathon, on the TAWG Creatology problem statement.

## Links for the judges

| What | Link |
|---|---|
| Live app | https://educrm.tanmayrahangdale11.workers.dev |
| 3-minute video | https://drive.google.com/file/d/137oe9nP_WOc46qxbyYaI_1iBuuWAel4w/view?usp=sharing |
| One-page security note | [docs/SECURITY.md](docs/SECURITY.md) |
| Cost per user sheet | [docs/cost-per-user.xlsx](docs/cost-per-user.xlsx) |
| Tech stack brief | [docs/TECH_STACK.md](docs/TECH_STACK.md) |

**Cost: ₹0 per counsellor seat a month for 20 seats**, on Cloudflare's free plan. At the heavy use we assumed, the free database fills in about 10 months. After that it is about ₹23 a seat before GST. Call and message charges are not included and are listed separately in the sheet. `node scripts/measure-cost.ts` repeats the measurement behind it.

## What is real and what is simulated

| Part | Status |
|---|---|
| Device lock, network lock, masking, access log, roles | Real |
| Web chat, website form, walk-ins | Real |
| Allocation, pipeline, follow-ups, team report | Real |
| Video and voice calls in the browser, with a student who has web chat open | Real |
| Email | **Real, both ways**, through a Gmail account on the live app |
| WhatsApp | **Receiving is real** on the live app. Replies are sent to Meta, but Meta does not deliver them until it has verified a registered business, which this demo does not have. The app shows "Not delivered" with that reason |
| SMS | Real code, through an Android phone. Sending is confirmed on real phones. Receiving is built but off by default, to keep a personal phone's messages private. Real SMS goes only to students who texted first and to listed test numbers |
| Without the keys | Email, WhatsApp and SMS are simulated until an account is connected, see [docs/CHANNELS.md](docs/CHANNELS.md). The yellow bar in the app names what is simulated at that moment |
| Calls to a phone number | Real code, through Exotel, tested against a stand-in. **Simulated**, and labelled so on screen, until an Exotel account is connected, and always for numbers that are not on the test list |
| Messages to the 64 invented students | Always simulated, so a made-up number is never contacted. |

## Try it

1. Open the live link and sign in with a test account from the submission form. All use `@educrm.example`: `divya` and `kabir` are counsellors, `arjun` and `farah` are team leads, `meera` is the manager.
2. You are blocked, because your device is not registered. Name the device and enter the reviewer code.
3. Press **Pretend I left the office** to see the network lock.
4. Open `/apply` in another window, start a chat as a student, then answer it from EduCRM. Keep the chat open and press **Video** on the student's page to call it.
5. Sign in as `meera` and open **Security** to see every view and every blocked attempt.

## Architecture

```mermaid
flowchart LR
  subgraph Office["Office network"]
    B["Counsellor's browser<br/>device key that cannot be exported"]
  end
  S["Student<br/>website form and web chat"]
  P["WhatsApp, email and SMS<br/>when connected,<br/>phone calls simulated"]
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
  B <-->|"live video and voice, direct and encrypted"| S
  GW --> AL --> D
```

| Folder | What is in it |
|---|---|
| `worker/access.ts` | The access check, roles, log and rate limits |
| `worker/gateway.ts` | The one gateway, allocation and channel adapters |
| `worker/providers.ts` | Gmail, WhatsApp, SMS and Exotel |
| `worker/calls.ts` | Introduces the two browsers for a live call |
| `integrations/gmail.gs` | The script that runs inside the Gmail account |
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

Tests: `npm test` checks masking and network rules. With the app running, `npm run test:api` attacks it: stolen cookies, replayed requests, wrong roles, full numbers in responses, bulk opening. `npm run test:channels` checks email, WhatsApp, SMS, phone and browser calls against stand-ins for the companies.

## Put it online

1. In the GitHub repository, open **Settings, Secrets and variables, Actions** and add `CLOUDFLARE_API_TOKEN` (with permission to edit Workers and D1), `CLOUDFLARE_ACCOUNT_ID`, `DEMO_PASSWORD` and `REVIEWER_CODE`.
2. Open **Actions, Deploy, Run workflow** and tick the fresh box the first time. It deletes any old EduCRM data and loads the synthetic students.

For a real office: set `DEMO_MODE` to `false`, add the office's internet address under Security, and approve each device.

## Connect a real channel

Email, WhatsApp, SMS and phone calls: follow [docs/CHANNELS.md](docs/CHANNELS.md).

Any other: write its call in `worker/providers.ts`, pick it in `adapter()` in `worker/gateway.ts`, and point the provider's webhook, through a small signing step, at `POST /api/gateway/<channel>`. The student's number is decrypted only inside that call.

## Data

`scripts/setup.ts` makes 64 invented students and 7 invented staff. No real person's data is used.

More: [security note](docs/SECURITY.md), [tech stack](docs/TECH_STACK.md), [cost per user](docs/cost-per-user.xlsx).

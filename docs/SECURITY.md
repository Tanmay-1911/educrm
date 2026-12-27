# EduCRM security note

**Goal:** a counsellor can do the whole job, and still cannot take student data home.

| Risk today | What EduCRM does |
|---|---|
| Logging in from home | Every request must pass four checks: signed in, signed by an approved device, from the office network, and allowed for that role. A right password alone opens nothing. |
| Copying a login to another computer | Each device makes a private key that the browser will not export. Every request is signed with it, works for one minute and works once. (One exception: the background check for changes returns only a counter, so it may repeat within that minute.) |
| Copying numbers to a personal phone | The server sends only a masked number, such as `+91 •••••• 32`. No route returns a full one, even to managers. Calls and messages go through EduCRM. |
| Numbers typed inside a chat | Hidden when shown. Staff messages that contain a phone number or email are refused and logged. |
| Exporting lead lists | There is no export. Lists show 20 at a time, and one person can open at most 40 students in ten minutes. |
| "It wasn't me" | Every list and student view is logged with person, device, address and time. The database refuses edits and deletes to the log. Each screen carries the viewer's name. |
| A stolen database | Phone numbers, emails and messages are encrypted with AES-256. The key is kept outside the database. Names, courses and cities are not encrypted, so that search works. |
| Fake provider messages | Webhooks need a valid signature and are ignored if repeated. |

**DPDP Act:** consent is recorded with its date and who gave it. Under-18s need a parent or guardian's name. Data is used for admission contact only. A real launch still needs a privacy notice, verified guardian consent, a deletion and correction process, a retention period and a breach plan.

**Live calls:** sound and picture go directly between the two browsers, encrypted, and are not recorded or stored. Only the time, length and result are saved. Because the link is direct, each browser can learn the other's internet address. A relay server would hide it.

**Phone calls, when connected:** Exotel rings both people from its own number, so the counsellor never sees the student's number and the student never sees the counsellor's. Calls are not recorded. Each call's report address is signed, so nobody can fake a result.

**Email, WhatsApp and SMS, when connected:** the contact is decrypted on the server only at the moment of sending. Google, Meta or the SMS gateway then handles that message under its own terms. The Gmail script reads only mail sent to its `+educrm` address. SMS that is not from a known student, and does not start with `EDUCRM`, is dropped without being saved.

## What this does not stop

- **A number spoken or shown during a live call.** Software cannot reliably stop that. The call itself is logged.
- **A photo of the screen.** Masking limits what a photo can show, and the watermark shows who took it.
- **A determined person with full control of the computer.** Copy and print blocking runs in the browser and can be bypassed, so it is a deterrent. The masking happens on the server and cannot be bypassed that way.
- **A hacked office computer or a fake office address through office remote access.** For a real office, add managed devices with company certificates.
- **A dishonest cloud administrator** who holds both the key and the database.

## Demo settings

The live link has `DEMO_MODE` on. A reviewer code approves the judge's device and stands in for the office network for seven days. In a real office this is off, and only listed networks and manager-approved devices work.

## Tested

Automated tests confirm that these fail: an unregistered device, a pending or blocked device, a device outside the network, a stolen cookie, a replayed or altered request, a counsellor opening another's student, a manager page opened by others, a forged webhook (gateway, email and WhatsApp), another student answering a call, and opening more than 40 students.

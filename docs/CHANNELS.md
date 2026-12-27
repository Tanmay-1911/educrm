# Connect email, WhatsApp, SMS and phone calls

Keys go only into **GitHub, Settings, Secrets and variables, Actions**. Never put one in the code or in a chat. After adding keys, run **Actions, Deploy** with the fresh box **unticked**.

## Email, through a Gmail account

1. Sign in to the Gmail account to use. A separate one for the demo is best.
2. Open [script.google.com](https://script.google.com), press **New project**, delete what is there and paste all of `integrations/gmail.gs`. Save. If your app has a different address, change `APP_URL` at the top.
3. Make up a long random password. Under **Project Settings, Script properties**, add `EMAIL_SCRIPT_SECRET` with that password.
4. Back in the editor, choose the function `start`, press **Run** and allow access.
5. Press **Deploy, New deployment, Web app**. Execute as **Me**, access **Anyone**. Copy the web app URL.
6. Add two GitHub secrets: `EMAIL_SCRIPT_URL` (that URL) and `EMAIL_SCRIPT_SECRET` (the same password). Deploy.

Students write to `youraddress+educrm@gmail.com`. New mail reaches EduCRM within about a minute.

## WhatsApp, through Meta's test number

1. At [developers.facebook.com](https://developers.facebook.com), create an app with the WhatsApp use case. Meta gives a free test number.
2. Under **API Setup**, add your own phone as a recipient. A test number can write to at most five.
3. Add GitHub secrets: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` (the Phone number ID), `WHATSAPP_APP_SECRET` (App settings, Basic) and `WHATSAPP_VERIFY_TOKEN` (a random word you make up). Deploy.
4. Under **Configuration**, set the webhook to `https://<your app>/api/hooks/whatsapp` with the same verify token, and subscribe to `messages`.
5. Send the test number a WhatsApp message. It appears in EduCRM, and you can reply for 24 hours.
6. If replies show "Not delivered", open Meta Business Support Home. New accounts may have to verify a registered business first.
7. If real messages do not arrive, publish the app. Meta asks for an icon, a privacy policy address (`https://<your app>/privacy`) and a data deletion address (`https://<your app>/privacy#delete`).

The first token Meta shows expires quickly. For one that lasts, make a system user token in Meta Business settings.

## SMS, through an Android phone

Uses the open source [SMS Gateway for Android](https://github.com/capcom6/android-sms-gateway) (Apache 2.0). The phone's own SIM sends and receives.

1. Install `app-release.apk` on an Android phone. The newest release may have no `.apk`; [version 1.80.1](https://github.com/capcom6/android-sms-gateway/releases/tag/v1.80.1) has one. Allow SMS access and the Phone permission, which the app needs to choose a SIM (EduCRM uses the first slot, `SMS_SIM`). Turn on **Cloud Server**, press **Start Service** and choose **Sign Up**. Leave the encryption passphrase empty, so the app does not copy received SMS to its own server.
2. Add GitHub secrets: `SMS_USER` and `SMS_PASSWORD` (shown in the app), `SMS_SIGNING_KEY` (Settings, Webhooks) and `SMS_NUMBERS` (numbers the demo may text first, separated by commas). Deploy. The deploy tells the gateway where to report.
3. Sending works now. Receiving is off, because a personal phone also gets private SMS and bank codes. On a phone used only for the office, add the secret `SMS_RECEIVE` with the value `yes` and deploy again. Then text that phone, starting with `EDUCRM`.

**Limits kept in code:** with receiving on, the phone passes on every SMS it gets, so EduCRM drops, unsaved, anything that is not from a known student and does not start with `EDUCRM`. Real SMS goes only to `SMS_NUMBERS` and to students who texted first, at most 50 a day.

## Phone calls, through Exotel

Exotel rings the counsellor's phone, then the student's, and joins them. Both see only the Exotel number.

1. Make an [Exotel](https://my.exotel.com/auth/register) account in the India region. The trial lasts 7 days and rings only numbers added under Settings, Whitelist Numbers.
2. Add GitHub secrets: `EXOTEL_SID`, `EXOTEL_KEY` and `EXOTEL_TOKEN` (Settings, API Settings), `EXOTEL_NUMBER` (your ExoPhone) and `COUNSELLOR_PHONE` (the phone that rings first, with `+91`). Deploy.
3. Open a student whose number is in `SMS_NUMBERS` and press **Phone**.

**Limits kept in code:** only numbers in `SMS_NUMBERS` are rung for real. Calls to anyone else are simulated and labelled. Calls stop after 10 minutes, at most 20 a day, and are not recorded. The demo has one counsellor phone. A college would save one for each counsellor.

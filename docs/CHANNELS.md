# Connect email and WhatsApp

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

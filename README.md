# StaySorted

An installable web app for running paying guest accommodation: beds, admission, rent, requests, notice, rules, anonymous feedback and a worker tablet. It serves many PG businesses, with each one's data kept separate.

## Try it on your computer

1. Install Node.js 22 from nodejs.org.
2. In this folder, run `npm install`, then `npm run demo`.
3. Open http://localhost:3000 and sign in as `owner@example.com` with the password `sample-pass-1`.

Payments are pretend and all people are made up. `npm run demo:reset` starts again with fresh sample data.

To see a guest's view, open a guest and choose **Open** under Guest link. For the worker tablet, choose **Get a connection code** in Setup, then open `/tablet`. The sample PIN is 1234.

## Use it on a phone

The app is designed for phones first. Once it is online, open its address in Chrome or Safari and add it to the home screen. Guests do the same with their own link. There is nothing to install from a store.

The demo itself has to run on a computer. A phone on the same Wi-Fi can open the Network address it prints.

## Test on one Wi-Fi, with the Android app

`android/build.sh` makes the test app (`staysorted.apk`), and `scripts/wifi-pack.mjs` makes a folder that runs the demo on a computer without internet. The app holds no data: it finds that computer on the Wi-Fi, or opens a web address you type, so the same app can be pointed at the online version later. It is for testing only and allows unencrypted connections, so make a new build before a Play Store release.

## Move existing guests into the app

1. Add your rooms in Setup.
2. Open **Add guests**. Under **Everyone already staying**, enter the rent for each sharing type and make the links.
3. Send each link to the guest in that bed. They enter their own details and joining date.
4. Check the joining dates under **Joined by link**, because rent follows them.

## Kitchen and stock

1. **Kitchen, Weekly menu:** write the options for each meal, one on each line. Join dishes that go together with `+`. Open voting, then share it on WhatsApp.
2. Guests vote under **Food** in their own link. Staff see totals only.
3. The owner finalizes the menu and confirms the quantities with the chef. A dish needs its ingredients typed once. After that, its saved recipe is scaled to the number of people.
4. When a dish is marked done, on the tablet or in Kitchen, its ingredients leave the stock. **Undo** puts them back.
5. **Stock** holds bills, counts, the shopping list and the cost of each meal.

**Reading bills from photos** needs `ANTHROPIC_API_KEY` (see `.env.example`). Without it, the demo fills in a made-up bill and the live app offers typing only. Photos are sent to Anthropic's API to be read, and this app does not keep them. Someone always checks the lines before they are saved. Each business can read up to 40 bills a day.

## Updating from an earlier copy

For the demo, use a new folder or run `npm run demo:reset`. For an online database, run `npm install`, then `npm run migrate`, before you publish the new version.

## Put it online for testing

Use sample data only. Vercel's free plan is for non-commercial use and Supabase's free plan pauses after a week without activity.

1. **Supabase:** create a project in the Mumbai region.
2. **Vercel:** put this folder in a private GitHub repository and import it in Vercel. `vercel.json` already picks Mumbai.
3. In Supabase, open the organization's **Integrations**, add **Vercel**, and connect the two projects. Supabase then sends the database address and keys to Vercel, so nobody has to copy them.
4. **Redeploy** in Vercel. Each deployment updates the database by itself.
5. In Supabase, under **Authentication**, turn off public sign-ups, then add one user with your email and a strong password, marked as confirmed. Sign in to the site with it: the first person to sign in becomes the platform admin.
6. On the PG businesses page, add your business. Tick the box to fill it with made-up guests for testing.
7. **Razorpay:** switch to Test mode and create keys. Sign in to the app as the owner, open Setup and connect them. Add the webhook address shown there with the events `payment.authorized` and `payment.captured`.
8. In Razorpay test mode, try UPI, a debit card, a credit card (it should be refused) and a failed payment.

Sample phone numbers are made up. Do not press Send on WhatsApp messages addressed to them.

## Before real guests use it

- Move Vercel and Supabase to paid plans, and start with a new database that has no sample data.
- Set `APP_SECRET` in Vercel to a new random value. Until then the app uses a Supabase secret, so guest links stop working if that is changed. Keep a copy somewhere safe.
- Set `DATABASE_CA` to Supabase's database certificate, so the app verifies the database it connects to.
- Check that database backups are on, and practise restoring one.
- Finish Razorpay's business verification and connect live keys. Make one small real payment and check it reaches your bank.
- Write a privacy notice covering what you collect, why, and how long you keep it. Decide when to erase details of guests who have left. There is no erase button yet.
- Check local police verification and guest registration rules for your city.
- Hosting companies may keep short-term technical logs, including internet addresses. The app itself stores nothing about who sent feedback.

## How it decides things

- Rent runs from each guest's joining date. Someone who joined on the 10th pays on the 10th; someone who joined on the 31st pays on the last day of shorter months. A stay that ends partway through is charged by the day.
- Rent shows up 5 days before it is due, so reminders can go out early. Setup can allow extra days before it counts as overdue.
- For guests already staying, the app starts from their next rent date unless you choose to include the current month.
- A join link works once, for 14 days, for one bed. The manager fixes the bed and rent; the guest fills in the rest.
- Guests can skip meals up to a week ahead, until the cooking time in Setup, or until a dish is marked done. Quantities, stock and the shopping list follow. Guests who join or leave after a menu is confirmed are counted too.
- Payments settle the oldest dues first. A rent change starts with the next month that has not been billed.
- Online payments are held until the app sees that they are UPI or a debit card, then collected. Others are left uncollected, and Razorpay returns them.
- Cash entries cannot be edited or deleted, only cancelled with a reason.
- Costs use the latest price paid at the time a dish is marked done. Stock can go below zero, which means a bill or a count is missing.
- A saved recipe changes only when the owner edits it or ticks the box while confirming a meal.
- Dishes, recipes and ingredient names are shared by all PGs of a business. Menus and stock are separate for each PG.
- Five wrong PINs lock that worker for 5 minutes.
- Managers can work only in PGs the owner gives them. The platform admin cannot see guests or payments.

## For developers

Next.js, TypeScript and Postgres. Access rules are Postgres row-level security in `supabase/migrations`. `lib/db.ts` runs each request as a restricted role; `asSystem` skips those rules and is used only where noted. `npm test` runs the checks on a built-in database. To run the database checks on a real one, set `TEST_DATABASE_URL` to an empty Postgres database.

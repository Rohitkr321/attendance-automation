# Attendance Automation

Puppeteer automation for the Entries attendance portal with GitHub Actions schedules for daily check-in and check-out.

## Local setup

1. Run `npm install`
2. Copy `.env.example` to `.env`
3. Fill in:
   - `EMAIL`
   - `PASSWORD`
   - `GEO_LATITUDE`
   - `GEO_LONGITUDE`
   - `GEO_ACCURACY` (optional, defaults to `50`)

## Local usage

- `npm run checkin`
- `npm run checkout`
- `npm start`

## GitHub Actions schedule

GitHub Actions cron uses UTC.

- `checkin.yml`: `20 3 * * *` = `8:50 AM IST`
- `checkout.yml`: `20 14 * * *` = `7:50 PM IST`

This small buffer helps the attendance finish before `9:00 AM IST` and `8:00 PM IST`, because GitHub scheduled jobs can sometimes start a few minutes late.

## GitHub secrets

Add these repository secrets before enabling scheduled runs:

- `EMAIL`
- `PASSWORD`
- `GEO_LATITUDE`
- `GEO_LONGITUDE`
- `GEO_ACCURACY` (optional)

## Notes

- `.env`, `node_modules`, and `artifacts` are excluded from git.
- On failure, GitHub Actions uploads the `artifacts/` folder for debugging.
- The schedules currently run every day. If you want weekdays only later, change the cron expressions.

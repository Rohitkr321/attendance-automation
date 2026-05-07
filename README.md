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

- `checkin.yml`: `30 3 * * *` = `9:00 AM IST`
- `checkout.yml`: `30 14 * * *` = `8:00 PM IST`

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

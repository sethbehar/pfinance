Put your J.P. Morgan exports here (they are git-ignored):

- `positions.csv`
- `transactions.csv`

`npm run db:seed-samples` loads them into your database (set `TRACKED_ACCOUNT` in `.env.local` first).
Private tests that read these files belong in `tests/local/`, which is also git-ignored.

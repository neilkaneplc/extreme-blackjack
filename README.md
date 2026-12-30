# Extreme Blackjack (online)

Up to 5 players, friends and computer players, hosted on a Cloudflare Worker.
Each table is a Durable Object that keeps the deck and hidden card on the server.
No money is handled; scores are only a tally.

## Run it on your computer
    npm install
    npm run dev        # then open the address it prints

## Deploy by hand
    npx wrangler login
    npm run deploy

## Deploy from GitHub
In the Cloudflare dashboard, open Workers & Pages, create an application from GitHub and pick this repository.
Keep the Worker name `extreme-blackjack` (it must match `name` in wrangler.jsonc).
Build command: leave empty. Deploy command: `npx wrangler deploy`.

## Files
- `src/engine.js`   game rules
- `src/worker.js`   tables, turns and what each player may see; the rules a new table starts with are in `DEFAULTS`
- `public/index.html`  the page players use

## Good to know
- The host can change the rules and payouts at the table, between rounds, under "Table settings and payouts".
- Anyone who has the address can start a table. Anyone with a table code can take a free seat.
- A table is deleted after about 24 hours without use.
- Closing the browser tab loses your seat. Refreshing keeps it.

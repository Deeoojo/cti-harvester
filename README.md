# CTI Intel Harvester

A static, GitHub Pages-hosted threat intelligence aggregation tool for security analysts.

## Files
```
cti-harvester/
├── index.html       ← Structure only
├── style.css        ← All styles
├── app.js           ← All logic (search TEAM_SWAP for backend migration points)
├── keywords.json    ← Software inventory organized by category
├── sources.json     ← CTI blog sources
└── README.md
```

## Deploy to GitHub Pages
1. Create a new GitHub repo
2. Upload all 5 files
3. Go to **Settings → Pages → Source: main branch / root**
4. Live at `https://yourusername.github.io/your-repo-name`

## Usage
1. Paste your OpenAI API key into the key field (session only — never stored)
2. Select categories and time range
3. Hit **Execute Search**
4. Per result: **Approve**, **Reject**, or **Skip**
   - Approved/Rejected: remembered in browser across sessions, won't repeat
   - Skipped: will reappear next session
5. Export approved links as CSV

## Costs
GPT-4o web search is ~$0.03–0.05 per batch call.
With 15 categories × 3 sources = ~45 calls per full run ≈ $1.50–2.25.
Run by category to keep costs down.

## Adding Sources
Edit `sources.json`:
```json
[
  { "name": "Display Name", "url": "domain.com", "display": "domain.com" }
]
```

## Adding Keywords
Edit `keywords.json` — add to existing categories or create new ones.

## Team Migration
Search for `TEAM_SWAP` comments in `app.js` — those are the exact points
where localStorage calls need to be replaced with your backend API.

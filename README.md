# StackShelf — Library Management System

A full library management system built with **HTML, CSS, and JavaScript**, backed by a real **SQL database** — SQLite running in the browser via [SQL.js](https://sql.js.org/) (WebAssembly). No server, no backend framework — deploys as a plain static site on GitHub Pages, while still using genuine SQL under the hood for a proper DBMS project.

## Features

**Members**
- Register / log in (passwords hashed with SHA-256 via the Web Crypto API)
- Auto-generated membership number on signup
- Browse and search the full catalog (title, author, ISBN, category)
- View currently checked-out books with due dates (overdue ones are flagged)
- View borrowing history, including fines paid on past loans

**Librarian (admin)**
- Log in with the seeded librarian account
- Dashboard: total titles, copies available, members, active loans, overdue count
- Add new books to the catalog, delete books (blocked if copies are on loan)
- Issue a book to a member by username or membership number
- Return a book — fines are calculated automatically for late returns (₹2/day after the 14-day loan period)
- Search members and view their membership number

Demo librarian login: `username: admin` / `password: admin123`

## Tech stack & how the "SQL backend" works

- **HTML/CSS/JS only** on the surface — no Node server, no PHP, no Python backend to host.
- **SQL.js** compiles real SQLite to WebAssembly and runs it inside the browser tab. Every operation in `js/database.js` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, multi-table `JOIN`s) is genuine SQL against genuine relational tables.
- After every write, the database is serialized and saved to `localStorage`, so data survives page refreshes. Clearing browser storage resets the library back to its seeded state (one librarian account + 8 sample books).

### Schema

```sql
users(id, full_name, username, password_hash, role, membership_no, created_at)
books(id, title, author, isbn, category, total_copies, available_copies, added_at)
loans(id, book_id, user_id, issue_date, due_date, return_date, fine, status)
```

`loans` joins `books` and `users` to answer things like "which books does this member currently have," "which loans are overdue," and "what's the bank-wide... er, library-wide loan activity" — all real `JOIN` queries.

## Run it locally

Open it through a local server (not by double-clicking the file), since it loads WebAssembly:

```bash
cd library-app
python3 -m http.server 8080
# then visit http://localhost:8080
```

## Deploy to GitHub Pages

**1. Create the repo**
- On GitHub: **+ → New repository** → name it (e.g. `stackshelf`) → Public → **Create repository** (don't initialize with a README, you already have one)

**2. Push your files — make sure they land at the repo root**

This is the #1 cause of a broken deployment: uploading the whole `library-app` folder as a subfolder instead of uploading its *contents*. Your repo's file list on GitHub must look exactly like this:

```
your-repo/
├── index.html
├── css/style.css
├── js/database.js
├── js/main.js
└── README.md
```

Using git:
```bash
cd library-app          # the folder containing index.html directly
git init
git add .
git commit -m "Initial commit: StackShelf library management system"
git branch -M main
git remote add origin https://github.com/<your-username>/stackshelf.git
git push -u origin main
```

Or via the web UI: go to your empty repo → **Add file → Upload files** → drag in `index.html`, `README.md`, and the `css`/`js` folders directly (not a wrapping `library-app` folder) → **Commit changes**.

**3. Enable Pages**
- **Settings → Pages** → **Source: Deploy from a branch** → **Branch: main**, folder **`/ (root)`** → **Save**
- Leave the **Custom domain** field empty unless you own a real domain — a plain word there will error out.

**4. Wait ~1–2 minutes**, then visit:
```
https://<your-username>.github.io/stackshelf/
```

If the page loads but looks unstyled (everything stacked with no layout), open dev tools (F12) → Console, and check for a 404 on `style.css` — that confirms the folder-structure issue above.

## Project structure

```
library-app/
├── index.html          # all views (auth, catalog, my loans, librarian panel)
├── css/
│   └── style.css
├── js/
│   ├── database.js      # SQL.js setup, schema, all SQL queries
│   └── main.js           # UI logic, view routing, event handlers
└── README.md
```

## Security & scope notes (good to mention in an interview)

- The database lives in the visiting browser's `localStorage`, not a shared server — it's per-device, not multi-user in the traditional sense. Two different people opening the deployed link get two independent libraries.
- Passwords are hashed (SHA-256) but not salted — fine for a demo, not production-grade.
- A production version would move `database.js`'s logic to a real backend (Node/Express + PostgreSQL or MySQL) with proper sessions/JWT auth, server-side validation, and salted password hashing (bcrypt/argon2). Being able to explain this tradeoff clearly is often as valuable in interviews as the working demo itself.

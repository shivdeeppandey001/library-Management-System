/* ============================================================
   database.js
   Real SQLite running in the browser via SQL.js (WebAssembly).
   Persisted to localStorage as a byte array after every write.
   ============================================================ */

const DB_STORAGE_KEY = "stackshelf_sqlite_db";
let SQL = null;
let db = null;

const LOAN_PERIOD_DAYS = 14;
const FINE_PER_DAY = 2; // rupees

async function initDatabase() {
  SQL = await initSqlJs({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/${file}`,
  });

  const saved = localStorage.getItem(DB_STORAGE_KEY);
  if (saved) {
    const binary = Uint8Array.from(atob(saved), (c) => c.charCodeAt(0));
    db = new SQL.Database(binary);
  } else {
    db = new SQL.Database();
    createSchema();
    await seedData();
  }
  return db;
}

function createSchema() {
  db.run(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      membership_no TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      isbn TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      total_copies INTEGER NOT NULL DEFAULT 1,
      available_copies INTEGER NOT NULL DEFAULT 1,
      added_at TEXT NOT NULL
    );

    CREATE TABLE loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT,
      fine REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'issued',
      FOREIGN KEY (book_id) REFERENCES books(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);
}

function persist() {
  const data = db.export();
  let binary = "";
  data.forEach((byte) => (binary += String.fromCharCode(byte)));
  localStorage.setItem(DB_STORAGE_KEY, btoa(binary));
}

async function hashPassword(password) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function generateMembershipNo() {
  return "MB" + Math.floor(100000 + Math.random() * 899999);
}

function todayISO() {
  return new Date().toISOString();
}

function addDays(dateISO, days) {
  const d = new Date(dateISO);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function seedData() {
  const now = todayISO();
  const adminHash = await hashPassword("admin123");
  db.run(
    `INSERT INTO users (full_name, username, password_hash, role, membership_no, created_at) VALUES (?, ?, ?, 'admin', NULL, ?)`,
    ["Head Librarian", "admin", adminHash, now]
  );

  const sample = [
    ["To Kill a Mockingbird", "Harper Lee", "9780061120084", "Fiction", 3],
    ["Clean Code", "Robert C. Martin", "9780132350884", "Technology", 2],
    ["A Brief History of Time", "Stephen Hawking", "9780553380163", "Science", 2],
    ["The Pragmatic Programmer", "Andrew Hunt", "9780135957059", "Technology", 2],
    ["Sapiens", "Yuval Noah Harari", "9780062316097", "History", 3],
    ["1984", "George Orwell", "9780451524935", "Fiction", 4],
    ["Introduction to Algorithms", "Thomas H. Cormen", "9780262033848", "Technology", 2],
    ["The Alchemist", "Paulo Coelho", "9780062315007", "Fiction", 3],
  ];
  for (const [title, author, isbn, category, copies] of sample) {
    db.run(
      `INSERT INTO books (title, author, isbn, category, total_copies, available_copies, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [title, author, isbn, category, copies, copies, now]
    );
  }
  persist();
}

/* ---------------- Generic helpers ---------------- */

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length ? rows[0] : null;
}

/* ---------------- Auth ---------------- */

async function registerMember({ fullName, username, password }) {
  const existing = queryOne(`SELECT id FROM users WHERE username = ?`, [username]);
  if (existing) throw new Error("That username is already taken.");
  const hash = await hashPassword(password);
  const membershipNo = generateMembershipNo();
  db.run(
    `INSERT INTO users (full_name, username, password_hash, role, membership_no, created_at) VALUES (?, ?, ?, 'member', ?, ?)`,
    [fullName, username, hash, membershipNo, todayISO()]
  );
  persist();
  return { membershipNo };
}

async function loginUser(username, password) {
  const user = queryOne(`SELECT * FROM users WHERE username = ?`, [username]);
  if (!user) throw new Error("No account found with that username.");
  const hash = await hashPassword(password);
  if (hash !== user.password_hash) throw new Error("Incorrect password.");
  return user;
}

/* ---------------- Books (catalog) ---------------- */

function listBooks(search = "") {
  if (search) {
    const like = `%${search}%`;
    return queryAll(
      `SELECT * FROM books WHERE title LIKE ? OR author LIKE ? OR isbn LIKE ? OR category LIKE ? ORDER BY title`,
      [like, like, like, like]
    );
  }
  return queryAll(`SELECT * FROM books ORDER BY title`);
}

function addBook({ title, author, isbn, category, copies }) {
  const existing = queryOne(`SELECT id FROM books WHERE isbn = ?`, [isbn]);
  if (existing) throw new Error("A book with that ISBN already exists.");
  db.run(
    `INSERT INTO books (title, author, isbn, category, total_copies, available_copies, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [title, author, isbn, category, copies, copies, todayISO()]
  );
  persist();
}

function updateBook(id, { title, author, isbn, category, totalCopies }) {
  const book = queryOne(`SELECT * FROM books WHERE id = ?`, [id]);
  if (!book) throw new Error("Book not found.");
  const issuedCount = book.total_copies - book.available_copies;
  if (totalCopies < issuedCount) {
    throw new Error(`Can't set total copies below ${issuedCount} — that many are currently issued.`);
  }
  const newAvailable = totalCopies - issuedCount;
  db.run(
    `UPDATE books SET title = ?, author = ?, isbn = ?, category = ?, total_copies = ?, available_copies = ? WHERE id = ?`,
    [title, author, isbn, category, totalCopies, newAvailable, id]
  );
  persist();
}

function deleteBook(id) {
  const active = queryOne(`SELECT COUNT(*) AS c FROM loans WHERE book_id = ? AND status = 'issued'`, [id]);
  if (active.c > 0) throw new Error("Can't delete a book that currently has active loans.");
  db.run(`DELETE FROM books WHERE id = ?`, [id]);
  persist();
}

/* ---------------- Loans (issue / return) ---------------- */

function findMemberByLookup(lookup) {
  return queryOne(
    `SELECT * FROM users WHERE (username = ? OR membership_no = ?) AND role = 'member'`,
    [lookup, lookup]
  );
}

function issueBook({ bookId, memberLookup }) {
  const book = queryOne(`SELECT * FROM books WHERE id = ?`, [bookId]);
  if (!book) throw new Error("Book not found.");
  if (book.available_copies <= 0) throw new Error("No copies of this book are currently available.");

  const member = findMemberByLookup(memberLookup);
  if (!member) throw new Error("No member found with that username or membership number.");

  const alreadyHas = queryOne(
    `SELECT id FROM loans WHERE book_id = ? AND user_id = ? AND status = 'issued'`,
    [bookId, member.id]
  );
  if (alreadyHas) throw new Error(`${member.full_name} already has this book on loan.`);

  const issueDate = todayISO();
  const dueDate = addDays(issueDate, LOAN_PERIOD_DAYS);

  db.run(
    `INSERT INTO loans (book_id, user_id, issue_date, due_date, fine, status) VALUES (?, ?, ?, ?, 0, 'issued')`,
    [bookId, member.id, issueDate, dueDate]
  );
  db.run(`UPDATE books SET available_copies = available_copies - 1 WHERE id = ?`, [bookId]);
  persist();
  return { memberName: member.full_name, dueDate };
}

function computeFine(dueDateISO, returnDateISO) {
  const due = new Date(dueDateISO);
  const ret = new Date(returnDateISO);
  const daysLate = Math.floor((ret - due) / (1000 * 60 * 60 * 24));
  return daysLate > 0 ? daysLate * FINE_PER_DAY : 0;
}

function returnBook(loanId) {
  const loan = queryOne(`SELECT * FROM loans WHERE id = ?`, [loanId]);
  if (!loan || loan.status !== "issued") throw new Error("This loan is not currently active.");

  const returnDate = todayISO();
  const fine = computeFine(loan.due_date, returnDate);

  db.run(`UPDATE loans SET return_date = ?, fine = ?, status = 'returned' WHERE id = ?`, [returnDate, fine, loanId]);
  db.run(`UPDATE books SET available_copies = available_copies + 1 WHERE id = ?`, [loan.book_id]);
  persist();
  return { fine };
}

function listLoansForUser(userId) {
  return queryAll(
    `SELECT l.*, b.title, b.author, b.isbn FROM loans l JOIN books b ON b.id = l.book_id
     WHERE l.user_id = ? ORDER BY l.issue_date DESC`,
    [userId]
  );
}

function listActiveLoans(search = "") {
  const base = `SELECT l.*, b.title, b.author, u.full_name, u.membership_no
     FROM loans l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id
     WHERE l.status = 'issued'`;
  if (search) {
    const like = `%${search}%`;
    return queryAll(
      `${base} AND (b.title LIKE ? OR u.full_name LIKE ? OR u.membership_no LIKE ?) ORDER BY l.due_date ASC`,
      [like, like, like]
    );
  }
  return queryAll(`${base} ORDER BY l.due_date ASC`);
}

function listAllLoans(limit = 100) {
  return queryAll(
    `SELECT l.*, b.title, u.full_name, u.membership_no FROM loans l
     JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id
     ORDER BY l.issue_date DESC LIMIT ?`,
    [limit]
  );
}

/* ---------------- Admin summary ---------------- */

function adminSummary() {
  return queryOne(`
    SELECT
      (SELECT COUNT(*) FROM books) AS book_titles,
      (SELECT COALESCE(SUM(total_copies), 0) FROM books) AS total_copies,
      (SELECT COALESCE(SUM(available_copies), 0) FROM books) AS available_copies,
      (SELECT COUNT(*) FROM users WHERE role = 'member') AS member_count,
      (SELECT COUNT(*) FROM loans WHERE status = 'issued') AS active_loans,
      (SELECT COUNT(*) FROM loans WHERE status = 'issued' AND due_date < ?) AS overdue_loans
  `, [todayISO()]);
}

function listMembers(search = "") {
  if (search) {
    const like = `%${search}%`;
    return queryAll(
      `SELECT * FROM users WHERE role = 'member' AND (full_name LIKE ? OR username LIKE ? OR membership_no LIKE ?) ORDER BY full_name`,
      [like, like, like]
    );
  }
  return queryAll(`SELECT * FROM users WHERE role = 'member' ORDER BY full_name`);
}

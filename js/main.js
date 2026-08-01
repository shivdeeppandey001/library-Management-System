/* ============================================================
   main.js — UI orchestration for StackShelf
   ============================================================ */

let currentUser = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const money = (n) => "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateOnly = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const isOverdue = (loan) => loan.status === "issued" && new Date(loan.due_date) < new Date();

function showToast(message, kind = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast--${kind}`;
  toast.textContent = message;
  $("#toast-stack").appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("toast--in"));
  setTimeout(() => {
    toast.classList.remove("toast--in");
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}

/* ---------------- Boot ---------------- */

window.addEventListener("DOMContentLoaded", async () => {
  try {
    await initDatabase();
  } catch (err) {
    $("#boot-screen").innerHTML = `<p class="boot-error">Couldn't start the database.<br>${err.message}</p>`;
    return;
  }
  $("#boot-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  wireAuthForms();
  wireAppEvents();
  showAuthTab("login");
});

/* ---------------- Auth ---------------- */

function showAuthTab(tab) {
  $$(".auth-tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  $("#login-form").classList.toggle("hidden", tab !== "login");
  $("#register-form").classList.toggle("hidden", tab !== "register");
  $("#auth-error").textContent = "";
}

function wireAuthForms() {
  $$(".auth-tab").forEach((t) => t.addEventListener("click", () => showAuthTab(t.dataset.tab)));

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = $("#login-username").value.trim();
    const password = $("#login-password").value;
    $("#auth-error").textContent = "";
    try {
      const user = await loginUser(username, password);
      enterApp(user);
    } catch (err) {
      $("#auth-error").textContent = err.message;
    }
  });

  $("#register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fullName = $("#reg-fullname").value.trim();
    const username = $("#reg-username").value.trim();
    const password = $("#reg-password").value;
    $("#auth-error").textContent = "";
    if (password.length < 6) {
      $("#auth-error").textContent = "Password must be at least 6 characters.";
      return;
    }
    try {
      const { membershipNo } = await registerMember({ fullName, username, password });
      showToast(`Membership created — number ${membershipNo}`, "success");
      const user = await loginUser(username, password);
      enterApp(user);
    } catch (err) {
      $("#auth-error").textContent = err.message;
    }
  });
}

function enterApp(user) {
  currentUser = user;
  $("#auth-screen").classList.add("hidden");
  $("#main-screen").classList.remove("hidden");
  $("#nav-fullname").textContent = user.full_name;
  $("#nav-role").textContent = user.role === "admin" ? "Librarian" : `Member · ${user.membership_no}`;
  $("#nav-admin-link").classList.toggle("hidden", user.role !== "admin");
  $("#nav-member-links").classList.toggle("hidden", user.role === "admin");
  navigateTo(user.role === "admin" ? "admin" : "catalog");
}

function logout() {
  currentUser = null;
  $("#main-screen").classList.add("hidden");
  $("#auth-screen").classList.remove("hidden");
  $("#login-form").reset();
  $("#register-form").reset();
  showAuthTab("login");
}

/* ---------------- Navigation ---------------- */

function navigateTo(view) {
  $$(".view").forEach((v) => v.classList.toggle("hidden", v.dataset.view !== view));
  $$(".nav-link").forEach((l) => l.classList.toggle("active", l.dataset.view === view));
  if (view === "catalog") renderCatalog("");
  if (view === "my-loans") renderMyLoans();
  if (view === "admin") renderAdmin();
}

function wireAppEvents() {
  $$(".nav-link").forEach((link) => link.addEventListener("click", () => navigateTo(link.dataset.view)));
  $("#logout-btn").addEventListener("click", logout);

  $("#catalog-search").addEventListener("input", (e) => renderCatalog(e.target.value.trim()));

  $("#add-book-form").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      addBook({
        title: $("#book-title").value.trim(),
        author: $("#book-author").value.trim(),
        isbn: $("#book-isbn").value.trim(),
        category: $("#book-category").value.trim(),
        copies: parseInt($("#book-copies").value, 10),
      });
      $("#add-book-form").reset();
      showToast("Book added to catalog", "success");
      renderAdminCatalog("");
      renderAdminSummary();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("#issue-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const bookId = parseInt($("#issue-book-id").value, 10);
    const memberLookup = $("#issue-member").value.trim();
    if (!bookId) { showToast("Pick a book from the list below first.", "error"); return; }
    try {
      const { memberName, dueDate } = issueBook({ bookId, memberLookup });
      showToast(`Issued to ${memberName} — due ${dateOnly(dueDate)}`, "success");
      $("#issue-form").reset();
      $("#issue-book-id").value = "";
      $("#issue-selected-book").textContent = "No book selected";
      renderAdminCatalog($("#admin-catalog-search").value.trim());
      renderActiveLoans("");
      renderAdminSummary();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("#admin-catalog-search").addEventListener("input", (e) => renderAdminCatalog(e.target.value.trim()));
  $("#loans-search").addEventListener("input", (e) => renderActiveLoans(e.target.value.trim()));
  $("#members-search").addEventListener("input", (e) => renderMembers(e.target.value.trim()));
}

/* ---------------- Member: catalog ---------------- */

function renderCatalog(search) {
  const books = listBooks(search);
  $("#catalog-grid").innerHTML = books.length
    ? books.map(bookCard).join("")
    : `<p class="empty-note">No books match your search.</p>`;
}

function bookCard(b) {
  const availableCls = b.available_copies > 0 ? "badge-available" : "badge-out";
  const availableText = b.available_copies > 0 ? `${b.available_copies} available` : "All copies out";
  return `
    <div class="book-card">
      <div class="book-card-spine"></div>
      <div class="book-card-body">
        <div class="book-category">${b.category}</div>
        <h3>${escapeHtml(b.title)}</h3>
        <p class="book-author">by ${escapeHtml(b.author)}</p>
        <p class="book-isbn mono">ISBN ${b.isbn}</p>
        <span class="badge ${availableCls}">${availableText}</span>
      </div>
    </div>`;
}

function renderMyLoans() {
  const loans = listLoansForUser(currentUser.id);
  const active = loans.filter((l) => l.status === "issued");
  const past = loans.filter((l) => l.status === "returned");

  $("#active-loans-list").innerHTML = active.length
    ? active.map(loanRow).join("")
    : `<p class="empty-note">You have no books checked out right now.</p>`;

  $("#past-loans-body").innerHTML = past.length
    ? past.map(
        (l) => `
      <tr>
        <td>${escapeHtml(l.title)}</td>
        <td>${dateOnly(l.issue_date)}</td>
        <td>${dateOnly(l.return_date)}</td>
        <td>${l.fine > 0 ? money(l.fine) : "—"}</td>
      </tr>`
      ).join("")
    : `<tr><td colspan="4" class="empty-note">No returned books yet.</td></tr>`;
}

function loanRow(l) {
  const overdue = isOverdue(l);
  return `
    <div class="loan-row ${overdue ? "loan-row--overdue" : ""}">
      <div>
        <div class="loan-title">${escapeHtml(l.title)}</div>
        <div class="loan-sub">by ${escapeHtml(l.author)}</div>
      </div>
      <div class="loan-due">
        <span>${overdue ? "Overdue since" : "Due"}</span>
        <b>${dateOnly(l.due_date)}</b>
      </div>
    </div>`;
}

/* ---------------- Admin ---------------- */

function renderAdmin() {
  renderAdminSummary();
  renderAdminCatalog("");
  renderActiveLoans("");
  renderMembers("");
}

function renderAdminSummary() {
  const s = adminSummary();
  $("#admin-book-titles").textContent = s.book_titles;
  $("#admin-copies").textContent = `${s.available_copies} / ${s.total_copies}`;
  $("#admin-member-count").textContent = s.member_count;
  $("#admin-active-loans").textContent = s.active_loans;
  $("#admin-overdue").textContent = s.overdue_loans;
}

function renderAdminCatalog(search) {
  const books = listBooks(search);
  $("#admin-catalog-body").innerHTML = books.length
    ? books
        .map(
          (b) => `
      <tr>
        <td>
          <div class="cell-title">${escapeHtml(b.title)}</div>
          <div class="cell-sub">${escapeHtml(b.author)} · <span class="mono">${b.isbn}</span></div>
        </td>
        <td>${b.category}</td>
        <td>${b.available_copies} / ${b.total_copies}</td>
        <td>
          <button class="btn-mini" onclick="selectBookForIssue(${b.id}, '${escapeAttr(b.title)}')" ${b.available_copies <= 0 ? "disabled" : ""}>Issue</button>
          <button class="btn-mini btn-mini-danger" onclick="handleDeleteBook(${b.id})">Delete</button>
        </td>
      </tr>`
        )
        .join("")
    : `<tr><td colspan="4" class="empty-note">No books match your search.</td></tr>`;
}

function selectBookForIssue(bookId, title) {
  $("#issue-book-id").value = bookId;
  $("#issue-selected-book").textContent = `Selected: ${title}`;
  $("#issue-member").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function handleDeleteBook(bookId) {
  if (!confirm("Remove this book from the catalog?")) return;
  try {
    deleteBook(bookId);
    showToast("Book removed", "success");
    renderAdminCatalog($("#admin-catalog-search").value.trim());
    renderAdminSummary();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function renderActiveLoans(search) {
  const loans = listActiveLoans(search);
  $("#active-loans-body").innerHTML = loans.length
    ? loans
        .map((l) => {
          const overdue = isOverdue(l);
          return `
      <tr class="${overdue ? "row-overdue" : ""}">
        <td>${escapeHtml(l.title)}</td>
        <td>${escapeHtml(l.full_name)}<br><span class="cell-sub mono">${l.membership_no}</span></td>
        <td>${dateOnly(l.issue_date)}</td>
        <td>${dateOnly(l.due_date)} ${overdue ? '<span class="badge badge-overdue">Overdue</span>' : ""}</td>
        <td><button class="btn-mini" onclick="handleReturnBook(${l.id})">Mark returned</button></td>
      </tr>`;
        })
        .join("")
    : `<tr><td colspan="5" class="empty-note">No active loans.</td></tr>`;
}

function handleReturnBook(loanId) {
  try {
    const { fine } = returnBook(loanId);
    showToast(fine > 0 ? `Returned — fine due: ${money(fine)}` : "Returned — no fine", fine > 0 ? "error" : "success");
    renderActiveLoans($("#loans-search").value.trim());
    renderAdminCatalog($("#admin-catalog-search").value.trim());
    renderAdminSummary();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function renderMembers(search) {
  const members = listMembers(search);
  $("#members-body").innerHTML = members.length
    ? members
        .map(
          (m) => `
      <tr>
        <td class="mono">${m.membership_no}</td>
        <td>${escapeHtml(m.full_name)}</td>
        <td>${escapeHtml(m.username)}</td>
        <td>${dateOnly(m.created_at)}</td>
      </tr>`
        )
        .join("")
    : `<tr><td colspan="4" class="empty-note">No members found.</td></tr>`;
}

/* ---------------- Utilities ---------------- */

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
function escapeAttr(str) {
  return String(str).replace(/'/g, "\\'").replace(/"/g, "&quot;");
}

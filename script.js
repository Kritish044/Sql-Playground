const statusEl = document.getElementById("db-status");
const dbfileInput = document.getElementById("dbfile");
const downloadLink = document.getElementById("downloadLink");
const demoBtn = document.getElementById("demoBtn");
const runBtn = document.getElementById("runBtn");
const sqlBox = document.getElementById("sql");
const errorEl = document.getElementById("error");
const tableWrap = document.getElementById("table-wrap");
const metaEl = document.getElementById("meta");
const snippets = document.getElementById("snippets");
init();
function init() {
  refreshDbStatus();
  dbfileInput.addEventListener("change", async () => {
    const file = dbfileInput.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("dbfile", file);
    const res = await fetch("/api/upload-db", { method: "POST", body: fd });
    const data = await res.json();
    if (!data.ok) return showError(data.error || "Upload failed");
    showError();
    refreshDbStatus();
  });
  demoBtn.addEventListener("click", async () => {
    const res = await fetch("/api/demo", { method: "POST" });
    const data = await res.json();
    if (!data.ok) return showError(data.error || "Could not create demo DB");
    showError();
    refreshDbStatus();
  });
  runBtn.addEventListener("click", runQuery);
  sqlBox.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      runQuery();
    }
  });
  snippets.addEventListener("change", () => {
    if (snippets.value) {
      sqlBox.value = snippets.value;
      snippets.value = "";
      sqlBox.focus();
    }
  });
}
async function refreshDbStatus() {
  try {
    const res = await fetch("/api/db");
    const data = await res.json();
    if (data.attached) {
      statusEl.textContent = `Attached: ${data.dbFile}`;
      downloadLink.hidden = false;
      downloadLink.href = "/api/download";
    } else {
      statusEl.textContent = "No database attached";
      downloadLink.hidden = true;
      downloadLink.removeAttribute("href");
    }
  } catch (e) {
    showError(e.message || "Failed to get DB status");
  }
}
function showError(msg) {
  if (!msg) {
    errorEl.hidden = true;
    errorEl.textContent = "";
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = msg;
}
async function runQuery() {
  const sql = (sqlBox.value || "").trim();
  if (!sql) return showError("Write a SQL statement first.");
  showError();
  metaEl.textContent = "Running…";
  tableWrap.innerHTML = "";
  try {
    const res = await fetch("/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql }),
    });
    const data = await res.json();
    if (!data.ok) return showError(data.error || "Query failed");
    if (data.type === "rows") {
      renderTable(data.columns || [], data.rows || []);
      metaEl.textContent = `${(data.rows || []).length} row(s)`;
    } else if (data.type === "result") {
      metaEl.textContent = `OK — changes: ${data.changes ?? 0}${
        data.lastID != null ? `, lastID: ${data.lastID}` : ""
      }`;
    } else {
      metaEl.textContent = "Done";
    }
  } catch (e) {
    showError(e.message || "Network error");
  }
}
function renderTable(columns, rows) {
  if (!rows.length && !columns.length) {
    tableWrap.innerHTML = `<div class="empty">(No rows)</div>`;
    return;
  }
  if (!columns.length && rows.length) {
    columns = Object.keys(rows[0]);
  }
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const trHead = document.createElement("tr");
  for (const col of columns) {
    const th = document.createElement("th");
    th.textContent = col;
    trHead.appendChild(th);
  }
  thead.appendChild(trHead);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const r of rows) {
    const tr = document.createElement("tr");
    for (const col of columns) {
      const td = document.createElement("td");
      const val = r[col];
      td.textContent = formatVal(val);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  tableWrap.innerHTML = "";
  tableWrap.appendChild(table);
}
function formatVal(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

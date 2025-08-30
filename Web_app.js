const API = location.origin.replace(/\/$/, "") + "/api";
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const toastBox = $("#toast");
function toast(msg, type="ok"){
  const el = document.createElement("div");
  el.className = "toast " + (type==="ok" ? "ok" : "err");
  el.textContent = msg;
  toastBox.appendChild(el);
  setTimeout(()=> el.remove(), 2600);
}

const state = {
  token: localStorage.getItem("token") || null,
  user: null
};

function setAuthedUI(authed){
  $("#nav-dashboard").classList.toggle("hidden", !authed);
  $("#nav-logout").classList.toggle("hidden", !authed);
  $("#auth").classList.toggle("hidden", authed);
  $("#dash").classList.toggle("hidden", !authed);
}

async function api(path, opts={}){
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (state.token) headers.Authorization = "Bearer " + state.token;
  const res = await fetch(API + path, { ...opts, headers });
  const data = await res.json().catch(()=> ({}));
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
  return data;
}

// ----- Auth -----
$("#registerForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const name = $("#rName").value.trim();
  const email = $("#rEmail").value.trim();
  const password = $("#rPass").value;
  try{
    const { token, user } = await api("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password })
    });
    state.token = token; state.user = user;
    localStorage.setItem("token", token);
    toast("Welcome, " + user.name + "!");
    loadDashboard();
  }catch(err){
    toast(err.message, "err");
  }
});

$("#loginForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const email = $("#lEmail").value.trim();
  const password = $("#lPass").value;
  try{
    const { token, user } = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    state.token = token; state.user = user;
    localStorage.setItem("token", token);
    toast("Logged in!");
    loadDashboard();
  }catch(err){
    toast(err.message, "err");
  }
});

$("#nav-logout").addEventListener("click", (e)=>{
  e.preventDefault();
  state.token = null; state.user = null;
  localStorage.removeItem("token");
  setAuthedUI(false);
});

async function loadDashboard(){
  try{
    const me = await api("/me");
    state.user = me;
    $("#uName").textContent = me.name;
    $("#uEmail").textContent = me.email;
    $("#uAcct").textContent = me.accountNumber;
    $("#uBal").textContent = formatCurrency(me.balance);
    setAuthedUI(true);
    await loadTx();
  }catch(e){
    toast("Please login again", "err");
    setAuthedUI(false);
  }
}

function formatCurrency(n){ return "$" + Number(n).toFixed(2); }

// Deposit
$("#depositForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const amt = Number($("#depAmount").value);
  if (!amt || amt <= 0) return toast("Enter a positive amount", "err");
  try{
    const { balance } = await api("/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: amt })
    });
    $("#uBal").textContent = formatCurrency(balance);
    $("#depAmount").value = "";
    toast("Deposit successful ✔️");
    await loadTx();
  }catch(err){
    toast(err.message, "err");
  }
});

// Transactions
async function loadTx(){
  const body = $("#txBody");
  body.innerHTML = `<tr><td colspan="5" class="muted">Loading…</td></tr>`;
  try{
    const rows = await api("/transactions");
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="5" class="muted">No transactions yet</td></tr>`;
      return;
    }
    body.innerHTML = rows.map(r => `
      <tr>
        <td>${r.id}</td>
        <td>${r.type}</td>
        <td>${formatCurrency(r.amount)}</td>
        <td>${formatCurrency(r.balanceAfter)}</td>
        <td>${new Date(r.createdAt).toLocaleString()}</td>
      </tr>
    `).join("");
  }catch(e){
    body.innerHTML = `<tr><td colspan="5" class="muted">Failed to load</td></tr>`;
  }
}

// Init
document.getElementById("year").textContent = new Date().getFullYear();
if (state.token) loadDashboard();
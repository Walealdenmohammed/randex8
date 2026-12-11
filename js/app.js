/* =============================================================
   1) أدوات مساعدة عامة
   ============================================================= */
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const money = (value) => `${Number(value || 0).toLocaleString("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${db.settings.currency}`;
const todayISO = () => new Date().toISOString().slice(0, 10);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

/* أدوات تصفية البيانات المشتركة */
function textMatches(query, values) { return !query || values.some(value => String(value ?? "").toLowerCase().includes(query)); }
function dateMatches(value, from, to) { const date=String(value || "").slice(0,10); return (!from || date>=from) && (!to || date<=to); }
function filterValue(id) { return (document.getElementById(id)?.value || "").trim().toLowerCase(); }


let cart = [];
let activeModalSubmit = null;
let currentUser = null;

/* صلاحيات الصفحات حسب دور المستخدم */
const roleLabels = { admin: "مدير النظام", cashier: "كاشير", accountant: "محاسب" };
const rolePages = {
  admin: ["dashboard", "sales", "products", "purchases", "customers", "suppliers", "expenses", "reports", "users", "audit", "shifts", "cash"],
  cashier: ["dashboard", "sales", "shifts", "cash"],
  accountant: ["dashboard", "purchases", "expenses", "reports", "audit", "cash"]
};
function canOpenPage(page) { return !!currentUser && (rolePages[currentUser.role] || []).includes(page); }

/* =============================================================
   سجل التدقيق والخزينة والورديات
   ============================================================= */
function logActivity(action, section, details) {
  if (!Array.isArray(db.auditLog)) db.auditLog = [];
  db.auditLog.push({ id: nextId(db.auditLog), at: new Date().toISOString(), userId: currentUser?.id || null, user: currentUser?.name || "النظام", action, section, details });
  if (db.auditLog.length > 5000) db.auditLog = db.auditLog.slice(-5000);
  saveDatabase();
}
function activeShift() { return db.shifts.find(item => item.status === "open") || null; }
function addCashMovement(direction, amount, description, reference = null) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return false;
  const shift = activeShift();
  db.cashMovements.push({ id: nextId(db.cashMovements), at: new Date().toISOString(), direction, amount: value, description, user: currentUser?.name || "النظام", userId: currentUser?.id || null, shiftId: shift?.id || null, reference });
  logActivity(direction === "in" ? "سند قبض" : "سند صرف", "الخزينة", `${description} — ${money(value)}`);
  return true;
}
function shiftTotals(shift) {
  const moves = db.cashMovements.filter(item => item.shiftId === shift.id);
  const incoming = moves.filter(item => item.direction === "in").reduce((sum,item)=>sum+Number(item.amount),0);
  const outgoing = moves.filter(item => item.direction === "out").reduce((sum,item)=>sum+Number(item.amount),0);
  return { incoming, outgoing, expected: Number(shift.openingCash || 0) + incoming - outgoing };
}


/* تسجيل الدخول والخروج */
const LOGIN_STORAGE_KEY = "pharmacyRememberedLogin";
function restoreRememberedLogin() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOGIN_STORAGE_KEY) || "null");
    if (saved && typeof saved.username === "string" && typeof saved.password === "string") {
      $("#loginUsername").value = saved.username;
      $("#loginPassword").value = saved.password;
      $("#rememberLogin").checked = true;
    }
  } catch { localStorage.removeItem(LOGIN_STORAGE_KEY); }
}
function saveLoginPreference(username, password) {
  try {
    if ($("#rememberLogin").checked) localStorage.setItem(LOGIN_STORAGE_KEY, JSON.stringify({ username, password }));
    else localStorage.removeItem(LOGIN_STORAGE_KEY);
  } catch { $("#loginError").textContent = "تعذر حفظ بيانات الدخول على هذا الجهاز."; }
}
function login(username, password) {
  const user = db.users.find(item => item.username.toLowerCase() === username.trim().toLowerCase() && item.password === password && item.active);
  if (!user) return false;
  currentUser = user;
  saveLoginPreference(username.trim(), password);
  logActivity("تسجيل دخول", "المستخدمون", `دخول المستخدم ${user.username}`);
  $("#loginScreen").classList.add("is-hidden");
  $("#appShell").classList.remove("is-locked");
  $("#currentUserName").textContent = user.name;
  $("#currentUserRole").textContent = roleLabels[user.role] || "مستخدم";
  $("#userAvatar").textContent = user.name.trim().charAt(0) || "م";
  $$(".nav-link").forEach(button => { button.hidden = !canOpenPage(button.dataset.page); });
  $("#shiftQuickButton").hidden = !canOpenPage("shifts");
  navigateTo("dashboard");
  return true;
}
function logout() {
  if (currentUser) logActivity("تسجيل خروج", "المستخدمون", `خروج المستخدم ${currentUser.username}`);
  currentUser = null; cart = [];
  $("#appShell").classList.add("is-locked");
  $("#loginScreen").classList.remove("is-hidden");
  $("#loginForm").reset(); $("#loginError").textContent = "";
  restoreRememberedLogin();
  $("#loginUsername").focus();
}
$("#loginForm").addEventListener("submit", event => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const ok = login(String(values.get("username") || ""), String(values.get("password") || ""));
  $("#loginError").textContent = ok ? "" : "بيانات الدخول غير صحيحة أو أن الحساب معطّل.";
});
$("#toggleLoginPassword").addEventListener("click", () => {
  const input = $("#loginPassword");
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  $("#toggleLoginPassword").textContent = visible ? "◎" : "◉";
  $("#toggleLoginPassword").setAttribute("aria-label", visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
  $("#toggleLoginPassword").setAttribute("aria-pressed", String(visible));
});
$("#logoutButton").addEventListener("click", logout);

/* =============================================================
   2) التنقل بين صفحات النظام
   ============================================================= */
const pageNames = {
  dashboard: "لوحة التحكم", sales: "نقطة البيع", products: "المنتجات والمخزون",
  purchases: "المشتريات", customers: "العملاء", suppliers: "الموردون",
  expenses: "المصروفات", reports: "التقارير والتحليلات", users: "إدارة المستخدمين",
  audit: "سجل العمليات", shifts: "إدارة الورديات", cash: "الخزينة"
};

function navigateTo(page) {
  if (!canOpenPage(page)) return;
  $$(".page").forEach(section => section.classList.toggle("active", section.id === `page-${page}`));
  $$(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  $("#pageTitle").textContent = pageNames[page] || "نظام الإدارة";
  closeMobileSidebar();
  renderAll();
}

$$(".nav-link").forEach(button => button.addEventListener("click", () => navigateTo(button.dataset.page)));
$$("[data-go]").forEach(button => button.addEventListener("click", () => navigateTo(button.dataset.go)));
function openMobileSidebar() {
  $("#sidebar").classList.add("open");
  $("#sidebarBackdrop").classList.add("visible");
  document.body.classList.add("sidebar-open");
}
function closeMobileSidebar() {
  $("#sidebar").classList.remove("open");
  $("#sidebarBackdrop").classList.remove("visible");
  document.body.classList.remove("sidebar-open");
}
$("#menuToggle").addEventListener("click", () => $("#sidebar").classList.contains("open") ? closeMobileSidebar() : openMobileSidebar());
$("#sidebarBackdrop").addEventListener("click", closeMobileSidebar);
$("#sidebarClose").addEventListener("click", closeMobileSidebar);
document.addEventListener("keydown", event => { if (event.key === "Escape") closeMobileSidebar(); });

/* =============================================================
   3) وظائف عرض البيانات والجداول
   ============================================================= */
function emptyRow(columns, message = "لا توجد بيانات مسجلة حالياً") {
  return `<tr><td colspan="${columns}" class="empty-row">${message}</td></tr>`;
}

function renderDashboard() {
  const todaySales = db.sales.filter(sale => sale.date === todayISO());
  const totalToday = todaySales.reduce((sum, sale) => sum + sale.total, 0);
  const lowStock = db.products.filter(product => product.stock <= product.minStock);

  $("#statSales").textContent = money(totalToday);
  $("#statProducts").textContent = db.products.length;
  $("#statLowStock").textContent = lowStock.length;
  $("#statInvoices").textContent = todaySales.length;

  $("#recentSalesBody").innerHTML = db.sales.slice(-5).reverse().map(sale => `
    <tr><td>#${sale.id}</td><td>${escapeHTML(sale.date)}</td><td>${sale.items.length}</td><td>${money(sale.total)}</td></tr>
  `).join("") || emptyRow(4);

  $("#lowStockList").innerHTML = lowStock.slice(0, 6).map(product => `
    <div class="alert-item"><div><strong>${escapeHTML(product.name)}</strong><small>الحد الأدنى: ${product.minStock}</small></div><span class="alert-qty">${product.stock} متبقي</span></div>
  `).join("") || `<p>لا توجد تنبيهات مخزون حالياً.</p>`;
}

function renderProducts() {
  const query = ($("#productSearch")?.value || "").trim().toLowerCase();
  const filtered = db.products.filter(product =>
    product.name.toLowerCase().includes(query) || product.barcode.includes(query)
  );
  $("#productCount").textContent = `${filtered.length} منتج`;
  $("#productsBody").innerHTML = filtered.map(product => {
    const low = product.stock <= product.minStock;
    return `<tr>
      <td><strong>${escapeHTML(product.name)}</strong></td><td>${escapeHTML(product.barcode)}</td>
      <td>${escapeHTML(product.category)}</td><td>${money(product.price)}</td><td>${product.stock}</td>
      <td>${escapeHTML(product.expiry || "—")}</td>
      <td><span class="soft-badge ${low ? "warning" : ""}">${low ? "مخزون منخفض" : "متوفر"}</span></td>
      <td class="record-actions"><button class="small-action" data-edit="product" data-id="${product.id}">تعديل</button><button class="small-action danger-action" data-delete="product" data-id="${product.id}">حذف</button></td>
    </tr>`;
  }).join("") || emptyRow(8);
}

function renderCustomers() {
  const q=filterValue("customerSearch");
  const rows=db.customers.filter(x=>textMatches(q,[x.name,x.phone,x.email,x.createdAt]));
  $("#customersBody").innerHTML=rows.map(customer=>`<tr><td>${escapeHTML(customer.name)}</td><td>${escapeHTML(customer.phone||"—")}</td><td>${escapeHTML(customer.email||"—")}</td><td>${escapeHTML(customer.createdAt||"—")}</td><td class="record-actions"><button class="small-action" data-edit="customer" data-id="${customer.id}">تعديل</button><button class="small-action danger-action" data-delete="customer" data-id="${customer.id}">حذف</button></td></tr>`).join("")||emptyRow(5);
}

function renderSuppliers() {
  const q=filterValue("supplierSearch");
  const rows=db.suppliers.filter(x=>textMatches(q,[x.name,x.phone,x.email,x.notes]));
  $("#suppliersBody").innerHTML=rows.map(supplier=>`<tr><td>${escapeHTML(supplier.name)}</td><td>${escapeHTML(supplier.phone||"—")}</td><td>${escapeHTML(supplier.email||"—")}</td><td>${escapeHTML(supplier.notes||"—")}</td><td class="record-actions"><button class="small-action" data-edit="supplier" data-id="${supplier.id}">تعديل</button><button class="small-action danger-action" data-delete="supplier" data-id="${supplier.id}">حذف</button></td></tr>`).join("")||emptyRow(5);
}

function renderPurchases() {
  const q=filterValue("purchaseSearch"),from=filterValue("purchaseFrom"),to=filterValue("purchaseTo");
  const rows=db.purchases.slice().reverse().filter(x=>textMatches(q,[x.id,x.supplier,x.product,x.date])&&dateMatches(x.date,from,to));
  $("#purchasesBody").innerHTML=rows.map(purchase=>`<tr><td>#${purchase.id}</td><td>${escapeHTML(purchase.date)}</td><td>${escapeHTML(purchase.supplier)}</td><td>${escapeHTML(purchase.product)}</td><td>${purchase.quantity}</td><td>${money(purchase.total)}</td><td class="record-actions"><button class="small-action" data-edit="purchase" data-id="${purchase.id}">تعديل</button><button class="small-action danger-action" data-delete="purchase" data-id="${purchase.id}">حذف</button></td></tr>`).join("")||emptyRow(7);
}

function renderUsers() {
  const roleNames = { admin: "مدير النظام", cashier: "كاشير", accountant: "محاسب" };
  const q=filterValue("userSearch");
  const visibleUsers=db.users.filter(user=>textMatches(q,[user.name,user.username,user.role,user.active?"نشط":"معطل"]));
  $("#usersBody").innerHTML = visibleUsers.map(user => {
    const isCurrent = currentUser && user.id === currentUser.id;
    return `<tr><td><strong>${escapeHTML(user.name)}</strong></td><td>${escapeHTML(user.username)}</td><td>${roleNames[user.role] || "مستخدم"}</td><td><span class="soft-badge ${user.active ? "" : "warning"}">${user.active ? "نشط" : "معطّل"}</span></td><td class="user-actions"><button class="small-action" data-toggle-user="${user.id}" ${isCurrent ? "disabled" : ""}>${user.active ? "تعطيل" : "تفعيل"}</button><button class="small-action" data-edit="user" data-id="${user.id}" ${isCurrent ? "disabled" : ""}>تعديل</button><button class="small-action danger-action" data-delete="user" data-id="${user.id}" ${isCurrent ? "disabled" : ""}>حذف</button></td></tr>`;
  }).join("") || emptyRow(5);
  $$('[data-toggle-user]').forEach(button => button.addEventListener('click', () => {
    const user = db.users.find(item => item.id === Number(button.dataset.toggleUser));
    if (!user || user.id === currentUser.id) return;
    if (user.role === 'admin' && user.active && db.users.filter(item => item.role === 'admin' && item.active).length === 1) return alert('يجب الاحتفاظ بحساب مدير واحد نشط على الأقل.');
    user.active = !user.active;
    logActivity(user.active ? "تفعيل مستخدم" : "تعطيل مستخدم", "المستخدمون", `تغيير حالة ${user.username}`);
    saveDatabase(); renderUsers();
  }));

}

function renderExpenses() {
  const q=filterValue("expenseSearch"),from=filterValue("expenseFrom"),to=filterValue("expenseTo");
  const rows=db.expenses.slice().reverse().filter(x=>textMatches(q,[x.title,x.category,x.notes,x.amount])&&dateMatches(x.date,from,to));
  $("#expensesBody").innerHTML=rows.map(expense=>`<tr><td>${escapeHTML(expense.date)}</td><td>${escapeHTML(expense.title)}</td><td>${escapeHTML(expense.category)}</td><td>${money(expense.amount)}</td><td>${escapeHTML(expense.notes||"—")}</td><td class="record-actions"><button class="small-action" data-edit="expense" data-id="${expense.id}">تعديل</button><button class="small-action danger-action" data-delete="expense" data-id="${expense.id}">حذف</button></td></tr>`).join("")||emptyRow(6);
}

/* =============================================================
   4) منطق نقطة البيع والسلة
   ============================================================= */
function renderSaleProducts() {
  const query = ($("#saleSearch").value || "").trim().toLowerCase();
  const products = db.products.filter(product => product.stock > 0 &&
    (product.name.toLowerCase().includes(query) || product.barcode.includes(query)));
  $("#saleProductList").innerHTML = products.map(product => `
    <button class="sale-product" data-add-product="${product.id}">
      <strong>${escapeHTML(product.name)}</strong>
      <small>${money(product.price)} · المتوفر ${product.stock}</small>
    </button>
  `).join("") || `<p>لا توجد منتجات مطابقة أو متاحة.</p>`;
  $$("[data-add-product]").forEach(button => button.addEventListener("click", () => addToCart(Number(button.dataset.addProduct))));
}

function addToCart(productId) {
  const product = db.products.find(item => item.id === productId);
  if (!product) return;
  const line = cart.find(item => item.productId === productId);
  if ((line?.quantity || 0) + 1 > product.stock) return alert("الكمية المطلوبة أكبر من المخزون المتاح.");
  if (line) line.quantity += 1;
  else cart.push({ productId, quantity: 1 });
  renderCart();
}

function changeCartQuantity(productId, delta) {
  const line = cart.find(item => item.productId === productId);
  const product = db.products.find(item => item.id === productId);
  if (!line || !product) return;
  const next = line.quantity + delta;
  if (next <= 0) cart = cart.filter(item => item.productId !== productId);
  else if (next <= product.stock) line.quantity = next;
  else alert("لا توجد كمية كافية في المخزون.");
  renderCart();
}

function cartTotals() {
  const subtotal = cart.reduce((sum, line) => {
    const product = db.products.find(item => item.id === line.productId);
    return sum + (product ? product.price * line.quantity : 0);
  }, 0);
  const tax = subtotal * db.settings.taxRate;
  return { subtotal, tax, total: subtotal + tax };
}

function renderCart() {
  $("#cartBody").innerHTML = cart.map(line => {
    const product = db.products.find(item => item.id === line.productId);
    if (!product) return "";
    return `<tr>
      <td>${escapeHTML(product.name)}</td>
      <td><div class="qty-control"><button data-qty="${product.id}" data-delta="-1">−</button><b>${line.quantity}</b><button data-qty="${product.id}" data-delta="1">+</button></div></td>
      <td>${money(product.price * line.quantity)}</td>
      <td><button class="remove-item" data-remove="${product.id}">×</button></td>
    </tr>`;
  }).join("") || emptyRow(4, "أضف المنتجات إلى الفاتورة");
  $$("[data-qty]").forEach(button => button.addEventListener("click", () => changeCartQuantity(Number(button.dataset.qty), Number(button.dataset.delta))));
  $$("[data-remove]").forEach(button => button.addEventListener("click", () => {
    cart = cart.filter(line => line.productId !== Number(button.dataset.remove)); renderCart();
  }));
  const totals = cartTotals();
  $("#subtotal").textContent = money(totals.subtotal);
  $("#tax").textContent = money(totals.tax);
  $("#grandTotal").textContent = money(totals.total);
}

function printInvoice(sale) {
  if (!sale) return alert("تعذر العثور على بيانات الفاتورة.");
  const printWindow = window.open("", "_blank", "width=800,height=700");
  if (!printWindow) return alert("تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.");
  const rows = (sale.items || []).map((item, index) => `<tr><td>${index + 1}</td><td>${escapeHTML(item.name)}</td><td>${Number(item.quantity)}</td><td>${money(item.price)}</td><td>${money(item.price * item.quantity)}</td></tr>`).join("");
  printWindow.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة رقم ${sale.id}</title><style>
    body{font-family:Tahoma,Arial,sans-serif;color:#17231f;margin:0;padding:24px;font-size:14px} .receipt{max-width:760px;margin:auto}header{text-align:center;border-bottom:2px solid #176b5b;padding-bottom:14px;margin-bottom:18px}h1{font-size:23px;margin:0 0 6px;color:#176b5b}p{margin:4px 0;color:#555}.meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:16px 0}.meta div{margin:4px 0}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{border:1px solid #d9e1dd;padding:9px;text-align:right}th{background:#edf4f1}.totals{width:min(320px,100%);margin-right:auto}.totals div{display:flex;justify-content:space-between;padding:6px 0}.grand{border-top:2px solid #176b5b;font-weight:bold;font-size:17px}.thanks{text-align:center;margin-top:28px;color:#555}@media print{body{padding:0}.receipt{max-width:none}}
    </style></head><body><main class="receipt"><header><h1>فاتورة مبيعات</h1><p>نظام إدارة الصيدلية</p></header><section class="meta"><div><div><b>رقم الفاتورة:</b> #${sale.id}</div><div><b>التاريخ:</b> ${escapeHTML(sale.date || "")}</div></div><div><div><b>العميل:</b> ${escapeHTML(sale.customer || "عميل نقدي")}</div><div><b>الموظف:</b> ${escapeHTML(sale.user || "")}</div></div></section><table><thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table><section class="totals"><div><span>الإجمالي قبل الضريبة</span><b>${money(sale.subtotal)}</b></div><div><span>الضريبة</span><b>${money(sale.tax)}</b></div><div class="grand"><span>الإجمالي النهائي</span><b>${money(sale.total)}</b></div></section><p class="thanks">شكراً لزيارتكم</p></main><script>window.onload=()=>{window.print();window.onafterprint=()=>window.close();};<\/script></body></html>`);
  printWindow.document.close();
}

function completeSale() {
  if (!cart.length) return alert("الفاتورة فارغة. أضف منتجاً أولاً.");
  if (!activeShift()) return alert("يجب فتح وردية قبل إتمام البيع. انتقل إلى صفحة الورديات وافتح وردية جديدة.");
  const totals = cartTotals();
  const sale = {
    id: nextId(db.sales),
    date: todayISO(),
    customer: $("#saleCustomer").value.trim() || "عميل نقدي",
    items: cart.map(line => {
      const product = db.products.find(item => item.id === line.productId);
      return { productId: product.id, name: product.name, quantity: line.quantity, price: product.price, cost: product.cost };
    }),
    subtotal: totals.subtotal, tax: totals.tax, total: totals.total, shiftId: activeShift()?.id || null, userId: currentUser?.id || null, user: currentUser?.name || ""
  };
  cart.forEach(line => {
    const product = db.products.find(item => item.id === line.productId);
    product.stock -= line.quantity;
  });
  db.sales.push(sale);
  addCashMovement("in", sale.total, `مبيعات الفاتورة #${sale.id}`, { type: "sale", id: sale.id });
  logActivity("إتمام بيع", "المبيعات", `فاتورة #${sale.id} بقيمة ${money(sale.total)}`);
  saveDatabase();
  cart = [];
  $("#saleCustomer").value = "";
  renderCart(); renderAll();
  if (confirm(`تم حفظ الفاتورة رقم ${sale.id} بنجاح. الإجمالي: ${money(sale.total)}\nهل تريد طباعة الفاتورة الآن؟`)) printInvoice(sale);
}

/* عرض سجل العمليات */
function renderAudit() {
  const query = ( $("#auditSearch")?.value || "" ).trim().toLowerCase();
  const from=filterValue("auditFrom"),to=filterValue("auditTo");
  const rows = [...db.auditLog].reverse().filter(row => `${row.user} ${row.action} ${row.section} ${row.details}`.toLowerCase().includes(query)&&dateMatches(row.at,from,to));
  $("#auditCount").textContent = `${rows.length} عملية`;
  $("#auditBody").innerHTML = rows.map(row => `<tr><td>${new Date(row.at).toLocaleString("ar-SA")}</td><td>${escapeHTML(row.user)}</td><td>${escapeHTML(row.action)}</td><td>${escapeHTML(row.section)}</td><td>${escapeHTML(row.details)}</td></tr>`).join("") || emptyRow(5);
}

/* عرض حالة الورديات وسجلها */
function renderShifts() {
  const shift = activeShift();
  $("#shiftStatus").textContent = shift ? "وردية مفتوحة" : "لا توجد وردية مفتوحة";
  if (shift) {
    const totals = shiftTotals(shift);
    $("#shiftExpected").textContent = money(totals.expected);
    $("#shiftSales").textContent = money(db.sales.filter(sale => sale.shiftId === shift.id).reduce((sum,sale)=>sum+sale.total,0));
    $("#shiftDetails").textContent = `بدأت بواسطة ${shift.openedBy} — ${new Date(shift.openedAt).toLocaleString("ar-SA")}`;
  } else {
    $("#shiftExpected").textContent = money(0); $("#shiftSales").textContent = money(0); $("#shiftDetails").textContent = "لا توجد وردية نشطة حالياً.";
  }
  $("#openShiftBtn").disabled = !!shift;
  $("#closeShiftBtn").disabled = !shift;
  const quickShiftButton = $("#shiftQuickButton");
  if (quickShiftButton) {
    quickShiftButton.textContent = shift ? "إيقاف الوردية" : "بدء الوردية";
    quickShiftButton.classList.toggle("is-open", !!shift);
    quickShiftButton.setAttribute("aria-label", shift ? "إيقاف الوردية الحالية" : "بدء وردية جديدة");
  }
  const shiftQuery=filterValue("shiftSearch");
  const visibleShifts=[...db.shifts].reverse().filter(item=>textMatches(shiftQuery,[item.id,item.openedBy,item.status,item.closedBy]));
  $("#shiftsBody").innerHTML = visibleShifts.map(item => {
    const totals = shiftTotals(item);
    const variance = item.actualCash == null ? null : Number(item.actualCash) - totals.expected;
    return `<tr><td>#${item.id}</td><td>${escapeHTML(item.openedBy)}</td><td>${new Date(item.openedAt).toLocaleString("ar-SA")}</td><td>${item.closedAt ? new Date(item.closedAt).toLocaleString("ar-SA") : "—"}</td><td>${money(item.openingCash)}</td><td>${money(totals.expected)}</td><td>${item.actualCash == null ? "—" : money(item.actualCash)}</td><td>${variance == null ? "—" : money(variance)}</td><td><span class="soft-badge ${item.status === "open" ? "warning" : ""}">${item.status === "open" ? "مفتوحة" : "مغلقة"}</span></td></tr>`;
  }).join("") || emptyRow(9);
}

/* ملخص الخزينة وحركاتها */
function renderCash() {
  const shift = activeShift();
  const cashQuery=filterValue("cashSearch"),cashFrom=filterValue("cashFrom"),cashTo=filterValue("cashTo");
  const moves = [...db.cashMovements].reverse().filter(item=>textMatches(cashQuery,[item.direction==="in"?"قبض":"صرف",item.description,item.user,item.amount])&&dateMatches(item.at,cashFrom,cashTo));
  const inTotal = db.cashMovements.filter(item=>item.direction === "in").reduce((sum,item)=>sum+Number(item.amount),0);
  const outTotal = db.cashMovements.filter(item=>item.direction === "out").reduce((sum,item)=>sum+Number(item.amount),0);
  const latestShift = shift || db.shifts.slice().sort((a,b)=>new Date(b.openedAt)-new Date(a.openedAt))[0];
  const balance = latestShift ? (shift ? shiftTotals(shift).expected : Number(latestShift.actualCash ?? shiftTotals(latestShift).expected)) : 0;
  $("#cashBalance").textContent = money(balance); $("#cashIn").textContent = money(inTotal); $("#cashOut").textContent = money(outTotal);
  $("#cashMovementsBody").innerHTML = moves.map(item=>`<tr><td>${new Date(item.at).toLocaleString("ar-SA")}</td><td><span class="soft-badge ${item.direction === "out" ? "warning" : ""}">${item.direction === "in" ? "قبض" : "صرف"}</span></td><td>${escapeHTML(item.description)}</td><td>${escapeHTML(item.user)}</td><td>${money(item.amount)}</td></tr>`).join("") || emptyRow(5);
}

/* =============================================================
   5) التقارير والإحصائيات
   ============================================================= */
function renderReports() {
  const reportFrom=filterValue("reportFrom"),reportTo=filterValue("reportTo"),reportQuery=filterValue("reportSearch");
  const periodSales=db.sales.filter(sale=>dateMatches(sale.date,reportFrom,reportTo));
  const periodExpenses=db.expenses.filter(expense=>dateMatches(expense.date,reportFrom,reportTo));
  const salesTotal=periodSales.reduce((sum,sale)=>sum+sale.total,0);
  const expensesTotal=periodExpenses.reduce((sum,expense)=>sum+Number(expense.amount),0);
  const stockValue = db.products.reduce((sum, product) => sum + product.cost * product.stock, 0);
  const grossProfit = periodSales.reduce((sum, sale) =>
    sum + sale.items.reduce((itemSum, item) => itemSum + (item.price - item.cost) * item.quantity, 0), 0);
  $("#reportSales").textContent = money(salesTotal);
  $("#reportExpenses").textContent = money(expensesTotal);
  $("#reportStock").textContent = money(stockValue);
  $("#reportNet").textContent = money(grossProfit - expensesTotal);

  const lastDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - index));
    return date.toISOString().slice(0, 10);
  });
  const daily = lastDays.map(date => ({
    date, total: periodSales.filter(sale => sale.date === date).reduce((sum, sale) => sum + sale.total, 0)
  }));
  const max = Math.max(...daily.map(day => day.total), 1);
  $("#salesChart").innerHTML = daily.map(day => `
    <div class="bar-column"><b>${day.total ? Math.round(day.total) : "—"}</b>
      <div class="bar" style="height:${Math.max(3, day.total / max * 135)}px"></div>
      <small>${day.date.slice(5)}</small></div>
  `).join("");

  const low = db.products.filter(product => product.stock <= product.minStock).length;
  const good = db.products.length - low;
  $("#stockSummary").innerHTML = `
    <div class="summary-row"><span>منتجات متوفرة</span><strong>${good}</strong></div>
    <div class="summary-row"><span>منتجات منخفضة المخزون</span><strong>${low}</strong></div>
    <div class="summary-row"><span>إجمالي وحدات المخزون</span><strong>${db.products.reduce((sum, product) => sum + product.stock, 0)}</strong></div>
  `;
  const reportRows=periodSales.slice().reverse().filter(sale=>textMatches(reportQuery,[sale.id,sale.customer,sale.date]));
  $("#reportSalesBody").innerHTML = reportRows.map(sale => `
    <tr><td>#${sale.id}</td><td>${escapeHTML(sale.date)}</td><td>${escapeHTML(sale.customer)}</td>
    <td>${sale.items.length}</td><td>${money(sale.total)}</td>
    <td class="record-actions"><button class="small-action" data-print-sale="${sale.id}">طباعة</button><button class="small-action" data-edit="sale" data-id="${sale.id}">تعديل</button><button class="small-action danger-action" data-delete="sale" data-id="${sale.id}">حذف</button></td></tr>
  `).join("") || emptyRow(6);
}

/* =============================================================
   6) إدارة النوافذ المنبثقة والنماذج
   ============================================================= */
const fieldTemplates = {
  user: [["name", "اسم الموظف", "text", true], ["username", "اسم المستخدم", "text", true], ["password", "كلمة المرور (اتركها فارغة دون تغيير)", "password", false], ["role", "الدور الوظيفي", "select-role", true]],
  product: [
    ["name", "اسم المنتج", "text", true], ["barcode", "الباركود", "text", true],
    ["category", "التصنيف", "text", true], ["price", "سعر البيع (ر.س)", "number", true],
    ["cost", "سعر التكلفة (ر.س)", "number", true], ["stock", "الكمية الحالية", "number", true],
    ["minStock", "حد إعادة الطلب", "number", true], ["expiry", "تاريخ الصلاحية", "date", false]
  ],
  customer: [["name", "اسم العميل", "text", true], ["phone", "رقم الهاتف", "tel", false], ["email", "البريد الإلكتروني", "email", false]],
  supplier: [["name", "اسم المورد", "text", true], ["phone", "رقم الهاتف", "tel", false], ["email", "البريد الإلكتروني", "email", false], ["notes", "ملاحظات", "text", false]],
  expense: [["title", "بيان المصروف", "text", true], ["category", "التصنيف", "text", true], ["amount", "المبلغ (ر.س)", "number", true], ["date", "التاريخ", "date", true], ["notes", "ملاحظات", "text", false]],
  sale: [["date", "تاريخ الفاتورة", "date", true], ["customer", "اسم العميل", "text", true]],
  purchase: [["supplier", "اسم المورد", "text", true], ["productId", "المنتج", "select", true], ["quantity", "الكمية المضافة", "number", true], ["unitCost", "تكلفة الوحدة (ر.س)", "number", true], ["date", "التاريخ", "date", true]]
};

const modalTitles = { user: "إضافة مستخدم جديد", product: "إضافة منتج جديد", customer: "إضافة عميل", supplier: "إضافة مورد", expense: "تسجيل مصروف", purchase: "تسجيل مشتريات", sale: "فاتورة بيع" };

let editingRecordId = null;
function openModal(type, recordId = null) {
  const fields = fieldTemplates[type];
  if (!fields) return;
  editingRecordId = recordId === null ? null : Number(recordId);
  const collection = db[`${type}s`];
  const record = editingRecordId === null ? null : collection?.find(item => item.id === editingRecordId);
  if (editingRecordId !== null && !record) return alert("السجل المطلوب غير موجود.");
  $("#modalTitle").textContent = record ? `تعديل ${modalTitles[type].replace("إضافة ", "").replace("جديد", "")}` : modalTitles[type];
  $("#modalFields").innerHTML = fields.map(([name, label, inputType, required]) => {
    const full = ["notes", "name", "title", "barcode"].includes(name) ? "full" : "";
    if (inputType === "select-role") {
      return `<div class="field ${full}"><label>${label}</label><select name="${name}" required><option value="cashier">كاشير — نقطة البيع فقط</option><option value="accountant">محاسب — المشتريات والمصروفات والتقارير</option><option value="admin">مدير النظام — جميع الصلاحيات</option></select></div>`;
    }
    if (inputType === "select") {
      const options = db.products.map(product => `<option value="${product.id}">${escapeHTML(product.name)} — المتوفر ${product.stock}</option>`).join("");
      return `<div class="field ${full}"><label>${label}</label><select name="${name}" required>${options}</select></div>`;
    }
    const value = record ? (name === "productId" ? (record.productId || db.products.find(product => product.name === record.product)?.id || "") : (record[name] ?? "")) : (name === "date" ? todayISO() : "");
    const isPassword = name === "password";
    if (type === "product" && name === "barcode") {
      return `<div class="field ${full}"><label>${label}</label><div class="barcode-input-row"><input name="barcode" type="text" inputmode="numeric" value="${escapeHTML(value)}" required autocomplete="off" placeholder="امسح الرمز أو أدخله يدوياً"><button type="button" class="secondary-button scan-barcode-btn" id="scanProductBarcode">▦ مسح بالكاميرا</button></div><small class="field-hint">المسح يملأ رقم الباركود فقط؛ أكمل اسم المنتج والأسعار وبقية البيانات.</small></div>`;
    }
    return `<div class="field ${full}"><label>${label}</label><input name="${name}" type="${inputType}" value="${isPassword ? "" : escapeHTML(value)}" ${required && !isPassword ? "required" : ""} ${isPassword ? 'autocomplete="new-password"' : ""} ${inputType === "number" ? 'min="0" step="0.01"' : ""} ${name === "date" ? "" : ""}></div>`;
  }).join("");
  if (record && type === "user") $("#modalFields [name=role]").value = record.role;
  if (record && type === "purchase") $("#modalFields [name=productId]").value = record.productId || db.products.find(product => product.name === record.product)?.id || "";
  activeModalSubmit = (formData) => saveModalRecord(type, formData, editingRecordId);
  $("#modalBackdrop").hidden = false;
}

/* =============================================================
   ماسح الباركود عبر كاميرا الهاتف (BarcodeDetector API)
   ============================================================= */
let barcodeStream = null;
let barcodeScanFrame = null;
let barcodeScanActive = false;
let barcodeScanTarget = "product";
let lastInvoiceScanCode = "";
let invoiceScanCooldownUntil = 0;

function playBarcodeSuccessSound() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    if (context.state === "suspended") context.resume();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + 0.17);
    oscillator.onended = () => context.close();
  } catch (error) { /* قد يمنع المتصفح الصوت قبل تفاعل المستخدم */ }
}

async function startBarcodeScanner(target = "product") {
  barcodeScanTarget = target;
  const status = $("#scannerStatus");
  const video = $("#barcodeVideo");
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = "المتصفح لا يتيح الكاميرا. افتح النظام عبر HTTPS أو localhost واستخدم متصفحاً حديثاً.";
    $("#barcodeScanner").hidden = false;
    return;
  }
  if (!("BarcodeDetector" in window)) {
    $("#barcodeScanner").hidden = false;
    status.textContent = "ميزة قراءة الباركود غير مدعومة في هذا المتصفح. جرّب Chrome المحدّث على Android، أو أدخل الرقم يدوياً.";
    return;
  }
  try {
    const supported = await BarcodeDetector.getSupportedFormats();
    const formats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"].filter(x => supported.includes(x));
    const detector = new BarcodeDetector({ formats });
    barcodeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    video.srcObject = barcodeStream;
    $("#barcodeScanner").hidden = false;
    status.textContent = "وجّه الكاميرا نحو الباركود. ثبّت الهاتف قليلاً حتى تتم القراءة.";
    await video.play();
    barcodeScanActive = true;
    lastInvoiceScanCode = "";
    invoiceScanCooldownUntil = 0;
    const scan = async () => {
      if (!barcodeScanActive) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes.length && codes[0].rawValue) {
            const value = codes[0].rawValue.trim();
            if (barcodeScanTarget === "invoice") {
              const now = Date.now();
              if (value !== lastInvoiceScanCode && now >= invoiceScanCooldownUntil) {
                lastInvoiceScanCode = value;
                invoiceScanCooldownUntil = now + 1400;
                const product = db.products.find(item => String(item.barcode).trim() === value);
                if (!product) {
                  status.textContent = `لم يتم العثور على منتج بهذا الباركود (${value}). الماسح ما زال جاهزاً للقراءة.`;
                } else if (product.stock <= 0) {
                  status.textContent = `المنتج ${product.name} غير متوفر في المخزون. الماسح ما زال جاهزاً.`;
                } else {
                  const existingLine = cart.find(line => line.productId === product.id);
                  if ((existingLine?.quantity || 0) + 1 > product.stock) {
                    status.textContent = `لا توجد كمية كافية من ${product.name}. الماسح ما زال جاهزاً.`;
                  } else {
                    addToCart(product.id);
                    playBarcodeSuccessSound();
                    status.textContent = `✓ تمت إضافة ${product.name} إلى الفاتورة. امسح المنتج التالي أو اضغط موافق للإنهاء.`;
                    status.dataset.lastCode = value;
                  }
                }
              }
            } else {
              stopBarcodeScanner();
              const field = $("#modalFields [name=barcode]");
              if (field) {
                field.value = value;
                field.dispatchEvent(new Event("input", { bubbles: true }));
                field.focus();
                const duplicate = db.products.find(x => x.barcode === value && x.id !== editingRecordId);
                if (duplicate) alert(`هذا الباركود مسجل مسبقاً للمنتج: ${duplicate.name}`);
              }
              status.textContent = `تمت قراءة الباركود: ${value}`;
              return;
            }
          } else if (barcodeScanTarget === "invoice") {
            lastInvoiceScanCode = "";
          }
        }
      } catch (error) { /* تستمر المحاولة مع الإطار التالي */ }
      barcodeScanFrame = requestAnimationFrame(scan);
    };
    barcodeScanFrame = requestAnimationFrame(scan);
  } catch (error) {
    stopBarcodeScanner();
    $("#barcodeScanner").hidden = false;
    status.textContent = error.name === "NotAllowedError" ? "لم يتم منح إذن الكاميرا. اسمح للمتصفح باستخدام الكاميرا ثم أعد المحاولة." : "تعذر تشغيل الكاميرا. تأكد من عدم استخدامها بواسطة تطبيق آخر.";
  }
}

function stopBarcodeScanner() {
  barcodeScanActive = false;
  if (barcodeScanFrame) cancelAnimationFrame(barcodeScanFrame);
  barcodeScanFrame = null;
  if (barcodeStream) barcodeStream.getTracks().forEach(track => track.stop());
  barcodeStream = null;
  const video = $("#barcodeVideo");
  if (video) video.srcObject = null;
}

function closeModal() {
  stopBarcodeScanner();
  $("#barcodeScanner").hidden = true;
  $("#modalBackdrop").hidden = true;
  $("#modalForm").reset();
  activeModalSubmit = null;
  editingRecordId = null;
}

function saveModalRecord(type, data, recordId = null) {
  const isEdit = recordId !== null;
  const collection = db[type === "sale" ? "sales" : `${type}s`];
  const existing = isEdit ? collection?.find(item => item.id === Number(recordId)) : null;
  if (isEdit && !existing) return alert("السجل المطلوب غير موجود.");
  const target = existing || {};

  if (type === "user") {
    const username = data.username.trim();
    if (db.users.some(user => user.id !== recordId && user.username.toLowerCase() === username.toLowerCase())) return alert("اسم المستخدم مستخدم بالفعل.");
    if (!isEdit && data.password.length < 8) return alert("يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.");
    if (isEdit && data.password && data.password.length < 8) return alert("يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.");
    if (existing?.role === "admin" && existing.active && data.role !== "admin" && db.users.filter(user => user.role === "admin" && user.active).length === 1) return alert("لا يمكن تغيير دور آخر مدير نشط.");
    Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.users), active: true }), name: data.name.trim(), username, ...(data.password ? { password: data.password } : {}), role: data.role });
  }
  if (type === "product") {
    const values = { ...data, price: Number(data.price), cost: Number(data.cost), stock: Number(data.stock), minStock: Number(data.minStock) };
    if (db.products.some(product => product.id !== recordId && product.barcode === values.barcode)) return alert("الباركود مسجل لمنتج آخر.");
    Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.products) }), ...values });
  }
  if (type === "customer") Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.customers), createdAt: todayISO() }), ...data });
  if (type === "supplier") Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.suppliers) }), ...data });
  if (type === "expense") Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.expenses) }), ...data, amount: Number(data.amount) });
  if (type === "sale" && isEdit) Object.assign(existing, { date: data.date, customer: data.customer.trim() || "عميل نقدي" });
  if (type === "purchase") {
    const product = db.products.find(item => item.id === Number(data.productId));
    const quantity = Number(data.quantity), unitCost = Number(data.unitCost);
    if (!product || quantity <= 0 || unitCost < 0) return alert("تحقق من المنتج والكمية وتكلفة الوحدة.");
    if (isEdit) {
      const oldProduct = db.products.find(item => item.id === (existing.productId || db.products.find(p => p.name === existing.product)?.id));
      if (oldProduct) {
        if (oldProduct.stock < Number(existing.quantity)) return alert("لا يمكن تعديل العملية؛ جزء من الكمية الأصلية تم صرفه أو بيعه.");
        oldProduct.stock -= Number(existing.quantity);
      }
      product.stock += quantity;
    } else product.stock += quantity;
    Object.assign(target, { ...(isEdit ? {} : { id: nextId(db.purchases) }), productId: product.id, date: data.date, supplier: data.supplier, product: product.name, quantity, unitCost, total: quantity * unitCost });
  }
  if (!isEdit && type !== "sale") collection.push(target);
  logActivity(isEdit ? "تعديل" : "إضافة", type, `${isEdit ? "تعديل" : "إضافة"} سجل ${type} رقم ${target.id || "جديد"}`);
  saveDatabase(); closeModal(); renderAll();
}

$("#modalForm").addEventListener("submit", event => {
  event.preventDefault();
  if (!activeModalSubmit) return;
  activeModalSubmit(Object.fromEntries(new FormData(event.currentTarget).entries()));
});
$("#modalClose").addEventListener("click", closeModal);
$("#modalCancel").addEventListener("click", closeModal);
$("#modalBackdrop").addEventListener("click", event => { if (event.target === $("#modalBackdrop")) closeModal(); });

/* التعديل والحذف لجميع السجلات مع حماية ترابط المخزون */
document.addEventListener("click", event => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");
  if (editButton) { openModal(editButton.dataset.edit, editButton.dataset.id); return; }
  if (!deleteButton) return;
  const type = deleteButton.dataset.delete, id = Number(deleteButton.dataset.id);
  const collectionName = type === "sale" ? "sales" : `${type}s`;
  const collection = db[collectionName];
  const record = collection?.find(item => item.id === id);
  if (!record) return;
  if (type === "user") {
    if (record.id === currentUser?.id) return alert("لا يمكنك حذف حسابك أثناء تسجيل الدخول.");
    if (record.role === "admin" && record.active && db.users.filter(user => user.role === "admin" && user.active).length === 1) return alert("لا يمكن حذف آخر مدير نشط.");
  }
  if (type === "product") {
    const usedInSales = db.sales.some(sale => sale.items.some(item => item.productId === id));
    const usedInPurchases = db.purchases.some(purchase => (purchase.productId === id) || (!purchase.productId && purchase.product === record.name));
    if (usedInSales || usedInPurchases) return alert("لا يمكن حذف منتج مرتبط بفواتير بيع أو مشتريات. يمكنك تعديل بياناته بدلاً من ذلك.");
  }
  if (type === "purchase") {
    const product = db.products.find(item => item.id === (record.productId || db.products.find(p => p.name === record.product)?.id));
    if (product && product.stock < Number(record.quantity)) return alert("لا يمكن حذف عملية الشراء لأن جزءاً من كميتها تم صرفه أو بيعه بالفعل.");
  }
  if (!confirm(`هل أنت متأكد من حذف ${type === "sale" ? `فاتورة رقم ${id}` : "هذا السجل"}؟ لا يمكن التراجع عن الحذف.`)) return;
  if (type === "sale") {
    record.items.forEach(line => { const product = db.products.find(item => item.id === line.productId); if (product) product.stock += Number(line.quantity); });
    db.cashMovements = db.cashMovements.filter(move => !(move.reference?.type === "sale" && move.reference.id === id));
  }
  if (type === "purchase") {
    const product = db.products.find(item => item.id === (record.productId || db.products.find(p => p.name === record.product)?.id));
    if (product) product.stock -= Number(record.quantity);
  }
  db[collectionName] = collection.filter(item => item.id !== id);
  logActivity("حذف", type, `حذف سجل ${type} رقم ${id}`);
  saveDatabase(); renderAll();
});


/* إجراءات فتح وإغلاق الورديات وسندات الخزينة */
function startShift() {
  if (activeShift()) return alert("هناك وردية مفتوحة بالفعل.");
  const enteredCash = prompt("أدخل رصيد بداية الوردية النقدي:", "0");
  if (enteredCash === null) return;
  const openingCash = Number(enteredCash);
  if (!Number.isFinite(openingCash) || openingCash < 0) return alert("أدخل مبلغاً صحيحاً.");
  const shift = { id: nextId(db.shifts), openedAt: new Date().toISOString(), openedBy: currentUser?.name || "", userId: currentUser?.id || null, openingCash, status: "open" };
  db.shifts.push(shift); logActivity("فتح وردية", "الورديات", `فتح الوردية #${shift.id} برصيد بداية ${money(openingCash)}`); saveDatabase(); renderAll();
}
function endShift() {
  const shift = activeShift(); if (!shift) return alert("لا توجد وردية مفتوحة.");
  const expected = shiftTotals(shift).expected;
  const actual = prompt(`الرصيد المتوقع ${money(expected)}. أدخل النقدية الفعلية عند الإغلاق:`, String(expected));
  if (actual === null) return;
  const actualCash = Number(actual); if (!Number.isFinite(actualCash) || actualCash < 0) return alert("أدخل مبلغاً صحيحاً.");
  shift.closedAt = new Date().toISOString(); shift.closedBy = currentUser?.name || ""; shift.actualCash = actualCash; shift.status = "closed";
  logActivity("إغلاق وردية", "الورديات", `إغلاق الوردية #${shift.id} — الفرق ${money(actualCash-expected)}`); saveDatabase(); renderAll();
}
$("#openShiftBtn").addEventListener("click", startShift);
$("#closeShiftBtn").addEventListener("click", endShift);
$("#shiftQuickButton").addEventListener("click", () => activeShift() ? endShift() : startShift());
$("#addCashMovementBtn").addEventListener("click", () => {
  if (!activeShift()) return alert("افتح وردية قبل تسجيل حركة في الخزينة.");
  const direction = prompt("اكتب نوع الحركة: قبض أو صرف", "قبض"); if (!direction) return;
  const normalized = direction.trim() === "قبض" ? "in" : direction.trim() === "صرف" ? "out" : null;
  if (!normalized) return alert("اكتب قبض أو صرف فقط.");
  const amount = Number(prompt("أدخل المبلغ:", "0")); if (!Number.isFinite(amount) || amount <= 0) return alert("أدخل مبلغاً صحيحاً أكبر من صفر.");
  const description = prompt("اكتب بيان الحركة:", normalized === "in" ? "مقبوضات أخرى" : "مدفوعات أخرى"); if (!description) return;
  addCashMovement(normalized, amount, description); saveDatabase(); renderAll();
});
["auditSearch","auditFrom","auditTo"].forEach(id=>$("#"+id).addEventListener("input",renderAudit));
["purchaseSearch","purchaseFrom","purchaseTo"].forEach(id=>$("#"+id).addEventListener("input",renderPurchases));
$("#customerSearch").addEventListener("input",renderCustomers); $("#supplierSearch").addEventListener("input",renderSuppliers);
["expenseSearch","expenseFrom","expenseTo"].forEach(id=>$("#"+id).addEventListener("input",renderExpenses));
$("#userSearch").addEventListener("input",renderUsers); $("#shiftSearch").addEventListener("input",renderShifts);
["cashSearch","cashFrom","cashTo"].forEach(id=>$("#"+id).addEventListener("input",renderCash));
["reportSearch","reportFrom","reportTo"].forEach(id=>$("#"+id).addEventListener("input",renderReports));
$("#clearReportFilters").addEventListener("click",()=>{["reportSearch","reportFrom","reportTo"].forEach(id=>$("#"+id).value="");renderReports();});
$("#exportAuditBtn").addEventListener("click", () => {
  const rows = [["التاريخ","المستخدم","العملية","القسم","التفاصيل"], ...db.auditLog.map(r=>[r.at,r.user,r.action,r.section,r.details])];
  const csv = "\uFEFF" + rows.map(row=>row.map(value=>`"${String(value??"").replace(/"/g,'""')}"`).join(",")).join("\n");
  const blob = new Blob([csv],{type:"text/csv;charset=utf-8;"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download="pharmacy-audit-log.csv"; a.click(); URL.revokeObjectURL(url);
});

/* =============================================================
   7) ربط أزرار الإضافة والبحث والطباعة
   ============================================================= */
$("#addProductBtn").addEventListener("click", () => openModal("product"));
document.addEventListener("click", event => {
  if (event.target.closest("#scanProductBarcode")) startBarcodeScanner("product");
  if (event.target.closest("#scanInvoiceBarcode")) startBarcodeScanner("invoice");
  if (event.target.closest("#closeScanner, #cancelScanner")) { stopBarcodeScanner(); $("#barcodeScanner").hidden = true; }
  const printButton = event.target.closest("[data-print-sale]");
  if (printButton) printInvoice(db.sales.find(sale => sale.id === Number(printButton.dataset.printSale)));
});
$("#addUserBtn").addEventListener("click", () => openModal("user"));
$("#addCustomerBtn").addEventListener("click", () => openModal("customer"));
$("#addSupplierBtn").addEventListener("click", () => openModal("supplier"));
$("#addExpenseBtn").addEventListener("click", () => openModal("expense"));
$("#addPurchaseBtn").addEventListener("click", () => openModal("purchase"));
$("#saleSearch").addEventListener("input", renderSaleProducts);
$("#productSearch").addEventListener("input", renderProducts);
$("#clearCart").addEventListener("click", () => { cart = []; renderCart(); });
$("#completeSale").addEventListener("click", completeSale);
$("#printReport").addEventListener("click", () => { renderReports(); window.print(); });

/* =============================================================
   8) تحديث واجهة النظام عند التحميل وبعد كل عملية
   ============================================================= */
function renderAll() {
  renderDashboard();
  renderProducts();
  renderCustomers();
  renderSuppliers();
  renderPurchases();
  renderExpenses();
  renderUsers();
  renderSaleProducts();
  renderReports();
  renderAudit();
  renderShifts();
  renderCash();
}

function initializeApp() {
  const now = new Date();
  $("#todayLabel").textContent = now.toLocaleDateString("ar-SA", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  $("#yearLabel").textContent = now.getFullYear();
  renderAll();
  renderCart();
  restoreRememberedLogin();
  $("#appShell").classList.add("is-locked");
  $("#loginScreen").classList.remove("is-hidden");
}

initializeApp();

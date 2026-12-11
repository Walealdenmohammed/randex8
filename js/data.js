/* =============================================================
   1) طبقة البيانات التجريبية والتخزين المحلي
   =============================================================
   ملاحظة: تُحفظ البيانات في localStorage على نفس المتصفح والجهاز.
   هذه آلية مناسبة للنموذج الأولي فقط وليست قاعدة بيانات إنتاجية.
   ============================================================= */

const STORAGE_KEY = "pharmacy-management-v1";

const initialData = {
  products: [
    { id: 1, name: "باراسيتامول 500 ملجم", barcode: "628100100001", category: "مسكنات", price: 8.50, cost: 4.00, stock: 42, minStock: 10, expiry: "2027-08-30" },
    { id: 2, name: "فيتامين C", barcode: "628100100002", category: "فيتامينات", price: 22.00, cost: 13.00, stock: 7, minStock: 10, expiry: "2027-04-15" },
    { id: 3, name: "مطهر جروح", barcode: "628100100003", category: "مستلزمات طبية", price: 12.00, cost: 6.50, stock: 25, minStock: 8, expiry: "2028-01-10" },
    { id: 4, name: "شاش طبي", barcode: "628100100004", category: "مستلزمات طبية", price: 6.00, cost: 2.50, stock: 4, minStock: 12, expiry: "2029-02-01" },
    { id: 5, name: "محلول ملحي", barcode: "628100100005", category: "عناية", price: 9.00, cost: 5.00, stock: 31, minStock: 10, expiry: "2027-11-20" },
    { id: 6, name: "كريم مرطب", barcode: "628100100006", category: "عناية بالبشرة", price: 28.00, cost: 17.00, stock: 18, minStock: 5, expiry: "2027-06-01" }
  ],
  sales: [],
  purchases: [],
  customers: [
    { id: 1, name: "عميل نقدي", phone: "", email: "", createdAt: new Date().toISOString().slice(0, 10) }
  ],
  suppliers: [
    { id: 1, name: "شركة الإمداد الطبي", phone: "0500000000", email: "supplier@example.com", notes: "مورد تجريبي" }
  ],
  expenses: [
    { id: 1, date: new Date().toISOString().slice(0, 10), title: "مصاريف تشغيلية", category: "تشغيل", amount: 150, notes: "بيانات تجريبية" }
  ],
  users: [
    { id: 1, name: "مدير الصيدلية", username: "admin", password: "Admin@123", role: "admin", active: true }
  ],
  auditLog: [],
  shifts: [],
  cashMovements: [],
  settings: { taxRate: 0.15, currency: "ر.س" }
};

/* تحميل البيانات أو إنشاء نسخة أولية */
function loadDatabase() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : structuredClone(initialData);
  } catch (error) {
    console.error("تعذر قراءة البيانات المحلية:", error);
    return structuredClone(initialData);
  }
}

/* حفظ جميع بيانات النظام */
function saveDatabase() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

/* قاعدة البيانات المتاحة لبقية ملفات النظام */
let db = loadDatabase();

/* ترقية قاعدة البيانات القديمة دون المساس بالسجلات السابقة */
db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
db.shifts = Array.isArray(db.shifts) ? db.shifts : [];
db.cashMovements = Array.isArray(db.cashMovements) ? db.cashMovements : [];
saveDatabase();

/* إنشاء رقم تسلسلي جديد داخل مجموعة */
function nextId(collection) {
  return collection.length ? Math.max(...collection.map(item => Number(item.id) || 0)) + 1 : 1;
}


/* ترقية بيانات النسخ السابقة وإضافة حساب المدير عند الحاجة */
if (!Array.isArray(db.users) || db.users.length === 0) {
  db.users = [{ id: 1, name: "مدير الصيدلية", username: "admin", password: "Admin@123", role: "admin", active: true }];
  saveDatabase();
}

// NexCore ERP — Data Layer
// Simulates PostgreSQL via localStorage with full relational integrity

const STORE = {
  users:      'nc_users',
  customers:  'nc_customers',
  suppliers:  'nc_suppliers',
  products:   'nc_products',
  salesOrders:'nc_sales_orders',
  orderItems: 'nc_order_items',
  purchaseOrders:'nc_purchase_orders',
  poItems:    'nc_po_items',
  invoices:   'nc_invoices',
  transactions:'nc_transactions',
  session:    'nc_session',
  settings:   'nc_settings',
};

// ── helpers ──────────────────────────────────────────────────────────────────
export function load(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? []; }
  catch { return []; }
}
export function save(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}
export function nextId(arr) {
  return arr.length === 0 ? 1 : Math.max(...arr.map(r => r.id)) + 1;
}
export function today() {
  return new Date().toISOString().split('T')[0];
}
export function addDays(n) {
  return new Date(Date.now() + n * 86400000).toISOString().split('T')[0];
}

// ── seed data ─────────────────────────────────────────────────────────────────
export function seedIfEmpty() {
  if (load(STORE.products).length > 0) return;

  save(STORE.users, [
    { id:1, name:'Marlon Haynes',   email:'admin@nexcore.io', password:'admin123', role:'admin',   avatar:'MH', createdAt:'2024-01-01' },
    { id:2, name:'Jane Williams',   email:'jane@nexcore.io',  password:'staff123', role:'staff',   avatar:'JW', createdAt:'2024-01-05' },
    { id:3, name:'Carlos Reyes',    email:'carlos@nexcore.io',password:'staff123', role:'staff',   avatar:'CR', createdAt:'2024-02-01' },
  ]);

  save(STORE.customers, [
    { id:1, name:'Apex Retail Group',      email:'orders@apexretail.com',    phone:'416-555-0101', address:'100 Bay St, Toronto, ON M5J 2T3',       industry:'Retail',       status:'active', createdAt:'2024-01-15', notes:'Key account. Net-30 terms.' },
    { id:2, name:'BlueSky Distributors',   email:'procurement@bluesky.ca',   phone:'905-555-0202', address:'50 Commerce Blvd, Mississauga, ON L4W',  industry:'Distribution', status:'active', createdAt:'2024-02-10', notes:'Preferred shipping: Purolator.' },
    { id:3, name:'Cedar Point Wholesale',  email:'buying@cedarpoint.com',    phone:'647-555-0303', address:'200 Industrial Rd, Brampton, ON L6T',    industry:'Wholesale',    status:'active', createdAt:'2024-03-05', notes:'' },
    { id:4, name:'Delta Supply Co.',       email:'orders@deltasupply.com',   phone:'416-555-0404', address:'75 King St W, Toronto, ON M5K 1A1',      industry:'Supply Chain', status:'active', createdAt:'2024-04-20', notes:'Annual contract customer.' },
    { id:5, name:'Eastview Logistics',     email:'ops@eastview.ca',          phone:'905-555-0505', address:'300 Airport Rd, Oakville, ON L6L',       industry:'Logistics',    status:'active', createdAt:'2024-05-01', notes:'' },
    { id:6, name:'Falcon Industries',      email:'purchase@falconind.com',   phone:'613-555-0606', address:'900 Merivale Rd, Ottawa, ON K2G',         industry:'Manufacturing',status:'active', createdAt:'2024-06-12', notes:'Requires PO on all orders.' },
    { id:7, name:'GridTech Solutions',     email:'supply@gridtech.io',       phone:'780-555-0707', address:'10180 101 St NW, Edmonton, AB T5J',       industry:'Technology',   status:'inactive',createdAt:'2024-07-08', notes:'Account on hold.' },
  ]);

  save(STORE.suppliers, [
    { id:1, name:'Global Parts Inc.',      contact:'Mark Chen',    email:'mark@globalparts.com',   phone:'416-555-1001', address:'500 Lakeshore Blvd, Toronto, ON M6K', leadTime:7,  paymentTerms:'Net-30', status:'active', createdAt:'2024-01-10', notes:'Primary sensor supplier.' },
    { id:2, name:'TechSource Canada',      contact:'Sarah Kim',    email:'sarah@techsource.ca',    phone:'604-555-1002', address:'1200 W Georgia St, Vancouver, BC V6E', leadTime:14, paymentTerms:'Net-45', status:'active', createdAt:'2024-01-20', notes:'' },
    { id:3, name:'Northern Components',    contact:'David Roy',    email:'david@northcomp.ca',     phone:'514-555-1003', address:'800 René-Lévesque, Montreal, QC H3B', leadTime:10, paymentTerms:'Net-30', status:'active', createdAt:'2024-02-15', notes:'Good pricing on hardware.' },
    { id:4, name:'Pacific Electronics',   contact:'Amy Tanaka',   email:'amy@pacificelectronics.com',phone:'778-555-1004',address:'1066 W Hastings, Vancouver, BC V6E',  leadTime:21, paymentTerms:'Net-60', status:'active', createdAt:'2024-03-01', notes:'' },
  ]);

  save(STORE.products, [
    { id:1,  name:'Industrial Sensor Module',  sku:'ISM-001', category:'Electronics',  price:249.99, cost:110.00, stock:145, minStock:20,  supplierId:1, description:'High-precision industrial IoT sensor', barcode:'8901234567890' },
    { id:2,  name:'Wireless Gateway Unit',     sku:'WGU-002', category:'Electronics',  price:599.99, cost:265.00, stock:8,   minStock:15,  supplierId:2, description:'Industrial wireless communication gateway', barcode:'8901234567891' },
    { id:3,  name:'Power Supply 24V DC',       sku:'PS-024',  category:'Power',        price:89.99,  cost:32.00,  stock:230, minStock:50,  supplierId:1, description:'24V regulated DC power supply 5A', barcode:'8901234567892' },
    { id:4,  name:'Mounting Bracket Kit',      sku:'MBK-010', category:'Hardware',     price:34.99,  cost:11.00,  stock:12,  minStock:30,  supplierId:3, description:'Universal DIN rail mounting bracket set', barcode:'8901234567893' },
    { id:5,  name:'Control Panel Display 7"',  sku:'CPD-007', category:'Electronics',  price:399.99, cost:172.00, stock:55,  minStock:10,  supplierId:2, description:'7-inch industrial touchscreen HMI display', barcode:'8901234567894' },
    { id:6,  name:'Cable Assembly 2m',         sku:'CA-002',  category:'Cables',       price:19.99,  cost:5.50,   stock:480, minStock:100, supplierId:3, description:'M12 4-pin sensor cable, 2 metre', barcode:'8901234567895' },
    { id:7,  name:'Relay Module 8-Channel',    sku:'RM-008',  category:'Electronics',  price:149.99, cost:58.00,  stock:7,   minStock:20,  supplierId:1, description:'8-channel 24V relay control module', barcode:'8901234567896' },
    { id:8,  name:'DIN Rail 35mm 1m',         sku:'DR-035',  category:'Hardware',     price:14.99,  cost:4.50,   stock:320, minStock:60,  supplierId:3, description:'Steel 35mm symmetrical DIN mounting rail', barcode:'8901234567897' },
    { id:9,  name:'Ethernet Switch 8-Port',    sku:'ES-008',  category:'Networking',   price:189.99, cost:82.00,  stock:34,  minStock:10,  supplierId:4, description:'Industrial unmanaged 8-port PoE switch', barcode:'8901234567898' },
    { id:10, name:'Surge Protector Panel',     sku:'SP-DIN',  category:'Power',        price:79.99,  cost:28.00,  stock:6,   minStock:15,  supplierId:1, description:'DIN rail mounted surge protection device', barcode:'8901234567899' },
    { id:11, name:'Temperature Transmitter',   sku:'TT-420',  category:'Sensors',      price:329.99, cost:145.00, stock:42,  minStock:10,  supplierId:1, description:'4-20mA temperature transmitter -40°C to 200°C', barcode:'8901234567900' },
    { id:12, name:'Pressure Sensor 0-10bar',   sku:'PS-010',  category:'Sensors',      price:219.99, cost:95.00,  stock:28,  minStock:10,  supplierId:2, description:'Flush diaphragm pressure transmitter', barcode:'8901234567901' },
  ]);

  const salesOrders = [
    { id:1001, customerId:1, status:'invoiced', date:'2024-07-10', total:7499.88, notes:'Q3 bulk order', createdBy:1 },
    { id:1002, customerId:4, status:'invoiced', date:'2024-08-15', total:5999.90, notes:'Annual contract',createdBy:1 },
    { id:1003, customerId:2, status:'invoiced', date:'2024-08-28', total:3199.92, notes:'',              createdBy:2 },
    { id:1004, customerId:3, status:'invoiced', date:'2024-09-05', total:2649.93, notes:'Urgent delivery',createdBy:1 },
    { id:1005, customerId:1, status:'invoiced', date:'2024-09-20', total:4299.85, notes:'Q4 order',      createdBy:2 },
    { id:1006, customerId:5, status:'shipped',  date:'2024-10-08', total:1249.95, notes:'',              createdBy:3 },
    { id:1007, customerId:6, status:'shipped',  date:'2024-10-14', total:2189.94, notes:'Requires BOL',  createdBy:1 },
    { id:1008, customerId:2, status:'confirmed',date:'2024-10-22', total:1799.97, notes:'',              createdBy:2 },
    { id:1009, customerId:3, status:'confirmed',date:'2024-10-28', total:899.96,  notes:'',              createdBy:3 },
    { id:1010, customerId:1, status:'draft',    date:'2024-11-01', total:3299.88, notes:'Pending approval',createdBy:1 },
  ];
  save(STORE.salesOrders, salesOrders);

  save(STORE.orderItems, [
    { id:1,  orderId:1001, productId:5,  qty:15, unitPrice:399.99 },
    { id:2,  orderId:1001, productId:1,  qty:10, unitPrice:249.99 },
    { id:3,  orderId:1002, productId:5,  qty:10, unitPrice:399.99 },
    { id:4,  orderId:1002, productId:2,  qty:5,  unitPrice:599.99 },
    { id:5,  orderId:1003, productId:1,  qty:8,  unitPrice:249.99 },
    { id:6,  orderId:1003, productId:3,  qty:12, unitPrice:89.99  },
    { id:7,  orderId:1004, productId:2,  qty:3,  unitPrice:599.99 },
    { id:8,  orderId:1004, productId:6,  qty:50, unitPrice:19.99  },
    { id:9,  orderId:1005, productId:1,  qty:10, unitPrice:249.99 },
    { id:10, orderId:1005, productId:5,  qty:3,  unitPrice:399.99 },
    { id:11, orderId:1006, productId:1,  qty:5,  unitPrice:249.99 },
    { id:12, orderId:1007, productId:9,  qty:8,  unitPrice:189.99 },
    { id:13, orderId:1007, productId:3,  qty:10, unitPrice:89.99  },
    { id:14, orderId:1008, productId:3,  qty:20, unitPrice:89.99  },
    { id:15, orderId:1009, productId:7,  qty:6,  unitPrice:149.99 },
    { id:16, orderId:1010, productId:11, qty:5,  unitPrice:329.99 },
    { id:17, orderId:1010, productId:12, qty:6,  unitPrice:219.99 },
  ]);

  save(STORE.purchaseOrders, [
    { id:2001, supplierId:1, status:'received', date:'2024-09-01', total:2200.00, notes:'Sensor restock',   createdBy:1 },
    { id:2002, supplierId:2, status:'received', date:'2024-09-15', total:3710.00, notes:'Gateway reorder',  createdBy:1 },
    { id:2003, supplierId:3, status:'sent',     date:'2024-10-20', total:825.00,  notes:'Hardware restock', createdBy:2 },
    { id:2004, supplierId:1, status:'draft',    date:'2024-11-01', total:1595.00, notes:'',                 createdBy:3 },
    { id:2005, supplierId:4, status:'received', date:'2024-09-28', total:1640.00, notes:'Switch order',     createdBy:1 },
  ]);

  save(STORE.poItems, [
    { id:1, poId:2001, productId:1,  qty:20, unitCost:110.00 },
    { id:2, poId:2002, productId:2,  qty:14, unitCost:265.00 },
    { id:3, poId:2003, productId:4,  qty:75, unitCost:11.00  },
    { id:4, poId:2004, productId:10, qty:25, unitCost:28.00  },
    { id:5, poId:2004, productId:7,  qty:15, unitCost:58.00  },
    { id:6, poId:2005, productId:9,  qty:20, unitCost:82.00  },
  ]);

  save(STORE.invoices, [
    { id:3001, orderId:1001, amount:7499.88, status:'paid',   issueDate:'2024-07-12', dueDate:'2024-08-12', paidDate:'2024-08-01', notes:'' },
    { id:3002, orderId:1002, amount:5999.90, status:'paid',   issueDate:'2024-08-17', dueDate:'2024-09-17', paidDate:'2024-09-10', notes:'' },
    { id:3003, orderId:1003, amount:3199.92, status:'overdue',issueDate:'2024-08-30', dueDate:'2024-09-30', paidDate:null,         notes:'Follow up sent Oct 5' },
    { id:3004, orderId:1004, amount:2649.93, status:'paid',   issueDate:'2024-09-07', dueDate:'2024-10-07', paidDate:'2024-10-02', notes:'' },
    { id:3005, orderId:1005, amount:4299.85, status:'unpaid', issueDate:'2024-09-22', dueDate:'2024-10-22', paidDate:null,         notes:'' },
  ]);

  save(STORE.transactions, [
    { id:1,  type:'income',  category:'Sales',     amount:7499.88, description:'INV-3001 — Apex Retail Group',     date:'2024-08-01', ref:'INV-3001' },
    { id:2,  type:'income',  category:'Sales',     amount:5999.90, description:'INV-3002 — Delta Supply Co.',      date:'2024-09-10', ref:'INV-3002' },
    { id:3,  type:'income',  category:'Sales',     amount:2649.93, description:'INV-3004 — Cedar Point Wholesale', date:'2024-10-02', ref:'INV-3004' },
    { id:4,  type:'expense', category:'Inventory', amount:2200.00, description:'PO-2001 — Global Parts Inc.',      date:'2024-09-01', ref:'PO-2001'  },
    { id:5,  type:'expense', category:'Inventory', amount:3710.00, description:'PO-2002 — TechSource Canada',      date:'2024-09-15', ref:'PO-2002'  },
    { id:6,  type:'expense', category:'Inventory', amount:1640.00, description:'PO-2005 — Pacific Electronics',    date:'2024-09-28', ref:'PO-2005'  },
    { id:7,  type:'expense', category:'Overhead',  amount:4800.00, description:'Office lease Q3',                 date:'2024-07-01', ref:''         },
    { id:8,  type:'expense', category:'Overhead',  amount:1200.00, description:'Office lease — October',          date:'2024-10-01', ref:''         },
    { id:9,  type:'expense', category:'Utilities', amount:385.00,  description:'Utilities — September',           date:'2024-09-30', ref:''         },
    { id:10, type:'expense', category:'Utilities', amount:410.00,  description:'Utilities — October',             date:'2024-10-31', ref:''         },
    { id:11, type:'expense', category:'Payroll',   amount:8500.00, description:'Payroll — September',             date:'2024-09-30', ref:''         },
    { id:12, type:'expense', category:'Payroll',   amount:8500.00, description:'Payroll — October',               date:'2024-10-31', ref:''         },
  ]);

  save(STORE.settings, {
    companyName: 'NexCore Industrial Supply',
    companyEmail: 'info@nexcore.io',
    companyPhone: '416-555-0001',
    companyAddress: '250 Front St W, Toronto, ON M5V 3G5',
    currency: 'CAD',
    taxRate: 13,
    defaultPaymentTerms: 30,
    fiscalYearStart: '01',
    lowStockAlert: true,
    emailNotifications: false,
  });
}

// ── auth ──────────────────────────────────────────────────────────────────────
export const auth = {
  login(email, password) {
    const u = load(STORE.users).find(u => u.email===email && u.password===password);
    if (!u) return { error: 'Invalid email or password.' };
    const session = { userId:u.id, name:u.name, email:u.email, role:u.role, avatar:u.avatar };
    localStorage.setItem(STORE.session, JSON.stringify(session));
    return { session };
  },
  logout() { localStorage.removeItem(STORE.session); },
  getSession() {
    try { return JSON.parse(localStorage.getItem(STORE.session)); }
    catch { return null; }
  },
};

// ── customers ─────────────────────────────────────────────────────────────────
export const customersService = {
  all(filters={}) {
    let data = load(STORE.customers);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      data = data.filter(c => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.phone.includes(q));
    }
    if (filters.status) data = data.filter(c => c.status === filters.status);
    return data;
  },
  get(id) { return load(STORE.customers).find(c => c.id===id); },
  create(data) {
    const arr = load(STORE.customers);
    const r = { id:nextId(arr), createdAt:today(), status:'active', ...data };
    save(STORE.customers, [...arr, r]); return r;
  },
  update(id, data) {
    save(STORE.customers, load(STORE.customers).map(c => c.id===id ? {...c,...data} : c));
  },
  delete(id) { save(STORE.customers, load(STORE.customers).filter(c => c.id!==id)); },
  stats(id) {
    const orders = load(STORE.salesOrders).filter(o => o.customerId===id);
    const revenue = orders.filter(o=>o.status==='invoiced').reduce((s,o)=>s+o.total,0);
    const invoiceList = load(STORE.invoices);
    const unpaid = invoiceList.filter(inv => orders.some(o=>o.id===inv.orderId) && inv.status!=='paid').reduce((s,i)=>s+i.amount,0);
    return { totalOrders:orders.length, revenue, unpaidBalance:unpaid };
  },
};

// ── suppliers ─────────────────────────────────────────────────────────────────
export const suppliersService = {
  all(filters={}) {
    let data = load(STORE.suppliers);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      data = data.filter(s => s.name.toLowerCase().includes(q) || s.contact.toLowerCase().includes(q) || s.email.toLowerCase().includes(q));
    }
    if (filters.status) data = data.filter(s => s.status === filters.status);
    return data;
  },
  get(id) { return load(STORE.suppliers).find(s => s.id===id); },
  create(data) {
    const arr = load(STORE.suppliers);
    const r = { id:nextId(arr), createdAt:today(), status:'active', ...data };
    save(STORE.suppliers, [...arr, r]); return r;
  },
  update(id, data) { save(STORE.suppliers, load(STORE.suppliers).map(s => s.id===id ? {...s,...data} : s)); },
  delete(id) { save(STORE.suppliers, load(STORE.suppliers).filter(s => s.id!==id)); },
};

// ── products ──────────────────────────────────────────────────────────────────
export const productsService = {
  all(filters={}) {
    let data = load(STORE.products);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      data = data.filter(p => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    }
    if (filters.category) data = data.filter(p => p.category===filters.category);
    if (filters.lowStock)  data = data.filter(p => p.stock <= p.minStock);
    return data;
  },
  get(id) { return load(STORE.products).find(p => p.id===id); },
  categories() { return [...new Set(load(STORE.products).map(p=>p.category))].sort(); },
  create(data) {
    const arr = load(STORE.products);
    if (arr.some(p=>p.sku===data.sku)) return { error:'SKU already exists.' };
    const r = { id:nextId(arr), ...data };
    save(STORE.products, [...arr, r]); return { product:r };
  },
  update(id, data) {
    const arr = load(STORE.products);
    if (arr.some(p=>p.sku===data.sku && p.id!==id)) return { error:'SKU already exists.' };
    save(STORE.products, arr.map(p => p.id===id ? {...p,...data} : p));
    return { success:true };
  },
  delete(id) { save(STORE.products, load(STORE.products).filter(p => p.id!==id)); },
  adjustStock(id, delta) {
    save(STORE.products, load(STORE.products).map(p =>
      p.id===id ? {...p, stock: Math.max(0, p.stock+delta)} : p
    ));
  },
};

// ── sales orders ──────────────────────────────────────────────────────────────
export const salesOrdersService = {
  all(filters={}) {
    let data = load(STORE.salesOrders);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const custs = load(STORE.customers);
      data = data.filter(o => {
        const c = custs.find(c=>c.id===o.customerId);
        return String(o.id).includes(q) || (c&&c.name.toLowerCase().includes(q));
      });
    }
    if (filters.status) data = data.filter(o => o.status===filters.status);
    if (filters.customerId) data = data.filter(o => o.customerId===filters.customerId);
    return data.sort((a,b)=>b.id-a.id);
  },
  get(id) { return load(STORE.salesOrders).find(o=>o.id===id); },
  items(orderId) { return load(STORE.orderItems).filter(i=>i.orderId===orderId); },
  create(orderData, items) {
    const orders = load(STORE.salesOrders);
    const allItems = load(STORE.orderItems);
    const total = items.reduce((s,i)=>s+i.qty*i.unitPrice,0);
    const order = { id:nextId(orders), date:today(), status:'draft', total:+total.toFixed(2), createdBy:orderData.createdBy||1, ...orderData };
    const newItems = items.map((i,idx)=>({ id:nextId(allItems)+idx, orderId:order.id, ...i }));
    save(STORE.salesOrders, [...orders, order]);
    save(STORE.orderItems, [...allItems, ...newItems]);
    return order;
  },
  update(id, data) {
    save(STORE.salesOrders, load(STORE.salesOrders).map(o=>o.id===id?{...o,...data}:o));
  },
  updateStatus(id, status) {
    const orders = load(STORE.salesOrders).map(o=>o.id===id?{...o,status}:o);
    save(STORE.salesOrders, orders);
    if (status==='invoiced') {
      const order = orders.find(o=>o.id===id);
      const already = load(STORE.invoices).some(inv=>inv.orderId===id);
      if (!already && order) {
        const invArr = load(STORE.invoices);
        const cust = customersService.get(order.customerId);
        const inv = { id:nextId(invArr), orderId:id, amount:order.total, status:'unpaid',
          issueDate:today(), dueDate:addDays(30), paidDate:null, notes:'' };
        save(STORE.invoices, [...invArr, inv]);
        const txArr = load(STORE.transactions);
        save(STORE.transactions, [...txArr, {
          id:nextId(txArr), type:'income', category:'Sales', amount:order.total,
          description:`INV-${inv.id} — ${cust?.name||'Customer'}`, date:today(), ref:`INV-${inv.id}`,
        }]);
      }
    }
  },
  delete(id) {
    save(STORE.salesOrders, load(STORE.salesOrders).filter(o=>o.id!==id));
    save(STORE.orderItems, load(STORE.orderItems).filter(i=>i.orderId!==id));
  },
};

// ── purchase orders ───────────────────────────────────────────────────────────
export const purchaseOrdersService = {
  all(filters={}) {
    let data = load(STORE.purchaseOrders);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const supps = load(STORE.suppliers);
      data = data.filter(o => {
        const s = supps.find(s=>s.id===o.supplierId);
        return String(o.id).includes(q) || (s&&s.name.toLowerCase().includes(q));
      });
    }
    if (filters.status) data = data.filter(o=>o.status===filters.status);
    if (filters.supplierId) data = data.filter(o=>o.supplierId===filters.supplierId);
    return data.sort((a,b)=>b.id-a.id);
  },
  get(id) { return load(STORE.purchaseOrders).find(o=>o.id===id); },
  items(poId) { return load(STORE.poItems).filter(i=>i.poId===poId); },
  create(poData, items) {
    const pos = load(STORE.purchaseOrders);
    const allItems = load(STORE.poItems);
    const total = items.reduce((s,i)=>s+i.qty*i.unitCost,0);
    const po = { id:nextId(pos), date:today(), status:'draft', total:+total.toFixed(2), ...poData };
    const newItems = items.map((i,idx)=>({ id:nextId(allItems)+idx, poId:po.id, ...i }));
    save(STORE.purchaseOrders, [...pos, po]);
    save(STORE.poItems, [...allItems, ...newItems]);
    return po;
  },
  updateStatus(id, status) {
    const arr = load(STORE.purchaseOrders).map(o=>o.id===id?{...o,status}:o);
    save(STORE.purchaseOrders, arr);
    if (status==='received') {
      load(STORE.poItems).filter(i=>i.poId===id).forEach(item=>
        productsService.adjustStock(item.productId, item.qty)
      );
      const po = arr.find(o=>o.id===id);
      const supp = suppliersService.get(po?.supplierId);
      const txArr = load(STORE.transactions);
      save(STORE.transactions, [...txArr, {
        id:nextId(txArr), type:'expense', category:'Inventory', amount:po?.total||0,
        description:`PO-${id} — ${supp?.name||'Supplier'}`, date:today(), ref:`PO-${id}`,
      }]);
    }
  },
  delete(id) {
    save(STORE.purchaseOrders, load(STORE.purchaseOrders).filter(o=>o.id!==id));
    save(STORE.poItems, load(STORE.poItems).filter(i=>i.poId!==id));
  },
};

// ── invoices ──────────────────────────────────────────────────────────────────
export const invoicesService = {
  all(filters={}) {
    let data = load(STORE.invoices);
    if (filters.status) data = data.filter(i=>i.status===filters.status);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const orders = load(STORE.salesOrders);
      const custs = load(STORE.customers);
      data = data.filter(inv => {
        const o = orders.find(o=>o.id===inv.orderId);
        const c = o ? custs.find(c=>c.id===o.customerId) : null;
        return String(inv.id).includes(q) || (c&&c.name.toLowerCase().includes(q));
      });
    }
    return data.sort((a,b)=>b.id-a.id);
  },
  get(id) { return load(STORE.invoices).find(i=>i.id===id); },
  markPaid(id) {
    save(STORE.invoices, load(STORE.invoices).map(i=>
      i.id===id ? {...i, status:'paid', paidDate:today()} : i
    ));
  },
  updateStatus(id, status) {
    save(STORE.invoices, load(STORE.invoices).map(i=>i.id===id?{...i,status}:i));
  },
  checkOverdue() {
    const t = today();
    save(STORE.invoices, load(STORE.invoices).map(i=>
      i.status==='unpaid' && i.dueDate < t ? {...i, status:'overdue'} : i
    ));
  },
};

// ── transactions ──────────────────────────────────────────────────────────────
export const transactionsService = {
  all(filters={}) {
    let data = load(STORE.transactions);
    if (filters.type) data = data.filter(t=>t.type===filters.type);
    if (filters.category) data = data.filter(t=>t.category===filters.category);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      data = data.filter(t=>t.description.toLowerCase().includes(q)||(t.ref&&t.ref.toLowerCase().includes(q)));
    }
    if (filters.from) data = data.filter(t=>t.date>=filters.from);
    if (filters.to)   data = data.filter(t=>t.date<=filters.to);
    return data.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
  },
  create(data) {
    const arr = load(STORE.transactions);
    const r = { id:nextId(arr), date:today(), ref:'', ...data };
    save(STORE.transactions, [...arr, r]); return r;
  },
  categories() { return [...new Set(load(STORE.transactions).map(t=>t.category))].sort(); },
};

// ── analytics ─────────────────────────────────────────────────────────────────
export const analyticsService = {
  dashboard() {
    // Flag overdue invoices BEFORE reading them, otherwise the counts below
    // are computed from the stale (pre-update) invoice list.
    invoicesService.checkOverdue();

    const orders  = load(STORE.salesOrders);
    const invList = load(STORE.invoices);
    const prods   = load(STORE.products);
    const txList  = load(STORE.transactions);
    const custs   = load(STORE.customers);

    const totalRevenue = txList.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
    const totalExpenses = txList.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
    const openOrders   = orders.filter(o=>['draft','confirmed','shipped'].includes(o.status)).length;
    const lowStock     = prods.filter(p=>p.stock<=p.minStock).length;
    const unpaidAR     = invList.filter(i=>i.status!=='paid').reduce((s,i)=>s+i.amount,0);
    const overdueCount = invList.filter(i=>i.status==='overdue').length;

    // Monthly revenue — last 8 months
    const monthlyData = [];
    for (let i=7;i>=0;i--) {
      const d = new Date(); d.setMonth(d.getMonth()-i);
      const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      const label = d.toLocaleString('default',{month:'short'});
      const rev = txList.filter(t=>t.type==='income'&&t.date.startsWith(key)).reduce((s,t)=>s+t.amount,0);
      const exp = txList.filter(t=>t.type==='expense'&&t.date.startsWith(key)).reduce((s,t)=>s+t.amount,0);
      monthlyData.push({ month:label, revenue:+rev.toFixed(2), expenses:+exp.toFixed(2), profit:+(rev-exp).toFixed(2) });
    }

    // Top customers
    const custRevMap = {};
    orders.filter(o=>o.status==='invoiced').forEach(o=>{
      custRevMap[o.customerId]=(custRevMap[o.customerId]||0)+o.total;
    });
    const topCustomers = Object.entries(custRevMap)
      .map(([id,rev])=>({ name:custs.find(c=>c.id===+id)?.name||'Unknown', revenue:+rev.toFixed(2) }))
      .sort((a,b)=>b.revenue-a.revenue).slice(0,5);

    // Recent orders
    const recentOrders = orders.slice(0,8).map(o=>({
      ...o, customerName: custs.find(c=>c.id===o.customerId)?.name||'—',
    }));

    // Order status breakdown
    const statusBreakdown = ['draft','confirmed','shipped','invoiced'].map(s=>({
      status:s, count:orders.filter(o=>o.status===s).length,
    }));

    return { totalRevenue, totalExpenses, netProfit:totalRevenue-totalExpenses,
      openOrders, lowStock, unpaidAR, overdueCount, monthlyData,
      topCustomers, recentOrders, statusBreakdown };
  },

  inventory() {
    const prods = load(STORE.products);
    const totalValue = prods.reduce((s,p)=>s+p.stock*p.cost,0);
    const retailValue = prods.reduce((s,p)=>s+p.stock*p.price,0);
    const lowStockItems = prods.filter(p=>p.stock<=p.minStock);
    const byCategory = {};
    prods.forEach(p=>{
      if (!byCategory[p.category]) byCategory[p.category]={category:p.category,value:0,items:0,count:0};
      byCategory[p.category].value+=p.stock*p.cost;
      byCategory[p.category].items+=p.stock;
      byCategory[p.category].count++;
    });
    return { totalValue:+totalValue.toFixed(2), retailValue:+retailValue.toFixed(2),
      lowStockItems, byCategory:Object.values(byCategory), products:prods };
  },
};

// ── settings ──────────────────────────────────────────────────────────────────
export const settingsService = {
  get() { try { return JSON.parse(localStorage.getItem(STORE.settings))||{}; } catch { return {}; } },
  update(data) { localStorage.setItem(STORE.settings, JSON.stringify({...settingsService.get(),...data})); },
};

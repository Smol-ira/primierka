import express from "express";
import { createServer as createViteServer } from "vite";
import { Telegraf, Markup, Context } from "telegraf";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import axios from "axios";
import { google } from "googleapis";

dotenv.config();

const app = express();
const PORT = 3000;

// --- Google Sheets Setup ---
async function syncOrderToGoogleSheets(order: any) {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!spreadsheetId || !clientEmail || !privateKey) {
    console.warn("Google Sheets credentials not fully set. Skipping sync.");
    return;
  }

  try {
    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: clientEmail,
        private_key: privateKey,
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const sheets = google.sheets({ version: 'v4', auth });
    
    // Prepare items string
    const itemsStr = order.items.map((i: any) => `${i.name} (x${i.quantity})`).join(', ');

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: 'Sheet1!A:I',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [[
          order.id,
          order.user_id,
          order.customerName || order.customer_name || 'N/A',
          order.deliveryService || order.delivery_service || 'N/A',
          order.deliveryAddress || order.delivery_address || 'N/A',
          itemsStr,
          order.total,
          order.date,
          order.status
        ]]
      }
    });
    console.log(`Order ${order.id} synced to Google Sheets.`);
  } catch (err) {
    console.error("Google Sheets sync failed:", err);
  }
}

// --- Database Setup ---
import Database from 'better-sqlite3';
const db = new Database('shop.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT,
    description TEXT,
    price INTEGER,
    image TEXT,
    category TEXT,
    stock INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    items TEXT,
    total INTEGER,
    date TEXT,
    status TEXT,
    customer_name TEXT,
    delivery_service TEXT,
    delivery_address TEXT
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    last_name TEXT,
    last_seen TEXT
  );
  CREATE TABLE IF NOT EXISTS categories (
    name TEXT PRIMARY KEY
  );
`);

// Migrations for existing database
try { db.exec("ALTER TABLE orders ADD COLUMN customer_name TEXT;"); } catch(e) {}
try { db.exec("ALTER TABLE orders ADD COLUMN delivery_service TEXT;"); } catch(e) {}
try { db.exec("ALTER TABLE orders ADD COLUMN delivery_address TEXT;"); } catch(e) {}
try { db.exec("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT, first_name TEXT, last_name TEXT, last_seen TEXT);"); } catch(e) {}
try { db.exec("CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY);"); } catch(e) {}

// Initial categories if empty
const categoryCount = db.prepare('SELECT count(*) as count FROM categories').get() as { count: number };
if (categoryCount.count === 0) {
  const initialCategories = ['Бижутерия', 'Платье', 'Брюки', 'Юбки', 'Обувь', 'Сарафан', 'Пальто', 'Топы', 'Свитер', 'Верхняя одежда'];
  const insert = db.prepare('INSERT INTO categories (name) VALUES (?)');
  initialCategories.forEach(c => insert.run(c));
}

// Initial products if empty
const productCount = db.prepare('SELECT count(*) as count FROM products').get() as { count: number };
if (productCount.count === 0) {
  const initialProducts = [
    { id: '1', name: 'Элегантное вечернее платье', description: 'Черное платье миди', price: 4500, image: 'https://picsum.photos/seed/dress1/600/800', category: 'Платье', stock: 10 },
    { id: '2', name: 'Шелковая блуза', description: 'Легкая блуза', price: 3200, image: 'https://picsum.photos/seed/top1/600/800', category: 'Топы', stock: 5 },
    { id: '3', name: 'Классические брюки', description: 'Брюки с высокой талией', price: 3800, image: 'https://picsum.photos/seed/bottom1/600/800', category: 'Брюки', stock: 8 },
    { id: '4', name: 'Летний сарафан', description: 'Легкий сарафан с цветочным принтом', price: 2900, image: 'https://picsum.photos/seed/dress2/600/800', category: 'Сарафан', stock: 10 },
    { id: '5', name: 'Кашемировое пальто', description: 'Теплое и мягкое пальто', price: 12500, image: 'https://picsum.photos/seed/coat1/600/800', category: 'Пальто', stock: 10 },
  ];
  const insert = db.prepare('INSERT INTO products (id, name, description, price, image, category, stock) VALUES (?, ?, ?, ?, ?, ?, ?)');
  initialProducts.forEach(p => insert.run(p.id, p.name, p.description, p.price, p.image, p.category, p.stock));
}

// --- Gemini Setup ---
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

async function performVirtualTryOnServer(userPhotoUrl: string, productImageUrl: string, productName: string, category: string) {
  try {
    const [userImgRes, productImgRes] = await Promise.all([
      axios.get(userPhotoUrl, { responseType: 'arraybuffer' }),
      axios.get(productImageUrl, { responseType: 'arraybuffer' })
    ]);

    const userBase64 = Buffer.from(userImgRes.data).toString('base64');
    const productBase64 = Buffer.from(productImgRes.data).toString('base64');

    const isJewelry = category.toLowerCase().includes('украшен') || category.toLowerCase().includes('jewelry') || category.toLowerCase().includes('бижутер');
    const promptText = isJewelry 
      ? `Это фото покупательницы и фото украшения: "${productName}". Надень это украшение на покупательницу. Оно должно быть надето непосредственно на кожу (на голое тело в области шеи/рук/ушей), без одежды под ним в месте соприкосновения. Создай реалистичное фото.`
      : `Это фото покупательницы и фото товара: "${productName}". Создай реалистичное изображение этой покупательницы в этом товаре. Сохрани черты лица и фигуру.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          { inlineData: { data: userBase64, mimeType: 'image/jpeg' } },
          { inlineData: { data: productBase64, mimeType: 'image/jpeg' } },
          { text: promptText },
        ],
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return Buffer.from(part.inlineData.data, 'base64');
      }
    }
    throw new Error("Generation failed");
  } catch (error) {
    console.error("Try-on error:", error);
    throw error;
  }
}

// --- Telegram Bot Setup ---
const botToken = process.env.TELEGRAM_BOT_TOKEN;
if (!botToken) {
  console.warn("TELEGRAM_BOT_TOKEN is not set. Bot will not start.");
}

const bot = new Telegraf(botToken || "dummy");

// State for try-on
const userStates = new Map<number, { productId: string }>();

bot.start((ctx) => {
  // Record user
  try {
    db.prepare(`
      INSERT INTO users (id, username, first_name, last_name, last_seen)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET 
        username = excluded.username,
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        last_seen = excluded.last_seen
    `).run(
      ctx.from.id.toString(),
      ctx.from.username || '',
      ctx.from.first_name || '',
      ctx.from.last_name || '',
      new Date().toISOString()
    );
  } catch (err) {
    console.error("Failed to record user in bot.start:", err);
  }

  ctx.reply(
    "Добро пожаловать в Модный Бутик! 👗\nЗдесь вы можете посмотреть каталог и примерить одежду с помощью ИИ.",
    Markup.keyboard([
      ['🛍 Каталог', '📦 Мои заказы'],
      ['ℹ️ О нас', '👤 Профиль']
    ]).resize()
  );
});

bot.hears('🛍 Каталог', (ctx) => {
  const products = db.prepare('SELECT * FROM products WHERE stock > 0').all() as any[];
  if (products.length === 0) {
    ctx.reply("К сожалению, сейчас в каталоге нет доступных товаров. 😔");
    return;
  }
  products.forEach(p => {
    ctx.replyWithPhoto(p.image, {
      caption: `${p.name}\nЦена: ${p.price} ₽\n\n${p.description}`,
      ...Markup.inlineKeyboard([
        [Markup.button.callback('✨ Примерить', `tryon_${p.id}`)],
        [Markup.button.callback('🛒 Заказать', `order_init_${p.id}`)]
      ])
    });
  });
});

bot.action(/order_init_(.+)/, (ctx) => {
  const productId = ctx.match[1];
  userStates.set(ctx.from.id, { productId, action: 'ordering' } as any);
  ctx.reply(
    "Для оформления заказа, пожалуйста, поделитесь вашим номером телефона, нажав на кнопку ниже. 👇",
    Markup.keyboard([
      [Markup.button.contactRequest('📱 Отправить номер телефона')]
    ]).oneTime().resize()
  );
});

bot.on('contact', async (ctx) => {
  const state = userStates.get(ctx.from.id) as any;
  if (!state || state.action !== 'ordering') return;

  state.phone = ctx.message.contact.phone_number;
  state.step = 'name';
  userStates.set(ctx.from.id, state);

  ctx.reply(
    "Пожалуйста, введите ваше ФИО (Фамилия Имя Отчество) через пробел:",
    Markup.removeKeyboard()
  );
});

bot.on('text', async (ctx, next) => {
  const state = userStates.get(ctx.from.id) as any;
  if (!state || state.action !== 'ordering') return next();

  if (state.step === 'name') {
    state.name = ctx.message.text;
    state.step = 'service';
    userStates.set(ctx.from.id, state);

    ctx.reply(
      "Выберите службу доставки:",
      Markup.keyboard([
        ['СДЭК', 'ЕвроПочта'],
        ['Почта Беларуси']
      ]).oneTime().resize()
    );
    return;
  }

  if (state.step === 'service') {
    const service = ctx.message.text;
    if (!['СДЭК', 'ЕвроПочта', 'Почта Беларуси'].includes(service)) {
      ctx.reply("Пожалуйста, выберите один из вариантов на клавиатуре.");
      return;
    }
    state.service = service;
    state.step = 'address';
    userStates.set(ctx.from.id, state);

    ctx.reply(
      "Введите адрес доставки или номер/адрес пункта выдачи:",
      Markup.removeKeyboard()
    );
    return;
  }

  if (state.step === 'address') {
    state.address = ctx.message.text;
    
    const productId = state.productId;
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
    
    if (!product || product.stock <= 0) {
      ctx.reply("Извините, этот товар только что закончился. 😔");
      userStates.delete(ctx.from.id);
      return;
    }

    const orderId = `ORD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    
    const transaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO orders (id, user_id, items, total, date, status, customer_name, delivery_service, delivery_address) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
          orderId, 
          `${ctx.from.id} (${state.phone})`, 
          JSON.stringify([product]), 
          product.price, 
          new Date().toISOString(), 
          'pending',
          state.name,
          state.service,
          state.address
        );

      db.prepare('UPDATE products SET stock = stock - 1 WHERE id = ?').run(productId);
    });

    try {
      transaction();
      
      // Sync to Google Sheets
      const newOrder = {
        id: orderId,
        user_id: `${ctx.from.id} (${state.phone})`,
        customer_name: state.name,
        delivery_service: state.service,
        delivery_address: state.address,
        items: [product],
        total: product.price,
        date: new Date().toISOString(),
        status: 'pending'
      };
      syncOrderToGoogleSheets(newOrder);

      ctx.reply(
        `Заказ ${orderId} на сумму ${product.price} ₽ оформлен! ✅\n\n` +
        `ФИО: ${state.name}\n` +
        `Служба: ${state.service}\n` +
        `Адрес: ${state.address}\n\n` +
        `Мы свяжемся с вами по номеру ${state.phone}.`,
        Markup.keyboard([
          ['🛍 Каталог', '📦 Мои заказы'],
          ['ℹ️ О нас', '👤 Профиль']
        ]).resize()
      );
    } catch (err) {
      console.error("Bot order failed:", err);
      ctx.reply("Произошла ошибка при оформлении заказа. Пожалуйста, попробуйте позже.");
    }
    
    userStates.delete(ctx.from.id);
    return;
  }
  
  next();
});

bot.action(/tryon_(.+)/, (ctx) => {
  const productId = ctx.match[1];
  userStates.set(ctx.from.id, { productId, action: 'tryon' } as any);
  ctx.reply("Пожалуйста, отправьте ваше фото в полный рост для примерки. 📸");
});

bot.on('photo', async (ctx) => {
  const state = userStates.get(ctx.from.id) as any;
  if (!state || state.action !== 'tryon') return;

  const productId = state.productId;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
  
  if (!product) return;

  const photo = ctx.message.photo[ctx.message.photo.length - 1];
  const fileLink = await ctx.telegram.getFileLink(photo.file_id);

  ctx.reply("Начинаю магию примерки... Подождите немного. ✨");
  
  try {
    const resultBuffer = await performVirtualTryOnServer(fileLink.href, product.image, product.name, product.category);
    await ctx.replyWithPhoto({ source: resultBuffer }, {
      caption: `Ваш образ в "${product.name}" готов! Как вам?`,
      ...Markup.inlineKeyboard([
        [Markup.button.callback('🛒 Заказать сейчас', `order_init_${product.id}`)]
      ])
    });
  } catch (err) {
    ctx.reply("К сожалению, произошла ошибка при примерке. Попробуйте другое фото.");
  } finally {
    userStates.delete(ctx.from.id);
  }
});

bot.hears('📦 Мои заказы', (ctx) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ?').all(ctx.from.id.toString()) as any[];
  if (orders.length === 0) {
    ctx.reply("У вас пока нет заказов.");
    return;
  }
  orders.forEach(o => {
    ctx.reply(`Заказ: ${o.id}\nДата: ${new Date(o.date).toLocaleDateString()}\nСумма: ${o.total} ₽\nСтатус: ${o.status}`);
  });
});

if (botToken) {
  bot.launch();
  console.log("Telegram Bot started.");
}

// --- API Routes ---
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.get("/api/products", (req, res) => {
  const products = db.prepare('SELECT * FROM products').all();
  res.json(products);
});

app.get("/api/categories", (req, res) => {
  const categories = db.prepare('SELECT name FROM categories').all();
  res.json(categories.map((c: any) => c.name));
});

app.post("/api/categories", (req, res) => {
  try {
    const { name } = req.body;
    db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)').run(name);
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to add category:", err);
    res.status(500).json({ error: "Failed to add category" });
  }
});

app.delete("/api/categories/:name", (req, res) => {
  try {
    const { name } = req.params;
    db.prepare('DELETE FROM categories WHERE name = ?').run(name);
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to delete category:", err);
    res.status(500).json({ error: "Failed to delete category" });
  }
});

app.post("/api/products", (req, res) => {
  try {
    const { id, name, description, price, image, category, stock } = req.body;
    db.prepare('INSERT INTO products (id, name, description, price, image, category, stock) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, description, price, image, category, stock || 0);
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to add product:", err);
    res.status(500).json({ error: "Не удалось сохранить товар в базе данных" });
  }
});

app.get("/api/orders", (req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY date DESC').all();
  // Parse items JSON
  const parsedOrders = orders.map((o: any) => ({
    ...o,
    items: JSON.parse(o.items),
    customerName: o.customer_name,
    deliveryService: o.delivery_service,
    deliveryAddress: o.delivery_address
  }));
  res.json(parsedOrders);
});

app.get("/api/users", (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY last_seen DESC').all();
  res.json(users);
});

app.post("/api/users", (req, res) => {
  try {
    const { id, username, first_name, last_name } = req.body;
    if (!id) return res.status(400).json({ error: "Missing user ID" });

    db.prepare(`
      INSERT INTO users (id, username, first_name, last_name, last_seen)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET 
        username = excluded.username,
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        last_seen = excluded.last_seen
    `).run(
      id.toString(),
      username || '',
      first_name || '',
      last_name || '',
      new Date().toISOString()
    );
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to record user:", err);
    res.status(500).json({ error: "Failed to record user" });
  }
});

app.post("/api/orders", (req, res) => {
  const { items, total, userId, customerName, deliveryService, deliveryAddress } = req.body;
  const orderId = `ORD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  
  const transaction = db.transaction(() => {
    db.prepare(`
      INSERT INTO orders (id, user_id, items, total, date, status, customer_name, delivery_service, delivery_address) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId, 
      userId || 'Web User', 
      JSON.stringify(items), 
      total, 
      new Date().toISOString(), 
      'pending',
      customerName || '',
      deliveryService || '',
      deliveryAddress || ''
    );

    // Deduct stock
    const updateStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const item of items) {
      updateStock.run(item.quantity, item.id);
    }
  });

  try {
    transaction();
    
    // Sync to Google Sheets
    syncOrderToGoogleSheets({
      id: orderId,
      user_id: userId || 'Web User',
      items,
      total,
      date: new Date().toISOString(),
      status: 'pending',
      customerName,
      deliveryService,
      deliveryAddress
    });

    res.json({ id: orderId });
  } catch (err) {
    console.error("Order transaction failed:", err);
    res.status(500).json({ error: "Failed to process order" });
  }
});

app.delete("/api/products/:id", (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to delete product:", err);
    res.status(500).json({ error: "Failed to delete product" });
  }
});

app.post("/api/sync-sheets", async (req, res) => {
  try {
    const orders = db.prepare('SELECT * FROM orders').all() as any[];
    for (const o of orders) {
      const parsedOrder = {
        ...o,
        items: JSON.parse(o.items),
        customerName: o.customer_name,
        deliveryService: o.delivery_service,
        deliveryAddress: o.delivery_address
      };
      await syncOrderToGoogleSheets(parsedOrder);
    }
    res.json({ success: true, count: orders.length });
  } catch (err) {
    console.error("Manual sync failed:", err);
    res.status(500).json({ error: "Failed to sync orders" });
  }
});

// --- Server Start ---
async function startServer() {
  // Vite middleware for development (Dashboard/Admin)
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(process.cwd(), "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(process.cwd(), "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

// Enable graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

const profileFields = [
  ['name', 'Restaurant name', 100, true],
  ['location', 'Location', 140, true],
  ['cuisine', 'Cuisine', 100, true],
  ['hours', 'Opening hours', 160, false],
  ['contact', 'Public contact', 120, false],
  ['language', 'Preferred language', 60, false],
];

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function field(value, label, limit, required = false) {
  if (typeof value !== 'string') throw invalid(label + ' must be text.');
  const trimmed = value.trim();
  if (required && !trimmed) throw invalid(label + ' is required.');
  if (trimmed.length > limit) throw invalid(label + ' must be at most ' + limit + ' characters.');
  return trimmed;
}

export function setupRestaurantDetails(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  if (version >= 1) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    // A second process may have migrated while this one was acquiring the write lock.
    if (db.prepare('PRAGMA user_version').get().user_version === 0) {
      db.exec(`
        ALTER TABLE restaurants ADD COLUMN hours TEXT NOT NULL DEFAULT '';
        ALTER TABLE restaurants ADD COLUMN contact TEXT NOT NULL DEFAULT '';
        ALTER TABLE restaurants ADD COLUMN language TEXT NOT NULL DEFAULT '';
        CREATE TABLE menu_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
          name TEXT NOT NULL,
          price_paise INTEGER NOT NULL CHECK(price_paise BETWEEN 0 AND 9999999),
          available INTEGER NOT NULL CHECK(available IN (0, 1))
        );
        INSERT INTO menu_items (restaurant_id, name, price_paise, available) VALUES
          (1, 'Maharashtrian thali', 24900, 1), (1, 'Paneer kathi roll', 16900, 1), (1, 'Masala chaas', 4900, 1);
        PRAGMA user_version = 1;
      `);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function readRestaurant(db, restaurantId) {
  return db.prepare('SELECT name, location, cuisine, hours, contact, language FROM restaurants WHERE id = ?').get(restaurantId);
}

export function saveRestaurant(db, restaurantId, body) {
  const values = profileFields.map(([key, label, limit, required]) =>
    field(body?.[key] ?? '', label, limit, required));
  db.prepare(`
    UPDATE restaurants SET name = ?, location = ?, cuisine = ?, hours = ?, contact = ?, language = ? WHERE id = ?
  `).run(...values, restaurantId);
}

export function listMenu(db, restaurantId) {
  return db.prepare('SELECT id, name, price_paise, available FROM menu_items WHERE restaurant_id = ? ORDER BY id')
    .all(restaurantId).map(item => ({ ...item, available: Boolean(item.available) }));
}

export function saveMenuItem(db, restaurantId, id, body) {
  const name = field(body?.name, 'Menu item name', 100, true);
  const price = body?.price;
  if (typeof price !== 'string' || !/^\d{1,5}(?:\.\d{1,2})?$/.test(price)) {
    throw invalid('Enter a price from ₹0 to ₹99,999.99 with up to two decimal places.');
  }
  if (typeof body?.available !== 'boolean') throw invalid('Choose whether the item is available.');
  const [rupees, fraction = ''] = price.split('.');
  const pricePaise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  const available = Number(body.available);
  if (id === null) {
    const result = db.prepare('INSERT INTO menu_items (restaurant_id, name, price_paise, available) VALUES (?, ?, ?, ?)')
      .run(restaurantId, name, pricePaise, available);
    return result.lastInsertRowid;
  }
  const result = db.prepare('UPDATE menu_items SET name = ?, price_paise = ?, available = ? WHERE restaurant_id = ? AND id = ?')
    .run(name, pricePaise, available, restaurantId, id);
  if (!result.changes) throw invalid('Menu item could not be found. Refresh the workspace.', 404);
  return id;
}

export function removeMenuItem(db, restaurantId, id) {
  const result = db.prepare('DELETE FROM menu_items WHERE restaurant_id = ? AND id = ?').run(restaurantId, id);
  if (!result.changes) throw invalid('Menu item could not be found. Refresh the workspace.', 404);
}

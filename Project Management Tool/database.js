const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = process.env.DB_FILE || 'db.json';
const dbPath = path.resolve(process.cwd(), DB_FILE);

// Default database structure
const defaultSchema = {
  users: [],
  projects: [],
  tasks: [],
  comments: [],
  notifications: []
};

// Initialize database if not exists
function init() {
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(defaultSchema, null, 2), 'utf8');
  } else {
    // Basic verification of schema integrity
    try {
      const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      let modified = false;
      for (const key of Object.keys(defaultSchema)) {
        if (!data[key]) {
          data[key] = [];
          modified = true;
        }
      }
      if (modified) {
        fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
      }
    } catch (e) {
      // Re-create if corrupted
      fs.writeFileSync(dbPath, JSON.stringify(defaultSchema, null, 2), 'utf8');
    }
  }
}

// Read database contents
function readData() {
  try {
    const raw = fs.readFileSync(dbPath, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    init();
    return defaultSchema;
  }
}

// Write database contents
function writeData(data) {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('Error writing to database:', e);
  }
}

const db = {
  // Read entire collection
  get(collection) {
    const data = readData();
    return data[collection] || [];
  },

  // Get item by ID
  getById(collection, id) {
    const items = this.get(collection);
    return items.find(item => item.id === id) || null;
  },

  // Find all items matching a predicate function
  find(collection, predicate) {
    const items = this.get(collection);
    return items.filter(predicate);
  },

  // Find single item matching a predicate function
  findOne(collection, predicate) {
    const items = this.get(collection);
    return items.find(predicate) || null;
  },

  // Insert a new item
  insert(collection, itemData) {
    const data = readData();
    if (!data[collection]) data[collection] = [];

    const newItem = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...itemData
    };

    data[collection].push(newItem);
    writeData(data);
    return newItem;
  },

  // Update an existing item
  update(collection, id, updates) {
    const data = readData();
    if (!data[collection]) return null;

    const index = data[collection].findIndex(item => item.id === id);
    if (index === -1) return null;

    data[collection][index] = {
      ...data[collection][index],
      ...updates,
      updatedAt: new Date().toISOString()
    };

    writeData(data);
    return data[collection][index];
  },

  // Delete an item
  delete(collection, id) {
    const data = readData();
    if (!data[collection]) return false;

    const originalLength = data[collection].length;
    data[collection] = data[collection].filter(item => item.id !== id);

    if (data[collection].length !== originalLength) {
      writeData(data);
      return true;
    }
    return false;
  },

  // Helper to remove items based on custom filter (e.g. cascaded deletes)
  deleteMany(collection, predicate) {
    const data = readData();
    if (!data[collection]) return 0;

    const originalLength = data[collection].length;
    data[collection] = data[collection].filter(item => !predicate(item));
    const deletedCount = originalLength - data[collection].length;

    if (deletedCount > 0) {
      writeData(data);
    }
    return deletedCount;
  }
};

// Auto-run init
init();

module.exports = db;

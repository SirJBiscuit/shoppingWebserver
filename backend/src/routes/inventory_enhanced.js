const express = require('express');
const db = require('../database/db');
const { authenticateToken } = require('../middleware/auth');
const { requireFeature } = require('../middleware/featureAccess');
const { 
  calculateExpiration, 
  recordExpirationFeedback,
  getExpirationStatus,
  extendExpiration
} = require('../services/expirationService');
const ntfy = require('../services/ntfyService');

const router = express.Router();

// Feature flag gate — see services/featureFlags.js (state lifecycle + overrides)
router.use(authenticateToken, requireFeature('kitchen_inventory'));

// ============================================
// CUSTOM STORAGE LOCATIONS
// ============================================

// Get all storage locations (default + custom)
router.get('/locations', authenticateToken, async (req, res) => {
  try {
    // Get custom locations
    const customResult = await db.query(`
      SELECT id, name, icon, color, sort_order, created_at
      FROM custom_storage_locations
      WHERE user_id = $1
      ORDER BY sort_order ASC, name ASC
    `, [req.user.id]);
    
    // Default locations — kept in sync with
    // frontend/src/utils/storageLocations.js (whole-home coverage)
    const defaultLocations = [
      { id: 'pantry',           name: 'Pantry',           icon: '🥫', color: '#8B4513', sort_order: 0,  isDefault: true },
      { id: 'fridge',           name: 'Fridge',           icon: '🧊', color: '#60A5FA', sort_order: 1,  isDefault: true },
      { id: 'freezer',          name: 'Freezer',          icon: '❄️', color: '#3B82F6', sort_order: 2,  isDefault: true },
      { id: 'counter',          name: 'Counter',          icon: '🍞', color: '#D97706', sort_order: 3,  isDefault: true },
      { id: 'spice_rack',       name: 'Spice Rack',       icon: '🌶️', color: '#DC2626', sort_order: 4,  isDefault: true },
      { id: 'cabinet',          name: 'Cabinet',          icon: '🗄️', color: '#78716C', sort_order: 5,  isDefault: true },
      { id: 'medicine_cabinet', name: 'Medicine Cabinet', icon: '💊', color: '#EF4444', sort_order: 6,  isDefault: true },
      { id: 'bathroom',         name: 'Bathroom',         icon: '🛁', color: '#0EA5E9', sort_order: 7,  isDefault: true },
      { id: 'laundry_room',     name: 'Laundry Room',     icon: '🧺', color: '#8B5CF6', sort_order: 8,  isDefault: true },
      { id: 'closet',           name: 'Closet',           icon: '🚪', color: '#A16207', sort_order: 9,  isDefault: true },
      { id: 'garage',           name: 'Garage',           icon: '🔧', color: '#6B7280', sort_order: 10, isDefault: true },
      { id: 'basement',         name: 'Basement',         icon: '📦', color: '#57534E', sort_order: 11, isDefault: true },
      { id: 'attic',            name: 'Attic',            icon: '🏠', color: '#B45309', sort_order: 12, isDefault: true },
      { id: 'shed',             name: 'Shed',             icon: '🌱', color: '#16A34A', sort_order: 13, isDefault: true },
      { id: 'office',           name: 'Office',           icon: '📎', color: '#4F46E5', sort_order: 14, isDefault: true },
      { id: 'car',              name: 'Car',              icon: '🚗', color: '#0891B2', sort_order: 15, isDefault: true },
    ];
    
    res.json({
      default: defaultLocations,
      custom: customResult.rows
    });
  } catch (error) {
    console.error('Error fetching storage locations:', error);
    res.status(500).json({ error: 'Failed to fetch storage locations' });
  }
});

// Create custom storage location
router.post('/locations', authenticateToken, async (req, res) => {
  try {
    const { name, icon, color, sort_order } = req.body;
    
    if (!name) {
      return res.status(400).json({ error: 'Location name is required' });
    }
    
    const result = await db.query(`
      INSERT INTO custom_storage_locations (user_id, name, icon, color, sort_order)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [req.user.id, name, icon || '📦', color || '#6B7280', sort_order || 0]);
    
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating storage location:', error);
    res.status(500).json({ error: 'Failed to create storage location' });
  }
});

// Update custom storage location
router.patch('/locations/:id', authenticateToken, async (req, res) => {
  try {
    const { name, icon, color, sort_order } = req.body;
    
    const result = await db.query(`
      UPDATE custom_storage_locations
      SET name = COALESCE($1, name),
          icon = COALESCE($2, icon),
          color = COALESCE($3, color),
          sort_order = COALESCE($4, sort_order),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $5 AND user_id = $6
      RETURNING *
    `, [name, icon, color, sort_order, req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Storage location not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating storage location:', error);
    res.status(500).json({ error: 'Failed to update storage location' });
  }
});

// Delete custom storage location
router.delete('/locations/:id', authenticateToken, async (req, res) => {
  try {
    // Check if any items are using this location
    const itemsResult = await db.query(`
      SELECT COUNT(*) as count
      FROM inventory
      WHERE custom_location_id = $1 AND user_id = $2
    `, [req.params.id, req.user.id]);
    
    if (parseInt(itemsResult.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete location with items',
        itemCount: itemsResult.rows[0].count
      });
    }
    
    const result = await db.query(`
      DELETE FROM custom_storage_locations
      WHERE id = $1 AND user_id = $2
      RETURNING id
    `, [req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Storage location not found' });
    }
    
    res.json({ message: 'Storage location deleted successfully' });
  } catch (error) {
    console.error('Error deleting storage location:', error);
    res.status(500).json({ error: 'Failed to delete storage location' });
  }
});

// Reorder storage locations
router.post('/locations/reorder', authenticateToken, async (req, res) => {
  try {
    const { locations } = req.body; // Array of { id, sort_order }
    
    if (!Array.isArray(locations)) {
      return res.status(400).json({ error: 'Locations must be an array' });
    }
    
    // Update sort order for each location
    for (const loc of locations) {
      await db.query(`
        UPDATE custom_storage_locations
        SET sort_order = $1
        WHERE id = $2 AND user_id = $3
      `, [loc.sort_order, loc.id, req.user.id]);
    }
    
    res.json({ message: 'Locations reordered successfully' });
  } catch (error) {
    console.error('Error reordering locations:', error);
    res.status(500).json({ error: 'Failed to reorder locations' });
  }
});

// ============================================
// ENHANCED INVENTORY
// ============================================

// Get all inventory items with filters
router.get('/', authenticateToken, async (req, res) => {
  let query = '';
  let params = [];
  try {
    const { 
      storage_location, 
      custom_location_id,
      category,
      expiring_soon, // true/false
      search,
      sort_by, // name, expiry, date_added, category
      sort_order // asc, desc
    } = req.query;
    
    query = `
      SELECT 
        i.*,
        it.name as item_name,
        it.preferred_icon as item_icon,
        it.category,
        csl.name as custom_location_name,
        csl.icon as custom_location_icon
      FROM inventory i
      INNER JOIN items it ON i.item_id = it.id
      LEFT JOIN custom_storage_locations csl ON i.custom_location_id = csl.id
      WHERE i.user_id = $1
    `;
    
    params = [req.user.id];
    let paramCount = 2;
    
    // Filters
    if (storage_location) {
      query += ` AND i.storage_location = $${paramCount}`;
      params.push(storage_location);
      paramCount++;
    }
    
    if (custom_location_id) {
      query += ` AND i.custom_location_id = $${paramCount}`;
      params.push(custom_location_id);
      paramCount++;
    }
    
    if (category) {
      query += ` AND i.category = $${paramCount}`;
      params.push(category);
      paramCount++;
    }
    
    if (search) {
      query += ` AND LOWER(it.name) LIKE LOWER($${paramCount})`;
      params.push(`%${search}%`);
      paramCount++;
    }
    
    if (expiring_soon === 'true') {
      query += ` AND i.estimated_expiry_date <= CURRENT_DATE + INTERVAL '7 days'`;
      query += ` AND i.estimated_expiry_date >= CURRENT_DATE`;
    }
    
    // Sorting
    const sortColumn = {
      'name': 'it.name',
      'expiry': 'i.estimated_expiry_date',
      'date_added': 'i.last_purchased',
      'category': 'it.category'
    }[sort_by] || 'i.sort_order';
    
    const sortDir = sort_order === 'desc' ? 'DESC' : 'ASC';
    query += ` ORDER BY ${sortColumn} ${sortDir}, it.name ASC`;
    
    const result = await db.query(query, params);
    
    // Add expiration status to each item
    const items = result.rows.map(item => ({
      ...item,
      expirationStatus: getExpirationStatus(item.estimated_expiry_date)
    }));
    
    res.json(items);
  } catch (error) {
    console.error('Error fetching inventory:', error);
    console.error('Query:', query);
    console.error('Params:', params);
    console.error('Stack:', error.stack);
    res.status(500).json({ error: 'Failed to fetch inventory', details: error.message });
  }
});

// ============================================
// CLEAR ROUTES (must come before /:id routes)
// ============================================

// Clear all inventory items
router.delete('/clear-all', authenticateToken, async (req, res) => {
  try {
    // Get all items before deleting (for history) - join with items table to get name
    const itemsResult = await db.query(`
      SELECT i.*, it.name as item_name
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      WHERE i.user_id = $1
    `, [req.user.id]);
    
    // Add to history
    for (const item of itemsResult.rows) {
      await db.query(`
        INSERT INTO inventory_history (
          user_id, item_name, storage_location, custom_location_id,
          category, quantity, unit, bought_date, opened_date,
          expiry_date, removed_date, removal_reason, price, store
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE, 'bulk_delete_all', $11, $12)
      `, [
        req.user.id,
        item.item_name,
        item.storage_location,
        item.custom_location_id,
        item.category,
        item.current_quantity,
        item.unit,
        item.bought_date,
        item.opened_date,
        item.estimated_expiry_date,
        item.price,
        item.store
      ]);
    }
    
    // Delete all items
    const result = await db.query(`
      DELETE FROM inventory WHERE user_id = $1
    `, [req.user.id]);
    
    res.json({ 
      message: `Cleared all ${result.rowCount} items from inventory`,
      deletedCount: result.rowCount
    });
  } catch (error) {
    console.error('Error clearing all:', error);
    res.status(500).json({ error: 'Failed to clear all items' });
  }
});

// Clear items by storage location
router.delete('/clear/:location', authenticateToken, async (req, res) => {
  try {
    const { location } = req.params;
    
    // Get items before deleting (for history) - join with items table to get name
    const itemsResult = await db.query(`
      SELECT i.*, it.name as item_name
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      WHERE i.user_id = $1 AND i.storage_location = $2
    `, [req.user.id, location]);
    
    // Add to history
    for (const item of itemsResult.rows) {
      await db.query(`
        INSERT INTO inventory_history (
          user_id, item_name, storage_location, custom_location_id,
          category, quantity, unit, bought_date, opened_date,
          expiry_date, removed_date, removal_reason, price, store
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE, 'bulk_delete', $11, $12)
      `, [
        req.user.id,
        item.item_name,
        item.storage_location,
        item.custom_location_id,
        item.category,
        item.current_quantity,
        item.unit,
        item.bought_date,
        item.opened_date,
        item.estimated_expiry_date,
        item.price,
        item.store
      ]);
    }
    
    // Delete items
    const result = await db.query(`
      DELETE FROM inventory 
      WHERE user_id = $1 AND storage_location = $2
    `, [req.user.id, location]);
    
    res.json({ 
      message: `Cleared ${result.rowCount} items from ${location}`,
      deletedCount: result.rowCount
    });
  } catch (error) {
    console.error('Error clearing location:', error);
    res.status(500).json({ error: 'Failed to clear location' });
  }
});

// Get single inventory item
router.get('/:id(\\d+)', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT 
        i.*,
        it.name as item_name,
        it.preferred_icon as item_icon,
        it.category,
        csl.name as custom_location_name,
        csl.icon as custom_location_icon
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      LEFT JOIN custom_storage_locations csl ON i.custom_location_id = csl.id
      WHERE i.id = $1 AND i.user_id = $2
    `, [req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const item = result.rows[0];
    item.expirationStatus = getExpirationStatus(item.estimated_expiry_date);
    
    res.json(item);
  } catch (error) {
    console.error('Error fetching item:', error);
    res.status(500).json({ error: 'Failed to fetch item' });
  }
});

// Add item to inventory
router.post('/', authenticateToken, async (req, res) => {
  try {
    const {
      item_name,
      item_category,
      storage_location,
      custom_location_id,
      category,
      quantity,
      unit,
      bought_date,
      opened_date,
      is_opened,
      manual_expiry_date,
      barcode,
      image_url,
      price,
      store,
      notes
    } = req.body;
    
    if (!item_name) {
      return res.status(400).json({ error: 'Item name is required' });
    }
    
    // Find or create item in items table
    let itemResult = await db.query(`
      SELECT id FROM items WHERE user_id = $1 AND LOWER(name) = LOWER($2)
    `, [req.user.id, item_name]);
    
    let item_id;
    if (itemResult.rows.length === 0) {
      // Create new item
      const newItem = await db.query(`
        INSERT INTO items (user_id, name, category, preferred_icon)
        VALUES ($1, $2, $3, $4)
        RETURNING id
      `, [req.user.id, item_name, category, image_url || '📦']);
      item_id = newItem.rows[0].id;
    } else {
      item_id = itemResult.rows[0].id;
    }
    
    // Calculate expiration if not manually set
    let estimatedExpiryDate = manual_expiry_date;
    let expiryConfidence = 100; // Manual = 100% confidence
    
    if (!manual_expiry_date && bought_date) {
      const expiration = await calculateExpiration({
        itemName: item_name,
        storageLocation: storage_location || 'pantry',
        boughtDate: bought_date || new Date(),
        openedDate: opened_date,
        userId: req.user.id
      });
      
      estimatedExpiryDate = expiration.estimatedExpiryDate;
      expiryConfidence = expiration.confidence;
    }
    
    const result = await db.query(`
      INSERT INTO inventory (
        user_id, item_id, item_category, storage_location, custom_location_id,
        current_quantity, unit, bought_date, opened_date,
        is_opened, manual_expiry_date, estimated_expiry_date,
        expiry_confidence, barcode, image_url, price, store, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *
    `, [
      req.user.id,
      item_id,
      item_category || 'food',
      custom_location_id ? null : (storage_location || 'pantry'),
      custom_location_id || null,
      quantity || 1,
      unit,
      bought_date || new Date(),
      opened_date,
      is_opened || false,
      manual_expiry_date,
      estimatedExpiryDate,
      expiryConfidence,
      barcode,
      image_url,
      price,
      store,
      notes
    ]);
    
    // Get full item with joined data
    const fullItem = await db.query(`
      SELECT 
        i.*,
        it.name as item_name,
        it.preferred_icon as item_icon,
        it.category,
        csl.name as custom_location_name,
        csl.icon as custom_location_icon
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      LEFT JOIN custom_storage_locations csl ON i.custom_location_id = csl.id
      WHERE i.id = $1
    `, [result.rows[0].id]);
    
    const item = fullItem.rows[0];
    item.expirationStatus = getExpirationStatus(item.estimated_expiry_date);
    
    res.status(201).json(item);
  } catch (error) {
    console.error('Error adding item:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({ error: 'Failed to add item', details: error.message });
  }
});

// Update inventory item
router.patch('/:id(\\d+)', authenticateToken, async (req, res) => {
  try {
    const {
      item_name,
      item_icon,
      icon,
      item_category,
      storage_location,
      custom_location_id,
      category,
      quantity,
      unit,
      estimated_quantity,
      bought_date,
      opened_date,
      is_opened,
      manual_expiry_date,
      barcode,
      image_url,
      price,
      store,
      notes,
      sort_order
    } = req.body;
    
    // name/category/icon live on the joined `items` row, not on `inventory` —
    // routing them into the inventory UPDATE was what threw the 500s.
    const itemUpdates = [];
    const itemValues = [];
    let itemParam = 1;
    if (item_name !== undefined) {
      itemUpdates.push(`name = $${itemParam++}`);
      itemValues.push(item_name);
    }
    if (category !== undefined) {
      itemUpdates.push(`category = $${itemParam++}`);
      itemValues.push(category);
    }
    // AddItemModal puts the chosen emoji in `image_url`; if it isn't a URL,
    // it's really the icon, so train items.preferred_icon too.
    const iconValue = item_icon !== undefined ? item_icon
      : icon !== undefined ? icon
      : (image_url !== undefined && typeof image_url === 'string' &&
         image_url.length <= 8 && !/^https?:\/\//.test(image_url))
        ? image_url
        : undefined;
    if (iconValue !== undefined) {
      itemUpdates.push(`preferred_icon = $${itemParam++}`);
      itemValues.push(iconValue);
    }
    if (itemUpdates.length > 0) {
      await db.query(`
        UPDATE items SET ${itemUpdates.join(', ')}
        WHERE id = (SELECT item_id FROM inventory WHERE id = $${itemParam++} AND user_id = $${itemParam++})
      `, [...itemValues, req.params.id, req.user.id]);
    }

    // Build dynamic update query
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (item_category !== undefined) {
      updates.push(`item_category = $${paramCount++}`);
      values.push(item_category);
    }
    if (storage_location !== undefined) {
      updates.push(`storage_location = $${paramCount++}`);
      values.push(storage_location);
    }
    if (custom_location_id !== undefined) {
      updates.push(`custom_location_id = $${paramCount++}`);
      values.push(custom_location_id);
    }
    if (quantity !== undefined) {
      updates.push(`current_quantity = $${paramCount++}`);
      values.push(quantity);
    }
    if (unit !== undefined) {
      updates.push(`unit = $${paramCount++}`);
      values.push(unit);
    }
    if (estimated_quantity !== undefined) {
      updates.push(`estimated_quantity = $${paramCount++}`);
      values.push(estimated_quantity);
    }
    if (bought_date !== undefined) {
      updates.push(`bought_date = $${paramCount++}`);
      values.push(bought_date);
    }
    if (opened_date !== undefined) {
      updates.push(`opened_date = $${paramCount++}`);
      values.push(opened_date);
    }
    if (is_opened !== undefined) {
      updates.push(`is_opened = $${paramCount++}`);
      values.push(is_opened);
    }
    if (manual_expiry_date !== undefined) {
      updates.push(`manual_expiry_date = $${paramCount++}`);
      values.push(manual_expiry_date);
      updates.push(`estimated_expiry_date = $${paramCount++}`);
      values.push(manual_expiry_date);
      updates.push(`expiry_confidence = $${paramCount++}`);
      values.push(100);
    }
    if (barcode !== undefined) {
      updates.push(`barcode = $${paramCount++}`);
      values.push(barcode);
    }
    if (image_url !== undefined) {
      updates.push(`image_url = $${paramCount++}`);
      values.push(image_url);
    }
    if (price !== undefined) {
      updates.push(`price = $${paramCount++}`);
      values.push(price);
    }
    if (store !== undefined) {
      updates.push(`store = $${paramCount++}`);
      values.push(store);
    }
    if (notes !== undefined) {
      updates.push(`notes = $${paramCount++}`);
      values.push(notes);
    }
    if (sort_order !== undefined) {
      updates.push(`sort_order = $${paramCount++}`);
      values.push(sort_order);
    }
    
    if (updates.length === 0 && itemUpdates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    if (updates.length === 0) {
      // Item-table-only change (name/icon/category) — return the fresh joined row
      const fresh = await db.query(`
        SELECT i.*, it.name as item_name, it.preferred_icon as item_icon,
          it.category, csl.name as custom_location_name, csl.icon as custom_location_icon
        FROM inventory i
        LEFT JOIN items it ON i.item_id = it.id
        LEFT JOIN custom_storage_locations csl ON i.custom_location_id = csl.id
        WHERE i.id = $1 AND i.user_id = $2
      `, [req.params.id, req.user.id]);
      if (fresh.rows.length === 0) return res.status(404).json({ error: 'Item not found' });
      return res.json(fresh.rows[0]);
    }
    
    updates.push(`last_updated = CURRENT_TIMESTAMP`);
    values.push(req.params.id, req.user.id);
    
    const result = await db.query(`
      UPDATE inventory
      SET ${updates.join(', ')}
      WHERE id = $${paramCount++} AND user_id = $${paramCount++}
      RETURNING *
    `, values);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const item = result.rows[0];
    item.expirationStatus = getExpirationStatus(item.estimated_expiry_date);
    
    res.json(item);
  } catch (error) {
    console.error('Error updating item:', error);
    res.status(500).json({ error: 'Failed to update item' });
  }
});

// Delete inventory item
router.delete('/:id(\\d+)', authenticateToken, async (req, res) => {
  try {
    // Get item details before deleting (for history) - JOIN with items table to get name
    const itemResult = await db.query(`
      SELECT 
        i.*,
        it.name as item_name,
        it.category
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      WHERE i.id = $1 AND i.user_id = $2
    `, [req.params.id, req.user.id]);
    
    if (itemResult.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const item = itemResult.rows[0];
    
    // Add to history (using correct column names from migration 030)
    await db.query(`
      INSERT INTO inventory_history (
        user_id, item_name, storage_location, custom_location_id,
        category, quantity, unit, bought_date, opened_date,
        expiry_date, removed_date, removal_reason, price, store
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE, 'deleted', $11, $12)
    `, [
      req.user.id,
      item.item_name || 'Unknown Item',  // From items table join
      item.storage_location,
      item.custom_location_id,
      item.category,
      item.current_quantity || 1,  // From inventory table
      item.unit,
      item.bought_date,
      item.opened_date,
      item.estimated_expiry_date,  // From inventory table
      item.price,
      item.store
    ]);
    
    // Delete the item
    await db.query(`
      DELETE FROM inventory WHERE id = $1 AND user_id = $2
    `, [req.params.id, req.user.id]);
    
    res.json({ message: 'Item deleted successfully' });
  } catch (error) {
    console.error('Error deleting item:', error);
    console.error('Error details:', error.message);
    console.error('Stack:', error.stack);
    res.status(500).json({ error: 'Failed to delete item', details: error.message });
  }
});

// Move item to different location
router.post('/:id(\\d+)/move', authenticateToken, async (req, res) => {
  try {
    const { storage_location, custom_location_id } = req.body;
    
    const result = await db.query(`
      UPDATE inventory
      SET storage_location = $1,
          custom_location_id = $2,
          last_updated = CURRENT_TIMESTAMP
      WHERE id = $3 AND user_id = $4
      RETURNING *
    `, [storage_location, custom_location_id, req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error moving item:', error);
    res.status(500).json({ error: 'Failed to move item' });
  }
});

// Mark item as "still good" (extends expiration)
router.post('/:id(\\d+)/still-good', authenticateToken, async (req, res) => {
  try {
    const { extension_days } = req.body;
    const result = await extendExpiration(req.params.id, extension_days || 3);
    res.json(result);
  } catch (error) {
    console.error('Error extending expiration:', error);
    res.status(500).json({ error: 'Failed to extend expiration' });
  }
});

// Mark item as "went bad" (learns from it)
router.post('/:id(\\d+)/went-bad', authenticateToken, async (req, res) => {
  try {
    const { actual_expiry_date } = req.body;
    
    const result = await recordExpirationFeedback({
      userId: req.user.id,
      inventoryId: req.params.id,
      actualExpiryDate: actual_expiry_date || new Date(),
      feedback: 'went_bad'
    });
    
    // Move to history
    const itemResult = await db.query(`
      SELECT * FROM inventory WHERE id = $1
    `, [req.params.id]);
    
    if (itemResult.rows.length > 0) {
      const item = itemResult.rows[0];
      await db.query(`
        INSERT INTO inventory_history (
          user_id, item_name, storage_location, custom_location_id,
          category, quantity, unit, bought_date, opened_date,
          expiry_date, removed_date, removal_reason, price, store
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE, 'expired', $11, $12)
      `, [
        req.user.id,
        item.item_name,
        item.storage_location,
        item.custom_location_id,
        item.category,
        item.current_quantity,
        item.unit,
        item.bought_date,
        item.opened_date,
        item.estimated_expiry_date,
        item.price,
        item.store
      ]);
      
      // Delete from inventory
      await db.query(`DELETE FROM inventory WHERE id = $1`, [req.params.id]);
    }
    
    res.json(result);
  } catch (error) {
    console.error('Error recording went bad:', error);
    res.status(500).json({ error: 'Failed to record feedback' });
  }
});

// Mark item as opened
router.post('/:id(\\d+)/opened', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(`
      UPDATE inventory
      SET is_opened = true,
          opened_date = CURRENT_DATE
      WHERE id = $1 AND user_id = $2
      RETURNING *
    `, [req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error marking as opened:', error);
    res.status(500).json({ error: 'Failed to mark as opened' });
  }
});

// Update fill level for seasonings
router.patch('/:id(\\d+)/fill-level', authenticateToken, async (req, res) => {
  try {
    const { fill_level } = req.body;
    
    // Validate fill level
    const validLevels = ['full', 'half', 'low', 'empty'];
    if (!validLevels.includes(fill_level)) {
      return res.status(400).json({ error: 'Invalid fill level. Must be: full, half, low, or empty' });
    }
    
    const result = await db.query(`
      UPDATE inventory
      SET fill_level = $1
      WHERE id = $2 AND user_id = $3
      RETURNING *
    `, [fill_level, req.params.id, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating fill level:', error);
    res.status(500).json({ error: 'Failed to update fill level' });
  }
});

// Reorder items (custom sort)
router.post('/reorder', authenticateToken, async (req, res) => {
  try {
    const { items } = req.body; // Array of { id, sort_order }
    
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Items must be an array' });
    }
    
    for (const item of items) {
      await db.query(`
        UPDATE inventory
        SET sort_order = $1
        WHERE id = $2 AND user_id = $3
      `, [item.sort_order, item.id, req.user.id]);
    }
    
    res.json({ message: 'Items reordered successfully' });
  } catch (error) {
    console.error('Error reordering items:', error);
    res.status(500).json({ error: 'Failed to reorder items' });
  }
});

// ============================================
// EXPIRATION & ANALYTICS
// ============================================

// Get items expiring soon
router.get('/expiring-soon', authenticateToken, async (req, res) => {
  try {
    const { days } = req.query; // Default 7 days
    const daysAhead = parseInt(days) || 7;
    
    const result = await db.query(`
      SELECT 
        i.*,
        it.name as item_name,
        it.preferred_icon as item_icon,
        it.category,
        csl.name as custom_location_name,
        csl.icon as custom_location_icon
      FROM inventory i
      LEFT JOIN items it ON i.item_id = it.id
      LEFT JOIN custom_storage_locations csl ON i.custom_location_id = csl.id
      WHERE i.user_id = $1
        AND i.estimated_expiry_date <= CURRENT_DATE + INTERVAL '${daysAhead} days'
        AND i.estimated_expiry_date >= CURRENT_DATE
      ORDER BY i.estimated_expiry_date ASC
    `, [req.user.id]);
    
    const items = result.rows.map(item => ({
      ...item,
      expirationStatus: getExpirationStatus(item.estimated_expiry_date)
    }));

    // Daily-deduped ntfy expiry digest (fire-and-forget; only if user opted in)
    if (items.length > 0) {
      ntfy.maybeNotifyExpiring(req.user.id).catch(() => {});
    }

    res.json(items);
  } catch (error) {
    console.error('Error fetching expiring items:', error);
    res.status(500).json({ error: 'Failed to fetch expiring items' });
  }
});

// Get inventory statistics
router.get('/stats', authenticateToken, async (req, res) => {
  try {
    const stats = await db.query(`
      SELECT 
        COUNT(*) as total_items,
        COUNT(CASE WHEN estimated_expiry_date <= CURRENT_DATE + INTERVAL '7 days' 
                   AND estimated_expiry_date >= CURRENT_DATE THEN 1 END) as expiring_soon,
        COUNT(CASE WHEN estimated_expiry_date < CURRENT_DATE THEN 1 END) as expired,
        COUNT(CASE WHEN is_opened = true THEN 1 END) as opened_items,
        (COUNT(DISTINCT storage_location) + COUNT(DISTINCT custom_location_id)) as storage_locations_used,
        COALESCE(SUM(price * current_quantity), 0) as total_value
      FROM inventory
      WHERE user_id = $1
    `, [req.user.id]);
    
    res.json(stats.rows[0]);
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ error: 'Failed to fetch statistics' });
  }
});

// Get inventory history
router.get('/history', authenticateToken, async (req, res) => {
  try {
    const { limit, offset } = req.query;
    
    const result = await db.query(`
      SELECT *
      FROM inventory_history
      WHERE user_id = $1
      ORDER BY removed_date DESC
      LIMIT $2 OFFSET $3
    `, [req.user.id, parseInt(limit) || 50, parseInt(offset) || 0]);
    
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching history:', error);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

// ============================================
// SMART SUGGESTIONS
// ============================================

const smartSuggestions = require('../services/smartSuggestionsService');

// Check if item exists in inventory (for shopping list)
router.post('/check-inventory', authenticateToken, async (req, res) => {
  try {
    const { itemName } = req.body;
    const result = await smartSuggestions.checkInventoryForItem(req.user.id, itemName);
    res.json(result || { hasItem: false });
  } catch (error) {
    console.error('Error checking inventory:', error);
    res.status(500).json({ error: 'Failed to check inventory' });
  }
});

// Get smart reorder suggestion
router.get('/smart-suggestion/:itemName', authenticateToken, async (req, res) => {
  try {
    const { itemName } = req.params;
    const result = await smartSuggestions.getSmartReorderSuggestion(req.user.id, itemName);
    res.json(result || { hasSuggestion: false });
  } catch (error) {
    console.error('Error getting smart suggestion:', error);
    res.status(500).json({ error: 'Failed to get suggestion' });
  }
});

// Check if item is low stock
router.get('/low-stock/:id(\\d+)', authenticateToken, async (req, res) => {
  try {
    const result = await smartSuggestions.checkLowStock(req.user.id, req.params.id);
    res.json(result || { isLow: false });
  } catch (error) {
    console.error('Error checking low stock:', error);
    res.status(500).json({ error: 'Failed to check stock' });
  }
});

// Get expiring items suggestions
router.get('/expiring-suggestions', authenticateToken, async (req, res) => {
  try {
    const { days } = req.query;
    const result = await smartSuggestions.getExpiringItemsSuggestions(
      req.user.id, 
      parseInt(days) || 3
    );
    res.json(result);
  } catch (error) {
    console.error('Error getting expiring suggestions:', error);
    res.status(500).json({ error: 'Failed to get suggestions' });
  }
});

// Calculate expiration from sell-by date
router.post('/calculate-expiry-from-sellby', authenticateToken, async (req, res) => {
  try {
    const { sellByDate, category, storageLocation } = req.body;
    const result = smartSuggestions.calculateExpirationFromSellBy(
      sellByDate,
      category,
      storageLocation || 'pantry'
    );
    res.json(result);
  } catch (error) {
    console.error('Error calculating expiry:', error);
    res.status(500).json({ error: 'Failed to calculate expiry' });
  }
});

module.exports = router;

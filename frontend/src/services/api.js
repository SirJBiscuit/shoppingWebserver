import axios from 'axios';
import { expireSession } from './sessionGuard';

const API_URL = process.env.REACT_APP_API_URL || '';

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
  // axios defaults to no timeout — a stalled backend (deadlocked query,
  // half-dead container) pends forever and every button looks dead.
  // 20s turns a hang into a real error the UI can report.
  timeout: 20000,
});

export const apiErrorObservers = new Set();
export const onApiError = (fn) => {
  apiErrorObservers.add(fn);
  return () => apiErrorObservers.delete(fn);
};
const notifyApiError = (error) => {
  const info = {
    url: error.config?.url || '',
    method: (error.config?.method || '').toUpperCase(),
    status: error.response?.status || 0,
    message: error.response?.data?.error || error.message || 'API error',
  };
  apiErrorObservers.forEach((fn) => {
    try { fn(info); } catch { /* telemetry must not break requests */ }
  });
};

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Deploy detection — during a deploy the maintenance placeholder answers
// EVERY route (including /api) with updating.html and an X-Listzy-Maintenance
// header. An API call coming back as HTML means the app shell is being
// swapped: send the user to the updating page instead of letting
// data.map() calls crash into the ErrorBoundary.
const STATUS_PAGES = ['/updating.html', '/down.html', '/offline.html'];

export const goUpdating = () => {
  if (STATUS_PAGES.includes(window.location.pathname)) return;
  if (window.__listzyDeploy) return;
  window.__listzyDeploy = true;
  window.location.assign('/updating.html');
};

const headerOf = (headers, name) =>
  headers?.get ? headers.get(name) : headers?.[name];

export const looksLikeMaintenance = (response) => {
  if (!response) return false;
  if (headerOf(response.headers, 'x-listzy-maintenance')) return true;
  const ct = headerOf(response.headers, 'content-type') || '';
  return ct.includes('text/html') && typeof response.data === 'string' &&
    /<html|<!DOCTYPE|Listzy — Updating/i.test(response.data);
};

// A promise that never settles — the page is navigating away anyway, and
// this stops callers from receiving the HTML payload and crashing on it.
const hangForRedirect = () => new Promise(() => {});

api.interceptors.response.use(
  (response) => {
    if (looksLikeMaintenance(response)) {
      goUpdating();
      return hangForRedirect();
    }
    return response;
  },
  (error) => {
    // Deploy in progress — placeholder answered the API call
    if (looksLikeMaintenance(error.response)) {
      goUpdating();
      return hangForRedirect();
    }

    // A 401 on an auth endpoint (login/register/beta auth) means bad
    // credentials — let the calling form display the error instead of
    // hard-redirecting to /login and wiping the UI state.
    const url = error.config?.url || '';
    const isAuthEndpoint = url.startsWith('/auth/') || url.startsWith('/beta/');

    // 401 = missing token; 403 + this body = rejected/dead JWT. Other 403s
    // (admin gates, feature access) must NOT kill the session.
    const status = error.response?.status;
    const deadToken = status === 403 &&
      error.response.data?.error === 'Invalid or expired token';

    // A 401 while a token IS stored means the caller sent no auth header —
    // not an expired session. Only expire when localStorage has no token.
    if ((deadToken || (status === 401 && !localStorage.getItem('token'))) && !isAuthEndpoint) {
      expireSession();
    }
    notifyApiError(error);
    return Promise.reject(error);
  }
);

// Same deploy check on the DEFAULT axios instance — services like
// inventoryAPI call axios directly (no shared instance), and without this
// an HTML maintenance body lands in .map() and crashes into ErrorBoundary.
axios.interceptors.response.use(
  (response) => {
    if (looksLikeMaintenance(response)) {
      goUpdating();
      return hangForRedirect();
    }
    return response;
  },
  (error) => {
    if (looksLikeMaintenance(error.response)) {
      goUpdating();
      return hangForRedirect();
    }
    notifyApiError(error);
    return Promise.reject(error);
  }
);

export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
};

// Admin quick login — symbol challenge + one-time backup codes
export const quickLoginAPI = {
  challenge: (username) => api.post('/auth/quick-login/challenge', { username }),
  verify: (data) => api.post('/auth/quick-login/verify', data),
  code: (data) => api.post('/auth/quick-login/code', data),
  status: () => api.get('/auth/quick-login/status'),
  setup: (sequence) => api.post('/auth/quick-login/setup', { sequence }),
  setMode: (data) => api.post('/auth/quick-login/mode', data),
  setPin: (pin, which) => api.post('/auth/quick-login/pin', { pin, which }),
  setPad: (layout, which) => api.post('/auth/quick-login/pad', { layout, which }),
  disable: () => api.delete('/auth/quick-login'),
  generateCodes: () => api.post('/auth/quick-login/codes/generate'),
};

export const shoppingAPI = {
  getLists: () => api.get('/shopping/lists'),
  getNameSuggestions: (store) => api.get('/shopping/lists/name-suggestions', { params: { store: store || '' } }),
  getList: (id) => api.get(`/shopping/lists/${id}`),
  createList: (data) => api.post('/shopping/lists', data),
  updateList: (id, data) => api.put(`/shopping/lists/${id}`, data),
  deleteList: (id) => api.delete(`/shopping/lists/${id}`),
  addItem: (listId, data) => api.post(`/shopping/lists/${listId}/items`, data),
  updateItem: (listId, itemId, data) => api.patch(`/shopping/lists/${listId}/items/${itemId}`, data),
  deleteItem: (listId, itemId) => api.delete(`/shopping/lists/${listId}/items/${itemId}`),
  completeList: (listId) => api.post(`/shopping/lists/${listId}/complete`),
  getCompletedLists: () => api.get('/shopping/lists/history/completed'),
  restoreList: (listId) => api.post(`/shopping/lists/${listId}/restore`),
  getTemplates: () => api.get('/shopping/templates'),
  getTemplateItems: (templateId) => api.get(`/shopping/templates/${templateId}/items`),
  createTemplate: (data) => api.post('/shopping/templates', data),
  deleteTemplate: (templateId) => api.delete(`/shopping/templates/${templateId}`),
  savePriceHistory: (data) => api.post('/shopping/price-history', data),
};

export const itemsAPI = {
  getPreferences: (search = '') => api.get('/items/preferences', { params: { search } }),
  getPreference: (name) => api.get(`/items/preferences/${encodeURIComponent(name)}`),
};

export const suggestionsAPI = {
  getSmartSuggestions: () => api.get('/suggestions/smart-suggestions'),
  searchItems: (query) => api.get('/suggestions/search', { params: { q: query } }),
  advise: (item) => api.get('/suggestions/advise', { params: { item } }),
};

export const inventoryAPI = {
  getInventory: () => api.get('/inventory'),
  updateInventory: (itemId, data) => api.patch(`/inventory/${itemId}`, data),
  getHistory: (itemId) => api.get('/inventory/history', { params: { itemId } }),
  getStatistics: () => api.get('/inventory/statistics'),
};

export const categoriesAPI = {
  getCategories: () => api.get('/categories'),
  createCategory: (data) => api.post('/categories', data),
  deleteCategory: (id) => api.delete(`/categories/${id}`),
  getCommonItems: () => api.get('/categories/common-items'),
  searchItems: (query) => api.get('/categories/search-items', { params: { q: query } }),
  lookupItem: (params) => api.get('/categories/item-lookup', { params }),
  addCustomItem: (data) => api.post('/categories/custom-item', data),
  saveItemPreference: (data) => api.post('/categories/item-preference', data),
  getItemPreferences: () => api.get('/categories/item-preferences'),
  getItemPreference: (params) => api.get('/categories/item-preference', { params }),
};

export const recipesAPI = {
  getRecipes: () => api.get('/recipes'),
  getRecipe: (id) => api.get(`/recipes/${id}`),
  createRecipe: (data) => api.post('/recipes', data),
  updateRecipe: (id, data) => api.patch(`/recipes/${id}`, data),
  deleteRecipe: (id) => api.delete(`/recipes/${id}`),
  bulkDeleteRecipes: (ids) => api.post('/recipes/bulk-delete', { ids }),
  checkCanMake: () => api.get('/recipes/can-make/check'),
  recipeToShoppingList: (id, data) => api.post(`/recipes/${id}/to-shopping-list`, data),
  getShoppingListRecipes: (listId) => api.get(`/recipes/shopping-list/${listId}/recipes`),
  // Universal search and import (works with all supported sites)
  search: (query) => api.get('/recipes/search', { params: { q: query } }),
  importRecipe: (url) => api.post('/recipes/import', { url }),
  getSupportedSites: () => api.get('/recipes/supported-sites'),
  // Site-specific search
  searchFoodNetwork: (query) => api.get('/recipes/search/foodnetwork', { params: { q: query } }),
  searchAllRecipes: (query) => api.get('/recipes/search/allrecipes', { params: { q: query } }),
  // Legacy Food Network import
  importFromFoodNetwork: (url) => api.post('/recipes/import/foodnetwork', { url }),
};

export const pantryAPI = {
  getPantry: () => api.get('/pantry'),
  addItem: (data) => api.post('/pantry', data),
  addBulk: (data) => api.post('/pantry/bulk', data),
  updateItem: (id, data) => api.patch(`/pantry/${id}`, data),
  deleteItem: (id) => api.delete(`/pantry/${id}`),
  getExpiring: (days) => api.get('/pantry/expiring', { params: { days } }),
};

export const imagesAPI = {
  upload: (formData) => api.post('/images/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  uploadMultiple: (formData) => api.post('/images/upload-multiple', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  getImages: (params) => api.get('/images', { params }),
  deleteImage: (id) => api.delete(`/images/${id}`),
};

export const expirationAPI = {
  getEstimate: (params) => api.get('/expiration/estimate', { params }),
  learn: (data) => api.post('/expiration/learn', data),
  getHistory: (itemName) => api.get(`/expiration/history/${encodeURIComponent(itemName)}`),
  getDefaults: (params) => api.get('/expiration/defaults', { params }),
  getStatus: (days) => api.get(`/expiration/status/${days}`),
};

export const subscriptionAPI = {
  getStatus: () => api.get('/subscription/status'),
  createCheckoutSession: (tier) => api.post('/subscription/create-checkout-session', { tier }),
  createPortalSession: () => api.post('/subscription/create-portal-session'),
  cancel: () => api.post('/subscription/cancel'),
};

export const featuresAPI = {
  getFlags: () => api.get('/features/flags'),
  getLimits: () => api.get('/features/limits'),
  checkFeature: (featureKey) => api.get(`/features/check/${featureKey}`),
  // Admin endpoints
  getAllFeatures: () => api.get('/features/admin/all'),
  updateFeature: (id, data) => api.put(`/features/admin/feature/${id}`, data),
  toggleFeature: (id) => api.post(`/features/admin/toggle/${id}`),
  getAllLimits: () => api.get('/features/admin/limits'),
  updateLimit: (id, data) => api.put(`/features/admin/limit/${id}`, data),
};

export default api;

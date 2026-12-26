export const CATEGORY_MAX_LENGTH = 80;

export function normalizeCategoryName(rawName) {
  return String(rawName || '').trim().replace(/\s+/g, ' ');
}

export function validateCategoryNameClient(rawName, existingCategories = [], excludeCategoryId = '') {
  const cleaned = normalizeCategoryName(rawName);
  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Category name is required.' };
  }
  if (cleaned.length > CATEGORY_MAX_LENGTH) {
    return {
      valid: false,
      cleaned,
      error: `Category name must be ${CATEGORY_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (!/[\p{L}\p{N}]/u.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Category name must include letters or numbers.',
    };
  }

  const normalizedKey = cleaned.toLowerCase();
  const duplicate = (existingCategories || []).find((cat) => {
    if (!cat) return false;
    if (excludeCategoryId && String(cat._id) === String(excludeCategoryId)) return false;
    return normalizeCategoryName(cat.name).toLowerCase() === normalizedKey;
  });

  if (duplicate) {
    return {
      valid: false,
      cleaned,
      error: `Category "${duplicate.name}" already exists.`,
    };
  }

  return { valid: true, cleaned, error: '' };
}

export function upsertCategorySorted(prevCategories = [], nextCategory) {
  if (!nextCategory?._id) return prevCategories;
  const targetId = String(nextCategory._id);
  const nextList = [];
  let replaced = false;

  for (const cat of prevCategories || []) {
    if (String(cat._id) === targetId) {
      nextList.push({ ...cat, ...nextCategory });
      replaced = true;
    } else {
      nextList.push(cat);
    }
  }
  if (!replaced) {
    nextList.push(nextCategory);
  }

  return nextList.sort((a, b) => {
    const orderDiff = Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
    if (orderDiff !== 0) return orderDiff;
    return String(a.name || '').localeCompare(String(b.name || ''), undefined, {
      sensitivity: 'base',
    });
  });
}

export const ALLOWED_CATEGORIES = [
  'Food',
  'Groceries',
  'Transport',
  'Rent & Bills',
  'Health & Gym',
  'Tech & Subs',
  'Personal',
  'Other'
];

export const ALLOWED_CURRENCIES = ['BDT', 'USD', 'EUR', 'GBP'];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isValidMonthKey(value) {
  return typeof value === 'string' && MONTH_KEY_REGEX.test(value);
}

export function validateExpensePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid expense payload.' };
  }

  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!description) {
    return { ok: false, error: 'Description is required.' };
  }
  if (description.length > 300) {
    return { ok: false, error: 'Description must be 300 characters or fewer.' };
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9999999999.99) {
    return { ok: false, error: 'Amount must be a positive number.' };
  }
  const roundedAmount = Math.round(amount * 100) / 100;
  if (roundedAmount <= 0) {
    return { ok: false, error: 'Amount must be at least 0.01.' };
  }

  const rawCategory = typeof body.category === 'string' ? body.category.trim() : 'Other';
  const category = ALLOWED_CATEGORIES.includes(rawCategory) ? rawCategory : 'Other';

  const date = typeof body.date === 'string' ? body.date.trim() : '';
  if (!isValidIsoDate(date)) {
    return { ok: false, error: 'Date must be a valid YYYY-MM-DD value.' };
  }

  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > 500) {
    return { ok: false, error: 'Note must be 500 characters or fewer.' };
  }

  return {
    ok: true,
    data: {
      description,
      amount: roundedAmount,
      category,
      date,
      note
    }
  };
}

export function validateSettingsPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid settings payload.' };
  }

  const updates = {};

  if (body.currency !== undefined) {
    if (typeof body.currency !== 'string' || !ALLOWED_CURRENCIES.includes(body.currency)) {
      return { ok: false, error: `Currency must be one of: ${ALLOWED_CURRENCIES.join(', ')}.` };
    }
    updates.currency = body.currency;
  }

  if (body.budgets !== undefined) {
    if (!body.budgets || typeof body.budgets !== 'object' || Array.isArray(body.budgets)) {
      return { ok: false, error: 'Budgets must be an object mapping YYYY-MM to a positive amount.' };
    }

    const sanitizedBudgets = {};
    for (const [key, rawVal] of Object.entries(body.budgets)) {
      if (!isValidMonthKey(key)) {
        return { ok: false, error: `Invalid budget month key: ${key}. Expected YYYY-MM.` };
      }
      const val = Number(rawVal);
      if (!Number.isFinite(val) || val <= 0 || val > 9999999999.99) {
        return { ok: false, error: `Invalid budget value for ${key}.` };
      }
      sanitizedBudgets[key] = Math.round(val * 100) / 100;
    }
    updates.budgets = sanitizedBudgets;
  }

  if (updates.currency === undefined && updates.budgets === undefined) {
    return { ok: false, error: 'Provide currency and/or budgets to update.' };
  }

  return { ok: true, data: updates };
}

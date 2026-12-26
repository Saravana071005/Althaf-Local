/**
 * Validates and normalizes Indian 10-digit mobile numbers.
 * Accepts formats such as:
 *   9876543210, 98765 43210, +91 9876543210, +919876543210, 98765-43210
 * Canonical stored format: 10 digits starting with 6, 7, 8, or 9.
 */
export function normalizeIndianMobile(rawInput, { allowEmpty = false } = {}) {
  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    if (allowEmpty) {
      return {
        valid: true,
        normalized: '',
        formatted: '',
        formattedWithCode: '',
        error: '',
      };
    }
    return {
      valid: false,
      normalized: '',
      error: 'Mobile number is required.',
    };
  }

  // Allow only digits, spaces, hyphens, and an optional leading +
  if (!/^[+\d\s-]+$/.test(raw)) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter digits only (optional +91 prefix, spaces, or hyphens).',
    };
  }

  const compact = raw.replace(/[\s-]+/g, '');
  let digits = compact;

  if (compact.startsWith('+')) {
    if (!compact.startsWith('+91')) {
      return {
        valid: false,
        normalized: '',
        error: 'Only Indian mobile numbers (+91) with 10 digits are accepted.',
      };
    }
    digits = compact.slice(3);
  }

  if (digits.includes('+')) {
    return {
      valid: false,
      normalized: '',
      error: 'Invalid + character in mobile number.',
    };
  }

  if (!/^\d{10}$/.test(digits)) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a valid 10-digit mobile number (e.g. 9876543210 or +91 98765 43210).',
    };
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      normalized: '',
      error: 'Indian mobile number must start with 6, 7, 8, or 9.',
    };
  }

  return {
    valid: true,
    normalized: digits,
    formatted: `${digits.slice(0, 5)} ${digits.slice(5)}`,
    formattedWithCode: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
    error: '',
  };
}

export function validateCustomerName(rawName, { allowEmpty = false, minLength = 2 } = {}) {
  const clean = String(rawName ?? '')
    .trim()
    .replace(/\s+/g, ' ');

  if (!clean) {
    if (allowEmpty) {
      return { valid: true, name: '', error: '' };
    }
    return { valid: false, name: '', error: 'Customer name is required.' };
  }
  if (clean.length < minLength) {
    return {
      valid: false,
      name: '',
      error: `Please enter at least ${minLength} character${minLength === 1 ? '' : 's'} for your name.`,
    };
  }
  if (clean.length > 80) {
    return { valid: false, name: '', error: 'Customer name cannot exceed 80 characters.' };
  }
  if (!/[a-zA-Z\u00C0-\u024F\u0900-\u0DFF]/.test(clean)) {
    return { valid: false, name: '', error: 'Please enter a valid customer name.' };
  }
  return { valid: true, name: clean, error: '' };
}

export function maskMobileNumber(normalizedMobile) {
  const digits = String(normalizedMobile || '').trim();
  if (digits.length < 4) return '';
  return `••••••${digits.slice(-4)}`;
}

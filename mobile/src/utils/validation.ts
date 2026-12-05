// Form checks. Each returns an error message, or null when the value is valid.
// The rules are the same as backend-api/utils/validation.js, so the app and server agree.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Indian mobile numbers: 10 digits starting 6–9, optionally with +91 / 91 / 0 in front.
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '');
  const match = digits.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
}

export const validateName = (v: string) => {
  const value = v.trim();
  if (!value) return 'Enter a name.';
  if (value.length < 2) return 'Name must be at least 2 characters.';
  if (value.length > 60) return 'Name must be 60 characters or fewer.';
  return null;
};

export const validateEmail = (v: string) => {
  if (!v.trim()) return 'Enter your email address.';
  return EMAIL_RE.test(v.trim()) ? null : 'Enter a valid email address.';
};

export const validatePassword = (v: string) => {
  if (!v) return 'Enter a password.';
  if (v.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'Use both letters and numbers.';
  return null;
};

export const validatePhone = (v: string) => {
  if (!v.trim()) return 'Enter a phone number.';
  return normalizePhone(v) ? null : 'Enter a valid 10-digit mobile number.';
};

export const validateRequired = (v: string, label: string) => (v.trim() ? null : `Enter ${label}.`);

// "+919820011223" -> "+91 98200 11223" for display. Other formats are shown unchanged.
export function formatPhone(phone: string): string {
  const match = phone.match(/^\+91(\d{5})(\d{5})$/);
  return match ? `+91 ${match[1]} ${match[2]}` : phone;
}

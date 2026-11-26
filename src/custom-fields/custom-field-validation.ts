import { BadRequestException } from '@nestjs/common';
import { CustomFieldType } from '@prisma/client';

export interface NormalizedOption {
  label: string;
  value: string;
}

export interface ValidatableField {
  name?: string;
  label?: string;
  type: CustomFieldType;
  options?: unknown;
  isRequired?: boolean;
}

const MAX_TEXT_LENGTH = 2_000;
const MAX_TEXTAREA_LENGTH = 20_000;
const MAX_OPTIONS = 100;
const MAX_URL_LENGTH = 2_048;
const MAX_EMAIL_LENGTH = 254;
const MAX_PHONE_LENGTH = 32;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[\d\s().-]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?$/;
const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

function fieldName(field: ValidatableField): string {
  return field.label ?? field.name ?? 'Custom field';
}

/** True when a stored/submitted value should be treated as absent. */
export function isMissingCustomFieldValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/**
 * Normalizes a custom-field option list to `{ label, value }` objects.
 * Select fields must declare at least one unique, non-empty option.
 */
export function normalizeCustomFieldOptions(
  type: CustomFieldType,
  raw: unknown,
  name: string,
): NormalizedOption[] {
  if (type !== CustomFieldType.SELECT && type !== CustomFieldType.MULTISELECT) return [];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new BadRequestException(`Field "${name}" must declare at least one option.`);
  }
  if (raw.length > MAX_OPTIONS) {
    throw new BadRequestException(`Field "${name}" cannot declare more than ${MAX_OPTIONS} options.`);
  }

  const normalized = raw.map((item) => {
    if (typeof item === 'string') {
      const value = item.trim();
      if (!value) throw new BadRequestException(`Field "${name}" contains an empty option.`);
      return { label: value, value };
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      const value = typeof record.value === 'string' ? record.value.trim() : '';
      const label = typeof record.label === 'string' ? record.label.trim() : value;
      if (!value) throw new BadRequestException(`Field "${name}" contains an option without a value.`);
      if (!label) throw new BadRequestException(`Field "${name}" contains an option without a label.`);
      return { label, value };
    }
    throw new BadRequestException(`Field "${name}" options must be strings or { label, value } objects.`);
  });

  const seen = new Set<string>();
  for (const option of normalized) {
    if (seen.has(option.value)) {
      throw new BadRequestException(`Field "${name}" contains the duplicate option "${option.value}".`);
    }
    seen.add(option.value);
  }
  return normalized;
}

function optionValues(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options
    .map((option) => {
      if (typeof option === 'string') return option;
      if (option && typeof option === 'object') {
        const value = (option as Record<string, unknown>).value;
        return typeof value === 'string' ? value : null;
      }
      return null;
    })
    .filter((value): value is string => Boolean(value));
}

function normalizeText(field: ValidatableField, raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a text value.`);
  }
  if (raw.length > maxLength) {
    throw new BadRequestException(`Field "${fieldName(field)}" cannot exceed ${maxLength} characters.`);
  }
  return raw.trim() === '' ? null : raw;
}

function normalizeNumber(field: ValidatableField, raw: unknown): number | null {
  if (typeof raw === 'string') {
    const value = raw.trim();
    if (!value) return null;
    if (!NUMBER_PATTERN.test(value)) {
      throw new BadRequestException(`Field "${fieldName(field)}" must be a valid number.`);
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new BadRequestException(`Field "${fieldName(field)}" must be a finite number.`);
    }
    return parsed;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a valid number.`);
  }
  return raw;
}

function normalizeBoolean(field: ValidatableField, raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new BadRequestException(`Field "${fieldName(field)}" must be true or false.`);
}

function normalizeDate(field: ValidatableField, raw: unknown): string | null {
  if (typeof raw !== 'string') {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a date (YYYY-MM-DD).`);
  }
  const value = raw.trim();
  if (!value) return null;
  if (!DATE_PATTERN.test(value)) {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a date in YYYY-MM-DD format.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a valid calendar date.`);
  }
  return value;
}

function normalizeDateTime(field: ValidatableField, raw: unknown): string | null {
  if (typeof raw !== 'string') {
    throw new BadRequestException(`Field "${fieldName(field)}" must be an ISO date-time string.`);
  }
  const value = raw.trim();
  if (!value) return null;
  if (!DATETIME_PATTERN.test(value)) {
    throw new BadRequestException(`Field "${fieldName(field)}" must be an ISO date-time string.`);
  }
  // Validate the calendar portion separately because Date rolls invalid days over.
  normalizeDate(field, value.slice(0, 10));
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Field "${fieldName(field)}" must be a valid date-time.`);
  }
  return parsed.toISOString();
}

/**
 * Validates one value against its field definition and returns the normalized
 * representation that should be persisted. Empty optional values become null.
 */
export function normalizeCustomFieldValue(field: ValidatableField, raw: unknown): unknown {
  const name = fieldName(field);
  if (isMissingCustomFieldValue(raw)) {
    if (field.isRequired) throw new BadRequestException(`Field "${name}" is required.`);
    return null;
  }

  switch (field.type) {
    case CustomFieldType.TEXT:
      return normalizeText(field, raw, MAX_TEXT_LENGTH);
    case CustomFieldType.TEXTAREA:
      return normalizeText(field, raw, MAX_TEXTAREA_LENGTH);
    case CustomFieldType.NUMBER:
      return normalizeNumber(field, raw);
    case CustomFieldType.DATE:
      return normalizeDate(field, raw);
    case CustomFieldType.DATETIME:
      return normalizeDateTime(field, raw);
    case CustomFieldType.BOOLEAN:
      return normalizeBoolean(field, raw);
    case CustomFieldType.SELECT: {
      if (typeof raw !== 'string') {
        throw new BadRequestException(`Field "${name}" must be one of its configured options.`);
      }
      const value = raw.trim();
      if (!optionValues(field.options).includes(value)) {
        throw new BadRequestException(`Field "${name}" must be one of its configured options.`);
      }
      return value;
    }
    case CustomFieldType.MULTISELECT: {
      if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string')) {
        throw new BadRequestException(`Field "${name}" must be a list of configured options.`);
      }
      const allowed = optionValues(field.options);
      const values = [...new Set(raw.map((item) => (item as string).trim()))].filter(Boolean);
      if (values.some((value) => !allowed.includes(value))) {
        throw new BadRequestException(`Field "${name}" contains an option that is not configured.`);
      }
      if (values.length === 0) {
        if (field.isRequired) throw new BadRequestException(`Field "${name}" is required.`);
        return null;
      }
      return values;
    }
    case CustomFieldType.EMAIL: {
      if (typeof raw !== 'string') {
        throw new BadRequestException(`Field "${name}" must be a valid email address.`);
      }
      const value = raw.trim();
      if (value.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(value)) {
        throw new BadRequestException(`Field "${name}" must be a valid email address.`);
      }
      return value;
    }
    case CustomFieldType.PHONE: {
      if (typeof raw !== 'string') {
        throw new BadRequestException(`Field "${name}" must be a valid phone number.`);
      }
      const value = raw.trim();
      const digits = value.replace(/\D/g, '');
      if (
        value.length > MAX_PHONE_LENGTH ||
        !PHONE_PATTERN.test(value) ||
        digits.length < 7 ||
        digits.length > 20
      ) {
        throw new BadRequestException(`Field "${name}" must be a valid phone number.`);
      }
      return value;
    }
    case CustomFieldType.URL: {
      if (typeof raw !== 'string') {
        throw new BadRequestException(`Field "${name}" must be a valid URL.`);
      }
      const value = raw.trim();
      if (value.length > MAX_URL_LENGTH) {
        throw new BadRequestException(`Field "${name}" must be a valid URL.`);
      }
      let parsed: URL;
      try {
        parsed = new URL(value);
      } catch {
        throw new BadRequestException(`Field "${name}" must be a valid URL.`);
      }
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new BadRequestException(`Field "${name}" must be an http(s) URL without credentials.`);
      }
      return parsed.toString();
    }
    default:
      throw new BadRequestException(`Field "${name}" has an unsupported type.`);
  }
}

/** Validates a default value at field-definition time (required-ness is not enforced for defaults). */
export function normalizeCustomFieldDefault(field: ValidatableField, raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  return normalizeCustomFieldValue({ ...field, isRequired: false }, raw);
}

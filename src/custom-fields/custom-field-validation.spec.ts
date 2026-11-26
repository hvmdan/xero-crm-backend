import { BadRequestException } from '@nestjs/common';
import { CustomFieldType } from '@prisma/client';
import {
  isMissingCustomFieldValue,
  normalizeCustomFieldDefault,
  normalizeCustomFieldOptions,
  normalizeCustomFieldValue,
} from './custom-field-validation';

const field = (type: CustomFieldType, options?: unknown, isRequired = false) => ({
  name: 'test_field',
  label: 'Test field',
  type,
  options,
  isRequired,
});

const options = ['A', 'B'];

describe('custom field value validation', () => {
  describe('empty values', () => {
    it.each([null, undefined, '', '   ', []])('treats %p as missing', (value) => {
      expect(isMissingCustomFieldValue(value)).toBe(true);
    });

    it.each([0, false, 'x', ['A']])('treats %p as present', (value) => {
      expect(isMissingCustomFieldValue(value)).toBe(false);
    });

    it('rejects a missing required value', () => {
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.TEXT, undefined, true), ''),
      ).toThrow(BadRequestException);
    });

    it('normalizes a missing optional value to null', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.TEXT), '   ')).toBeNull();
    });
  });

  describe('TEXT and TEXTAREA', () => {
    it('accepts text and rejects non-strings', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.TEXT), 'hello')).toBe('hello');
      expect(normalizeCustomFieldValue(field(CustomFieldType.TEXTAREA), 'multi\nline')).toBe(
        'multi\nline',
      );
      expect(() => normalizeCustomFieldValue(field(CustomFieldType.TEXT), 42)).toThrow(
        BadRequestException,
      );
    });

    it('enforces the text length limit', () => {
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.TEXT), 'x'.repeat(2_001)),
      ).toThrow(/cannot exceed/i);
    });
  });

  describe('NUMBER', () => {
    it('accepts finite numbers and numeric strings', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.NUMBER), 42.5)).toBe(42.5);
      expect(normalizeCustomFieldValue(field(CustomFieldType.NUMBER), '42.5')).toBe(42.5);
      expect(normalizeCustomFieldValue(field(CustomFieldType.NUMBER), '0')).toBe(0);
    });

    it.each(['abc', '1,5', Number.NaN, Number.POSITIVE_INFINITY, {}, true])(
      'rejects %p',
      (value) => {
        expect(() =>
          normalizeCustomFieldValue(field(CustomFieldType.NUMBER), value),
        ).toThrow(BadRequestException);
      },
    );
  });

  describe('DATE and DATETIME', () => {
    it('accepts valid calendar dates', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.DATE), '2024-02-29')).toBe(
        '2024-02-29',
      );
    });

    it.each(['2023-02-29', '2024-13-01', '2024-00-10', '01/02/2024', 20240101])(
      'rejects invalid date %p',
      (value) => {
        expect(() =>
          normalizeCustomFieldValue(field(CustomFieldType.DATE), value),
        ).toThrow(BadRequestException);
      },
    );

    it('normalizes valid date-times to ISO', () => {
      expect(
        normalizeCustomFieldValue(field(CustomFieldType.DATETIME), '2024-02-29T12:30:00Z'),
      ).toBe('2024-02-29T12:30:00.000Z');
    });

    it.each(['2024-02-29', 'not-a-date', '2024-02-30T00:00:00Z'])(
      'rejects invalid date-time %p',
      (value) => {
        expect(() =>
          normalizeCustomFieldValue(field(CustomFieldType.DATETIME), value),
        ).toThrow(BadRequestException);
      },
    );
  });

  describe('BOOLEAN', () => {
    it.each([
      [true, true],
      [false, false],
      ['true', true],
      ['false', false],
      ['1', true],
      ['0', false],
    ])('normalizes %p to %p', (value, expected) => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.BOOLEAN), value)).toBe(expected);
    });

    it.each(['yes', 1, {}])('rejects %p', (value) => {
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.BOOLEAN), value),
      ).toThrow(BadRequestException);
    });

    it('treats an empty array as missing', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.BOOLEAN), [])).toBeNull();
    });
  });

  describe('SELECT and MULTISELECT', () => {
    it('normalizes string and object options and rejects duplicates', () => {
      expect(
        normalizeCustomFieldOptions(CustomFieldType.SELECT, ['A', { label: 'Bee', value: 'B' }], 'F'),
      ).toEqual([
        { label: 'A', value: 'A' },
        { label: 'Bee', value: 'B' },
      ]);
      expect(() =>
        normalizeCustomFieldOptions(CustomFieldType.SELECT, ['A', 'A'], 'F'),
      ).toThrow(/duplicate/i);
    });

    it('requires options for select fields', () => {
      expect(() => normalizeCustomFieldOptions(CustomFieldType.SELECT, [], 'F')).toThrow(
        BadRequestException,
      );
      expect(() =>
        normalizeCustomFieldOptions(CustomFieldType.MULTISELECT, undefined, 'F'),
      ).toThrow(BadRequestException);
    });

    it('ignores options for non-select fields', () => {
      expect(normalizeCustomFieldOptions(CustomFieldType.TEXT, ['A'], 'F')).toEqual([]);
    });

    it('enforces configured options', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.SELECT, options), 'A')).toBe('A');
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.SELECT, options), 'C'),
      ).toThrow(BadRequestException);
      expect(
        normalizeCustomFieldValue(field(CustomFieldType.MULTISELECT, options), ['A', 'A', 'B']),
      ).toEqual(['A', 'B']);
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.MULTISELECT, options), ['A', 'C']),
      ).toThrow(BadRequestException);
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.MULTISELECT, options), 'A'),
      ).toThrow(BadRequestException);
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.MULTISELECT, options, true), []),
      ).toThrow(BadRequestException);
    });
  });

  describe('EMAIL, PHONE and URL', () => {
    it('validates email addresses', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.EMAIL), 'a@example.com')).toBe(
        'a@example.com',
      );
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.EMAIL), 'not-an-email'),
      ).toThrow(BadRequestException);
    });

    it('validates phone numbers', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.PHONE), '+1 (555) 123-4567')).toBe(
        '+1 (555) 123-4567',
      );
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.PHONE), '12345'),
      ).toThrow(BadRequestException);
      expect(() =>
        normalizeCustomFieldValue(field(CustomFieldType.PHONE), 'call-me-maybe'),
      ).toThrow(BadRequestException);
    });

    it('accepts http(s) URLs and rejects unsafe protocols or credentials', () => {
      expect(normalizeCustomFieldValue(field(CustomFieldType.URL), 'https://example.com/a')).toBe(
        'https://example.com/a',
      );
      for (const value of ['javascript:alert(1)', 'file:///etc/passwd', 'https://user:pass@example.com']) {
        expect(() =>
          normalizeCustomFieldValue(field(CustomFieldType.URL), value),
        ).toThrow(BadRequestException);
      }
    });
  });

  describe('default values', () => {
    it('validates defaults against the field definition', () => {
      expect(
        normalizeCustomFieldDefault(field(CustomFieldType.SELECT, options), 'B'),
      ).toBe('B');
      expect(() =>
        normalizeCustomFieldDefault(field(CustomFieldType.SELECT, options), 'C'),
      ).toThrow(BadRequestException);
      expect(normalizeCustomFieldDefault(field(CustomFieldType.NUMBER), null)).toBeNull();
    });
  });
});

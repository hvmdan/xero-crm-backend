import { parseAllowedOrigins } from './origins';

describe('parseAllowedOrigins', () => {
  it('trims and filters comma-separated origins', () => {
    expect(parseAllowedOrigins('https://a.example, https://b.example ,')).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });

  it('returns an empty list for an unset value', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins('   ')).toEqual([]);
  });

  it('preserves a single origin without a comma', () => {
    expect(parseAllowedOrigins('http://localhost:5173')).toEqual(['http://localhost:5173']);
  });
});

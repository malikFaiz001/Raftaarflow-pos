import { generateUUIDv4 } from '../src/utils/uuid';

describe('generateUUIDv4', () => {
  const UUID_V4_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it('generates a valid RFC 4122 version 4 UUID', () => {
    const id = generateUUIDv4();
    expect(typeof id).toBe('string');
    expect(id).toMatch(UUID_V4_REGEX);
  });

  it('sets version digit to 4 and variant to 8, 9, a, or b', () => {
    for (let i = 0; i < 20; i++) {
      const id = generateUUIDv4();
      const parts = id.split('-');
      expect(parts).toHaveLength(5);
      // 3rd group starts with '4'
      expect(parts[2].charAt(0)).toBe('4');
      // 4th group starts with 8, 9, a, or b
      expect(['8', '9', 'a', 'b', '8', '9', 'A', 'B']).toContain(
        parts[3].charAt(0).toLowerCase()
      );
    }
  });

  it('produces unique IDs across multiple invocations', () => {
    const set = new Set<string>();
    const count = 100;
    for (let i = 0; i < count; i++) {
      set.add(generateUUIDv4());
    }
    expect(set.size).toBe(count);
  });
});

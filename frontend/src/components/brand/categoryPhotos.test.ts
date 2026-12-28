import { describe, expect, it } from 'vitest';
import { categoryPhoto } from './categoryPhotos';

describe('categoryPhoto', () => {
  it('finds a photo by category name, case-insensitively', () => {
    expect(categoryPhoto('Books')).toBeTruthy();
    expect(categoryPhoto('books')).toBe(categoryPhoto('Books'));
  });
  it('returns undefined (pattern art) for an unknown or missing category instead of throwing', () => {
    expect(categoryPhoto('No Such Category')).toBeUndefined();
    expect(categoryPhoto(null)).toBeUndefined();
    expect(categoryPhoto(undefined)).toBeUndefined();
    expect(categoryPhoto('')).toBeUndefined();
  });
});

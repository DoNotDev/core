import { describe, it, expect } from 'vitest';

import { createSingleton } from '../singleton';

describe('createSingleton', () => {
  it('creates singleton from factory function', () => {
    let callCount = 0;
    const getInstance = createSingleton(() => {
      callCount++;
      return { value: 'test' };
    });

    const a = getInstance();
    const b = getInstance();

    expect(a).toBe(b);
    expect(callCount).toBe(1);
  });

  it('creates singleton from class constructor', () => {
    class MyService {
      value = 42;
    }

    const getInstance = createSingleton(MyService);

    const a = getInstance();
    const b = getInstance();

    expect(a).toBe(b);
    expect(a.value).toBe(42);
  });

  it('passes constructor args', () => {
    class MyService {
      constructor(public name: string) {}
    }

    const getInstance = createSingleton(MyService, 'test');

    expect(getInstance().name).toBe('test');
  });
});

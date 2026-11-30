import { describe, expect, it } from 'vitest';
import { renderGreeting } from '../src/renderer/greeting.js';

describe('renderGreeting (Bug C)', () => {
  it('never renders an uninterpolated {name}', () => {
    expect(renderGreeting('Welcome back, {name}', 'Mostafa')).toBe('Welcome back, Mostafa');
    expect(renderGreeting('Welcome back, {name}', 'Mostafa')).not.toContain('{name}');
  });

  it('falls back to plain "Welcome back" when no profile name', () => {
    expect(renderGreeting('Welcome back, {name}', '')).toBe('Welcome back');
    expect(renderGreeting('Welcome back, {name}', '   ')).toBe('Welcome back');
  });

  it('keeps user-edited greetings intact', () => {
    expect(renderGreeting('Good morning!', 'Mostafa')).toBe('Good morning!');
  });

  it('is case-insensitive on the token', () => {
    expect(renderGreeting('Hi {NAME}', 'Mostafa')).toBe('Hi Mostafa');
  });
});

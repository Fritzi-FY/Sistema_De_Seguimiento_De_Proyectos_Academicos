import { describe, it, expect } from 'vitest';
import { assertSafeLoadTarget } from '../../../../tests/load/k6/lib/guard.js';

describe('Guardas de seguridad para pruebas de carga k6', () => {
  it('permite orígenes locales loopback HTTP/HTTPS', () => {
    expect(() => assertSafeLoadTarget('https://127.0.0.1:8792', '')).not.toThrow();
    expect(() => assertSafeLoadTarget('http://localhost:8787', '')).not.toThrow();
  });

  it('rechaza orígenes Google OAuth y OpenRouter en todo caso', () => {
    expect(() => assertSafeLoadTarget('https://accounts.google.com', '1')).toThrow(/forbidden/i);
    expect(() => assertSafeLoadTarget('https://openrouter.ai', '1')).toThrow(/forbidden/i);
  });

  it('rechaza destinos remotos sin autorización explícita o sin HTTPS', () => {
    expect(() => assertSafeLoadTarget('https://staging.example.test', '')).toThrow(
      /IS488_ALLOW_LOAD_TARGET=1/,
    );
    expect(() => assertSafeLoadTarget('http://staging.example.test', '1')).toThrow(/HTTPS/i);
    expect(() => assertSafeLoadTarget('https://staging.example.test', '1')).not.toThrow();
  });
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { AuthModal } from '../frontend/src/forms';

describe('password recovery entry', () => {
  const authenticate = async () => '';
  it('opens password update rather than sign-in for a verified recovery session', () => {
    const html = renderToStaticMarkup(React.createElement(AuthModal, { recovery: true, close() {}, authenticate }));
    expect(html).toContain('Choose a new password');
    expect(html).toContain('Confirm new password');
    expect(html).toContain('Update password');
    expect(html).not.toContain('type="email"');
    expect(html.match(/autoComplete="new-password"/g)).toHaveLength(2);
  });
  it('keeps ordinary sign-in separate from password changes', () => {
    const html = renderToStaticMarkup(React.createElement(AuthModal, { close() {}, authenticate }));
    expect(html).toContain('Welcome to SmartSpend');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).not.toContain('Confirm new password');
  });
});

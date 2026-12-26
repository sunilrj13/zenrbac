import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ZenEngine } from '../dist/index.mjs';
import { ZenRBACService, createZenRouteGuard } from '../dist/angular.mjs';

test('ZenRBACService - evaluates permissions properly', () => {
  const service = new ZenRBACService();

  // Initially without engine -> DENY
  assert.equal(service.can('read', 'invoice'), false);
  assert.equal(service.cannot('read', 'invoice'), true);

  // Set rules
  service.setRules([
    { action: 'read', resource: 'invoice', effect: 'ALLOW' },
    { action: 'delete', resource: 'invoice', effect: 'DENY' },
  ]);

  assert.equal(service.can('read', 'invoice'), true);
  assert.equal(service.cannot('read', 'invoice'), false);
  assert.equal(service.can('delete', 'invoice'), false);

  const audit = service.explain('read', 'invoice');
  assert.equal(audit.allowed, true);
  assert.equal(audit.decision, 'EXPLICIT_ALLOW');
});

test('ZenRBACService - initialize with ZenEngine instance', () => {
  const engine = new ZenEngine(['document:sign']);
  const service = new ZenRBACService(engine);

  assert.equal(service.can('sign', 'document'), true);
  assert.equal(service.can('delete', 'document'), false);
});

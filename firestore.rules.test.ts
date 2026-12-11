import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesContent = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

describe('Firestore Security Rules & Blueprint Invariants', () => {
  it('enforces rules_version 2 and default-deny safety net', () => {
    expect(rulesContent).toContain("rules_version = '2';");
    expect(rulesContent).toContain('match /{document=**}');
    expect(rulesContent).toContain('allow read, write: if false;');
  });

  it('requires email_verified == true and validates path IDs', () => {
    expect(rulesContent).toContain('request.auth.token.email_verified == true');
    expect(rulesContent).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rulesContent).toContain('isValidId(userId)');
  });

  it('prevents privilege escalation and subscription tampering by non-admins', () => {
    expect(rulesContent).toContain("incoming().role == 'user'");
    expect(rulesContent).toContain("incoming().planTier == 'free'");
    expect(rulesContent).toContain('incoming().role == existing().role');
    expect(rulesContent).toContain('incoming().planTier == existing().planTier');
    expect(rulesContent).toContain('incoming().subscriptionStatus == existing().subscriptionStatus');
  });

  it('enforces strict key allowlists and server timestamps on every entity', () => {
    expect(rulesContent).toContain('incoming().createdAt == request.time');
    expect(rulesContent).toContain('incoming().updatedAt == request.time');
    expect(rulesContent).toContain('affectedKeys().hasOnly(');
    expect(rulesContent).toContain('data.keys().hasOnly(');
  });

  it('protects every collection declared in firebase-blueprint.json', () => {
    const collectionPaths = Object.keys(blueprint.firestore);
    expect(collectionPaths.length).toBeGreaterThanOrEqual(10);
    for (const p of collectionPaths) {
      const segment = p.split('/').filter(Boolean).pop() ?? '';
      const collectionName = p.split('/').filter((s) => !s.startsWith('{') && s.length > 0).pop()!;
      expect(rulesContent).toContain(collectionName);
      expect(segment.length).toBeGreaterThan(0);
    }
  });

  it('enforces owner-scoped list queries (never blanket allow list: if isSignedIn())', () => {
    expect(rulesContent).not.toMatch(/allow list:\s*if\s*isSignedIn\(\)\s*;/);
    expect(rulesContent).toContain('resource.data.ownerId == request.auth.uid');
    expect(rulesContent).toContain('resource.data.userId == request.auth.uid');
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const FE_DIR = path.join(ROOT, 'src/modules/frontend');

test('PWA Manifest & Icons are valid for Mobile Patrol installation', () => {
  const manifestPath = path.join(FE_DIR, 'public/manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'manifest.webmanifest must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.start_url.includes('patrol'));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  assert.ok(fs.existsSync(path.join(FE_DIR, 'public/icon.svg')));
});

test('ADR-006 Mobile Camera Capture & MinIO Hostname Isolation rules enforced', () => {
  const patrolCode = fs.readFileSync(
    path.join(FE_DIR, 'src/components/MobilePatrolPwaView.tsx'),
    'utf8'
  );

  // Bắt buộc dùng native HTML file capture="environment" cho cả 2 luồng chụp biển số & đóng sự cố
  const captureMatches = patrolCode.match(/capture="environment"/g) || [];
  assert.ok(
    captureMatches.length >= 2,
    `Expected >= 2 capture="environment" inputs in MobilePatrolPwaView, found ${captureMatches.length}`
  );
  assert.ok(patrolCode.includes('accept="image/*"'));

  // Không file nào trong src/modules/frontend/src chứa cứng http://minio:9000
  const walkFiles = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkFiles(full));
      else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  for (const file of walkFiles(path.join(FE_DIR, 'src'))) {
    const txt = fs.readFileSync(file, 'utf8');
    assert.ok(!txt.includes('http://minio:9000'), `Forbidden hardcoded minio:9000 in ${file}`);
  }
});

test('Socket.IO client & Main Dashboard subscribe to all 3 rooms and 7 events in contract', () => {
  const wsContract = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src/contracts/ws/socket-events.schema.json'), 'utf8')
  );
  const socketClientCode = fs.readFileSync(
    path.join(FE_DIR, 'src/lib/socket-client.ts'),
    'utf8'
  );
  const pageCode = fs.readFileSync(path.join(FE_DIR, 'src/app/page.tsx'), 'utf8');

  assert.ok(socketClientCode.includes('room:subscribe'));
  for (const eventName of Object.keys(wsContract.serverToClientEvents)) {
    assert.ok(
      socketClientCode.includes(`'${eventName}'`),
      `Missing Socket.IO listener for contract event '${eventName}'`
    );
  }

  assert.ok(pageCode.includes('gate:${c.id}'));
  assert.ok(pageCode.includes('zone:${z.id}'));
  assert.ok(pageCode.includes("'ops:alerts'"));
});

test('Modern Web UI primitives & Next.js production build output verified', () => {
  const dialogCode = fs.readFileSync(
    path.join(FE_DIR, 'src/components/ModalDialog.tsx'),
    'utf8'
  );
  const cssCode = fs.readFileSync(path.join(FE_DIR, 'src/app/globals.css'), 'utf8');

  assert.ok(dialogCode.includes('showModal()'));
  assert.ok(dialogCode.includes("closedby: 'any'"));
  assert.ok(!dialogCode.includes('aria-modal'));
  assert.ok(cssCode.includes('dialog:modal'));
  assert.ok(cssCode.includes('overscroll-behavior: contain'));
  assert.ok(cssCode.includes('@container (width < 640px)'));
  assert.ok(cssCode.includes('safe-area-inset-bottom'));

  const nextDir = path.join(FE_DIR, '.next');
  assert.ok(fs.existsSync(nextDir), 'Next.js .next output directory must exist');

  // Kiểm chứng Auth Gate bắt buộc đăng nhập và bảng phân quyền 3 vai trò
  const pageCode = fs.readFileSync(path.join(FE_DIR, 'src/app/page.tsx'), 'utf8');
  assert.ok(pageCode.includes('if (!token || !user)'), 'Must enforce mandatory Login Gate when unauthenticated');
  assert.ok(pageCode.includes("GUARD: ['patrol', 'map']"), 'GUARD role must be restricted to patrol and read-only map');
});

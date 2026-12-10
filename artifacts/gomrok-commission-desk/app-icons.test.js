import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('iPhone and installable app icons use valid PNG assets', async () => {
  const [index, login, manifestText] = await Promise.all([
    readFile(new URL('./index.html', import.meta.url), 'utf8'),
    readFile(new URL('./login.html', import.meta.url), 'utf8'),
    readFile(new URL('./public/manifest.json', import.meta.url), 'utf8'),
  ]);
  const manifest = JSON.parse(manifestText);

  for (const html of [index, login]) {
    assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\.\/apple-touch-icon\.png"/);
  }
  for (const [file, size] of [
    ['./public/apple-touch-icon.png', 180],
    ['./public/icon-192.png', 192],
    ['./public/icon-512.png', 512],
  ]) {
    const asset = await readFile(new URL(file, import.meta.url));
    assert.deepEqual(asset.subarray(0, 8), pngSignature, `${file} is a PNG`);
    assert.equal(asset.readUInt32BE(16), size, `${file} has the expected width`);
    assert.equal(asset.readUInt32BE(20), size, `${file} has the expected height`);
  }
  assert.ok(manifest.icons.some((icon) =>
    icon.src === './icon-192.png' && icon.sizes === '192x192' && icon.type === 'image/png'));
  assert.ok(manifest.icons.some((icon) =>
    icon.src === './icon-512.png' && icon.sizes === '512x512' && icon.type === 'image/png'));
});

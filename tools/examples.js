#!/usr/bin/env node
// Writes types/*/examples/*.json: each a command and the device's answers to
// it, as the gateway would hand them back, made here with a made-up local key
// (never a real device's). Run it after changing what an example says, then
// `pulzr-codec test types/<type> tuya=.`.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '..');

const ID = 'bf0123456789abcdefxyzw', KEY = '0123456789abcdef';
const LOGIN = { address: '192.168.64.20', name: 'Bench Plug', credentials: { username: ID, password: KEY } };

const u32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

// A frame as a 3.3 device answers: return code 0, then the payload sealed
// with the local key (none for a bare acknowledgement).
function answer(cmd, payload) {
  let body = [0, 0, 0, 0];
  if (payload !== undefined) {
    const c = crypto.createCipheriv('aes-128-ecb', Buffer.from(KEY), null);
    const plain = typeof payload === 'string' ? payload : JSON.stringify(payload);
    body = body.concat([...Buffer.concat([c.update(plain), c.final()])]);
  }
  const head = [0, 0, 0x55, 0xaa, ...u32(1), ...u32(cmd), ...u32(body.length + 8), ...body];
  const frame = [...head, ...u32(zlib.crc32(Buffer.from(head)) >>> 0), 0, 0, 0xaa, 0x55];
  return { ok: true, b64: Buffer.from(frame).toString('base64') };
}
const dps = (points) => answer(10, { devId: ID, dps: points });
const ack = () => answer(7);

function write(type, name, ex) {
  const dir = path.join(ROOT, 'types', type, 'examples');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(ex, null, 2) + '\n');
}
const ip = (command, extra) => ({ ip: Object.assign({ command, params: {}, device: LOGIN }, extra) });
const done = (data, rest) => Object.assign({ data: { status: 'done', data } }, rest);

write('plug', 'status-asks-the-plug', {
  input: ip('plug.status'),
  expect: { data: { status: 'pending', intents: [{ op: 'ip.tcp', port: 6668, label: 'query' }] } },
});
write('plug', 'status-reads-power', {
  input: ip('plug.status', { results: [dps({ 1: true, 18: 540, 19: 123, 20: 2301 })] }),
  expect: done({ on: true, powerW: 12.3, voltageV: 230.1, currentA: 0.54 }),
});
write('plug', 'switch-on', {
  input: ip('switch.on', { results: [ack(), dps({ 1: true })] }),
  expect: done({ on: true }),
});
write('plug', 'device22-is-remembered', {
  input: ip('plug.status', { results: [answer(10, 'data unvalid'), dps({ 1: false, 19: 0 })] }),
  expect: done({ on: false, powerW: 0 }, { memo: { device22: true } }),
});
write('plug', 'no-login', {
  input: ip('plug.status', { device: { address: '192.168.64.20', name: 'Bench Plug' } }),
  expect: { data: { status: 'failed', reason: 'error' } },
});
write('plug', 'signin-asks-for-the-qr', {
  input: ip('tuya.signin', { params: { userCode: 'AbCd1234' } }),
  expect: { data: { status: 'pending', intents: [{ op: 'cloud.https', method: 'POST', label: 'QR' }] } },
});
write('plug', 'unknown-command', {
  input: ip('fan.speed'),
  expect: { data: { status: 'failed', reason: 'unknown' } },
});

write('light', 'status-v2', {
  input: ip('light.status', { results: [dps({ 20: true, 21: 'white', 22: 1000, 23: 500 })] }),
  expect: done({ on: true, mode: 'white', brightness: 100, temperature: 50 }, { memo: { numbering: 'v2' } }),
});
write('light', 'brightness-known-numbering', {
  input: ip('light.brightness', { params: { percent: 50 }, memo: { numbering: 'v2' },
    results: [ack(), dps({ 20: true, 21: 'white', 22: 505 })] }),
  expect: done({ on: true, brightness: 50 }),
});
write('light', 'brightness-learns-v1', {
  input: ip('light.brightness', { params: { percent: 50 },
    results: [dps({ 1: true, 2: 'white', 3: 255 }), ack(), dps({ 1: true, 2: 'white', 3: 140 })] }),
  expect: done({ on: true, brightness: 50 }, { memo: { numbering: 'v1' } }),
});
write('light', 'colour', {
  input: ip('light.colour', { params: { hue: 120, saturation: 100 }, memo: { numbering: 'v2' },
    results: [ack(), dps({ 20: true, 21: 'colour', 24: '007803e803e8' })] }),
  expect: done({ on: true, mode: 'colour', hue: 120, saturation: 100 }),
});
write('light', 'colour-refused-on-v1', {
  input: ip('light.colour', { params: { hue: 120, saturation: 100 }, memo: { numbering: 'v1' } }),
  expect: { data: { status: 'failed', reason: 'invalid' } },
});
write('light', 'brightness-out-of-range', {
  input: ip('light.brightness', { params: { percent: 150 }, memo: { numbering: 'v2' } }),
  expect: { data: { status: 'failed', reason: 'invalid' } },
});
console.log('examples written');

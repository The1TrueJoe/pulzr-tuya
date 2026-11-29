// Tuya's local protocol 3.3: TCP 6668, AES-128-ECB with the device's local
// key, CRC-32. Each exchange is one `ip.tcp` request the gateway makes against
// the device's address: one connection, one frame sent, read until a frame's
// 0000AA55 trailer.
//
// 3.4 and 3.5 negotiate a session key inside one connection (the device's
// nonce, an HMAC back, then the command), which a one-shot `ip.tcp` cannot.
// A device on those versions is refused with that said, not guessed at.

var run = require('tuya/run');
var fail = run.fail;

var PORT = 6668;
var CONTROL = 7, DP_QUERY = 10, CONTROL_NEW = 13;

function arr(u8) { return Array.prototype.slice.call(u8); }
function utf8(s) { return arr(pulzr.utf8.encode(s)); }
function text(bytes) { return pulzr.utf8.decode(bytes); }
function u32(n) { return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]; }
function rd32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function crc32(bytes) { return pulzr.crc('CRC-32', bytes); }

// AES-128-ECB with PKCS#7. decrypt is null when the bytes do not open with
// this key.
function ecb(key) { return { alg: 'aes', mode: 'ecb', key: key }; }
function encrypt(key, data) { return arr(pulzr.encrypt(ecb(key), data)); }
function decrypt(key, data) {
  try { return arr(pulzr.decrypt(ecb(key), data)); } catch (e) { return null; }
}

var VERSION = utf8('3.3').concat([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
var TRAILER = [0, 0, 0xaa, 0x55];

function frame(key, cmd, body) {
  var data = encrypt(key, utf8(JSON.stringify(body)));
  // 3.3 puts its version ahead of a command that changes something.
  if (cmd !== DP_QUERY) data = VERSION.concat(data);
  var head = [0, 0, 0x55, 0xaa].concat(u32(1), u32(cmd), u32(data.length + 8), data);
  return head.concat(u32(crc32(head)), TRAILER);
}

// Every whole frame the device sent: {cmd, code, json}, or `text` for a
// payload that is not JSON.
function frames(key, bytes) {
  var out = [];
  for (var o = 0; o + 24 <= bytes.length;) {
    if (rd32(bytes, o) !== 0x55aa) { o++; continue; }
    var cmd = rd32(bytes, o + 8), len = rd32(bytes, o + 12), end = o + 16 + len;
    if (len < 8 || end > bytes.length) break;
    if (crc32(bytes.slice(o, end - 8)) !== rd32(bytes, end - 8)) fail('error', 'the device sent a damaged frame');
    var p = bytes.slice(o + 16, end - 8), code = null;
    if (p.length >= 4 && (rd32(p, 0) & 0xffffff00) === 0) { code = rd32(p, 0); p = p.slice(4); }
    if (p.length >= 15 && text(p.slice(0, 3)) === '3.3') p = p.slice(15);
    var f = { cmd: cmd, code: code, json: null };
    if (p.length) {
      var plain = decrypt(key, p);
      // A refusal may say why in plain text.
      if (plain === null && code) plain = p;
      if (plain === null) {
        fail('error', "the device's answer does not open with this local key: set the right one on the device's " +
          'Settings, Device Login (Password)');
      }
      var s = text(plain);
      try { f.json = JSON.parse(s); } catch (e) { f.text = s; }
    }
    out.push(f);
    o = end;
  }
  return out;
}

// The device's login as Pulzr holds it: Username its Tuya device id,
// Password its 16-character local key.
function login(ip) {
  var c = (ip.device || {}).credentials || {};
  var id = String(c.username || '').trim(), key = String(c.password || '');
  if (!/^[A-Za-z0-9]{10,32}$/.test(id) || key.length !== 16) {
    fail('error', 'Pulzr holds no Tuya login for this device: run Sign In With Smart Life, or set its ' +
      'Settings, Device Login (Username its Tuya device id, Password its 16-character local key)');
  }
  return { id: id, key: utf8(key) };
}

// One frame to the device on its own connection, and the frames it answered.
function exchange(steps, c, label, cmd, body, wait) {
  var r = steps.ask({
    op: 'ip.tcp', label: label, port: PORT, send_b64: pulzr.base64.encode(frame(c.key, cmd, body)),
    // A plain query is answered by one frame; a device22 one may come as two.
    until_b64: wait ? undefined : pulzr.base64.encode(TRAILER), timeout_ms: wait ? 2500 : 5000, max_bytes: 4096,
  }, 'the device');
  var got = frames(c.key, arr(pulzr.base64.decode(r.b64 || '')));
  if (!got.length) {
    fail('error', 'the device closed the connection without answering: usually a wrong device id (Username) or ' +
      'local key, or a device on protocol 3.4/3.5');
  }
  got.forEach(function (f) {
    if (f.code) fail('error', 'the device refused ' + label + ' (code ' + f.code + ')' + (f.text ? ': ' + f.text : ''));
  });
  return got;
}

function now() { return String(Math.floor(Date.now() / 1000)); }

// The device's data points. A device whose firmware answers a plain query
// "data unvalid" (tinytuya's device22) is asked with CONTROL_NEW naming
// `points`; the codec remembers which kind it is in the device's memo.
function query(steps, c, points) {
  var device22 = steps.known('device22'), got;
  if (!device22) {
    got = exchange(steps, c, 'query', DP_QUERY, { gwId: c.id, devId: c.id, uid: c.id, t: now() });
    if (got.some(function (f) { return /data unvalid/.test(f.text || ''); })) steps.learned.device22 = device22 = true;
  }
  if (device22) {
    var dps = {};
    points.forEach(function (k) { dps[k] = null; });
    got = exchange(steps, c, 'query', CONTROL_NEW, { devId: c.id, uid: c.id, t: now(), dps: dps }, true);
  }
  var out = {};
  got.forEach(function (f) {
    var d = f.json && (f.json.dps || (f.json.data && f.json.data.dps));
    if (d) Object.keys(d).forEach(function (k) { out[k] = d[k]; });
  });
  return out;
}

// Sets data points: {'1': true}.
function control(steps, c, label, dps) {
  return exchange(steps, c, label, CONTROL, { devId: c.id, uid: c.id, t: now(), dps: dps });
}

module.exports = { PORT: PORT, login: login, query: query, control: control, frame: frame, frames: frames,
  CONTROL: CONTROL, DP_QUERY: DP_QUERY, CONTROL_NEW: CONTROL_NEW };

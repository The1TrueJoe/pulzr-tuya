// A device's local key from its owner's Smart Life account: the owner's User
// Code, a QR they scan with the app, then the account's devices, as Tuya's
// device-sharing SDK (Home Assistant's Tuya integration, its client id) signs
// in. Each is a `cloud.https` request Pulzr makes, only to the hosts the
// package's device.json lists in cloud.hosts. The device of this one's name
// becomes its login (Username its Tuya id, Password its local key), which
// Pulzr keeps sealed; nothing shows the key.

var run = require('tuya/run');
var fail = run.fail, Stop = run.Stop;

function arr(u8) { return Array.prototype.slice.call(u8); }
function utf8(s) { return arr(pulzr.utf8.encode(s)); }
function b64(bytes) { return pulzr.base64.encode(bytes); }

function hexOf(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}

// AES-GCM with a 12-byte nonce, the tag after the ciphertext: Tuya seals each
// request and answer with it. null when an answer does not open.
function gcm(key, nonce, data, decrypt) {
  var c = { alg: 'aes', mode: 'gcm', key: key, iv: nonce };
  if (!decrypt) return pulzr.encrypt(c, data);
  try { return pulzr.decrypt(c, data); } catch (e) { return null; }
}

// Home Assistant's client for this sign-in (its tuya/const.py), and Tuya's
// host for the QR itself; the account's own region answers the rest.
var CLIENT_ID = 'HA_3y9q4ak7g4ephrvke', SCHEMA = 'haauthorize', QR_HOST = 'https://apigw.iotbing.com';
var POLL_MS = 3000, POLLS = 80;
var NONCE_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';

// The hosts a package using this module lists in device.json cloud.hosts.
var HOSTS = ['apigw.iotbing.com', '*.iotbing.com', '*.tuyaus.com', '*.tuyaeu.com', '*.tuyacn.com', '*.tuyain.com'];

function json(r, what) {
  try { return JSON.parse(r.body); } catch (e) { fail('error', 'Smart Life answered ' + what + ' with something unreadable'); }
}

// One signed, sealed request to the account's region. Its id is derived from
// the sign-in and its place in it, not drawn at random: the answer opens only
// with the key that id makes, and the command replays every step on each call.
function cloud(steps, session, path, params, what) {
  var seed = pulzr.md5(utf8(session.token + ':' + steps.i)), h = hexOf(seed);
  var rid = h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  var hashKey = hexOf(pulzr.md5(utf8(rid + session.refresh)));
  var secret = utf8(hexOf(pulzr.hmac('sha256', utf8(rid), utf8(hashKey))).slice(0, 16));
  var query = '';
  if (params) {
    var nonce = [];
    for (var i = 0; i < 12; i++) nonce.push(NONCE_CHARS.charCodeAt(seed[i] % NONCE_CHARS.length));
    query = b64(nonce) + b64(gcm(secret, nonce, utf8(JSON.stringify(params)), false));
  }
  var headers = { 'X-appKey': CLIENT_ID, 'X-requestId': rid, 'X-sid': '', 'X-time': String(Date.now()),
    'X-token': session.access };
  var sign = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token']
    .filter(function (k) { return headers[k] !== ''; })
    .map(function (k) { return k + '=' + headers[k]; }).join('||') + query;
  headers['X-sign'] = hexOf(pulzr.hmac('sha256', utf8(hashKey), utf8(sign)));
  var r = steps.ask({ op: 'cloud.https', label: what, method: 'GET', headers: headers,
    url: session.endpoint + path + (params ? '?encdata=' + encodeURIComponent(query) : '') }, 'Smart Life');
  var body = json(r, what);
  if (!body.success) fail('error', 'Smart Life refused ' + what + ': ' + (body.msg || body.code || r.status));
  if (!body.result) return null;
  var sealed = pulzr.base64.decode(String(body.result));
  var plain = gcm(secret, sealed.subarray(0, 12), sealed.subarray(12), true);
  if (plain === null) fail('error', "Smart Life's answer to " + what + ' did not open');
  return JSON.parse(pulzr.utf8.decode(plain));
}

// The setup command: {userCode} in, the device it took out, and its login.
function signIn(steps, ip) {
  var code = String(ip.params.userCode || '').trim();
  if (!/^[A-Za-z0-9]{4,40}$/.test(code)) {
    throw new Stop({ status: 'failed', reason: 'invalid',
      error: 'User Code: in the Smart Life app, Me, Settings, Account and Security, User Code' });
  }
  var q = 'clientid=' + CLIENT_ID + '&usercode=' + encodeURIComponent(code);
  var start = json(steps.ask({ op: 'cloud.https', label: 'QR', method: 'POST',
    url: QR_HOST + '/v1.0/m/life/home-assistant/qrcode/tokens?' + q + '&schema=' + SCHEMA }, 'Smart Life'), 'the QR');
  if (!start.success) fail('error', 'Smart Life refused the User Code: ' + (start.msg || start.code));
  var token = start.result.qrcode, info = null;
  steps.show = { qr: 'tuyaSmart--qrLogin?token=' + token,
    text: 'Scan with the Smart Life app (+, Scan), then confirm on the phone' };
  for (var n = 0; n < POLLS && !info; n++) {
    var r = json(steps.ask({ op: 'cloud.https', label: 'sign-in', method: 'GET', after_ms: POLL_MS,
      url: QR_HOST + '/v1.0/m/life/home-assistant/qrcode/tokens/' + token + '?' + q }, 'Smart Life'), 'the sign-in');
    if (r.success) info = r.result;
  }
  steps.show = null;
  if (!info) fail('error', 'Not confirmed in the Smart Life app in time. Check the User Code and sign in again.');
  var session = { token: token, endpoint: info.endpoint, access: info.access_token, refresh: info.refresh_token };
  var found = [];
  (cloud(steps, session, '/v1.0/m/life/users/homes', null, 'the homes') || []).forEach(function (home) {
    (cloud(steps, session, '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) }, 'the devices') || [])
      .forEach(function (d) {
        if (typeof d.local_key === 'string' && d.local_key.length === 16) found.push(d);
      });
  });
  var want = String((ip.device || {}).name || '').trim().toLowerCase();
  var same = found.filter(function (d) { return d.id === want || String(d.name || '').trim().toLowerCase() === want; });
  var d = same.length === 1 ? same[0] : found.length === 1 ? found[0] : null;
  if (!d) {
    throw new Stop({ status: 'failed', reason: 'invalid', error: (found.length
      ? 'No device in that Smart Life account is named ' + JSON.stringify((ip.device || {}).name || '') +
        '. Rename this device to its name in Smart Life (one of: ' +
        found.map(function (x) { return x.name; }).join(', ') + ') and sign in again'
      : 'That Smart Life account has no device with a local key') });
  }
  steps.login = { username: d.id, password: d.local_key };
  return { device: { id: d.id, name: d.name, product: d.product_name || '' } };
}

module.exports = { signIn: signIn, HOSTS: HOSTS, COMMAND: 'tuya.signin' };

// The codecs under Node, for working on this library without Pulzr's runtime:
// a `pulzr` global with the runtime's calls (Node's crypto underneath), and
// `require` loading this repository's modules as the bundle does. Pulzr's own
// runtime is the authority: `pulzr-codec test types/plug tuya=.` runs the same
// examples there.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'pulzr-library.json'), 'utf8'));

const u8 = (b) => new Uint8Array(Buffer.from(b));
const buf = (b) => Buffer.from(b instanceof Uint8Array ? b : Uint8Array.from(b));

function cipher(c, data, decrypt) {
  const key = buf(c.key);
  if (c.mode === 'gcm') {
    const iv = buf(c.iv), d = buf(data);
    if (decrypt) {
      const dec = crypto.createDecipheriv(`aes-${key.length * 8}-gcm`, key, iv);
      dec.setAuthTag(d.subarray(d.length - 16));
      if (c.aad) dec.setAAD(buf(c.aad));
      return u8(Buffer.concat([dec.update(d.subarray(0, d.length - 16)), dec.final()]));
    }
    const enc = crypto.createCipheriv(`aes-${key.length * 8}-gcm`, key, iv);
    if (c.aad) enc.setAAD(buf(c.aad));
    return u8(Buffer.concat([enc.update(d), enc.final(), enc.getAuthTag()]));
  }
  const name = `aes-${key.length * 8}-${c.mode}`;
  const f = decrypt ? crypto.createDecipheriv(name, key, c.mode === 'ecb' ? null : buf(c.iv))
                    : crypto.createCipheriv(name, key, c.mode === 'ecb' ? null : buf(c.iv));
  return u8(Buffer.concat([f.update(buf(data)), f.final()]));
}

const pulzr = {
  md5: (b) => u8(crypto.createHash('md5').update(buf(b)).digest()),
  sha1: (b) => u8(crypto.createHash('sha1').update(buf(b)).digest()),
  sha256: (b) => u8(crypto.createHash('sha256').update(buf(b)).digest()),
  hmac: (alg, key, b) => u8(crypto.createHmac(alg, buf(key)).update(buf(b)).digest()),
  encrypt: (c, b) => cipher(c, b, false),
  decrypt: (c, b) => cipher(c, b, true),
  crc: (name, b) => { if (name !== 'CRC-32') throw new Error('harness: ' + name); return zlib.crc32(buf(b)) >>> 0; },
  base64: { encode: (b) => buf(b).toString('base64'), decode: (s) => u8(Buffer.from(s, 'base64')) },
  utf8: { encode: (s) => u8(Buffer.from(s, 'utf8')), decode: (b) => buf(b).toString('utf8') },
};

// A package's codec in a fresh context, its require()s served from lib/.
function load(typeDir) {
  const ctx = vm.createContext({ pulzr, Date, JSON, Math, Object, Array, String, Number, Error });
  const loaded = {};
  ctx.require = function (id) {
    if (loaded[id]) return loaded[id].exports;
    const [lib, mod] = id.split('/');
    if (lib !== manifest.name || !manifest.modules[mod]) throw new Error('No library module ' + id + ' in this codec');
    const module = loaded[id] = { exports: {} };
    const src = fs.readFileSync(path.join(ROOT, manifest.modules[mod]), 'utf8');
    vm.runInContext(`(function (module, exports, require) {\n${src}\n})`, ctx)(module, module.exports, ctx.require);
    return module.exports;
  };
  vm.runInContext(fs.readFileSync(path.join(typeDir, 'decoder.js'), 'utf8'), ctx);
  return ctx;
}

module.exports = { pulzr, load, ROOT };

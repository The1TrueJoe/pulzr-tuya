// A Tuya light (bulb, strip, downlight): on and off, brightness, white
// temperature and colour. Two numberings are in the field, and the answer to
// a query says which a light uses:
//
//   v2 (most since 2019): 20 on, 21 mode, 22 brightness 10-1000,
//      23 temperature 0-1000, 24 colour as hex HHHHSSSSVVVV (h 0-360, s and
//      v 0-1000).
//   v1: 1 on, 2 mode, 3 brightness 25-255, 4 temperature 0-255, 5 colour as
//      hex RRGGBB0HHHSSVV.
//
// Percentages in and out; `dps` in every answer carries the raw points.

var local = require('tuya/local');
var fail = require('tuya/run').fail;

var V2 = { on: '20', mode: '21', bright: '22', temp: '23', colour: '24', min: 10, max: 1000, tmax: 1000 };
var V1 = { on: '1', mode: '2', bright: '3', temp: '4', colour: '5', min: 25, max: 255, tmax: 255 };
var POINTS = ['20', '21', '22', '23', '24', '1', '2', '3', '4', '5'];

function hex(n, width) { var s = Math.round(n).toString(16); while (s.length < width) s = '0' + s; return s; }
function pct(v, min, max) { return Math.round(((v - min) / (max - min)) * 100); }
function raw(p, min, max) { return Math.round(min + (Math.max(0, Math.min(100, p)) / 100) * (max - min)); }

function scheme(points) {
  if (V2.on in points) return V2;
  if (V1.on in points) return V1;
  fail('error', 'the light did not say whether it is on: ' + JSON.stringify(points));
}

function status(points) {
  var s = scheme(points);
  var out = { on: points[s.on] === true, mode: points[s.mode] };
  if (typeof points[s.bright] === 'number') out.brightness = pct(points[s.bright], s.min, s.max);
  if (typeof points[s.temp] === 'number') out.temperature = pct(points[s.temp], 0, s.tmax);
  var c = points[s.colour];
  if (typeof c === 'string' && s === V2 && c.length === 12) {
    out.hue = parseInt(c.slice(0, 4), 16);
    out.saturation = Math.round(parseInt(c.slice(4, 8), 16) / 10);
  }
  out.dps = points;
  return out;
}

// The light's points; remembers its numbering in the device's memo, so a
// change needs no query first the next time.
function read(steps, c) {
  var points = local.query(steps, c, POINTS);
  steps.learned.numbering = scheme(points) === V2 ? 'v2' : 'v1';
  return points;
}

// Sets the points `change(scheme)` gives, then answers the light's state.
function apply(steps, ip, label, change) {
  var c = local.login(ip);
  var known = steps.known('numbering');
  var s = known === 'v2' ? V2 : known === 'v1' ? V1 : scheme(read(steps, c));
  local.control(steps, c, label, change(s));
  return status(read(steps, c));
}

function number(ip, key, min, max) {
  var v = ip.params[key];
  if (typeof v !== 'number' || v < min || v > max) fail('invalid', key + ' is a number from ' + min + ' to ' + max);
  return v;
}

var commands = {
  'light.on': function (steps, ip) {
    return apply(steps, ip, 'turn on', function (s) { var d = {}; d[s.on] = true; return d; });
  },
  'light.off': function (steps, ip) {
    return apply(steps, ip, 'turn off', function (s) { var d = {}; d[s.on] = false; return d; });
  },
  'light.status': function (steps, ip) { return status(read(steps, local.login(ip))); },
  'light.brightness': function (steps, ip) {
    var p = number(ip, 'percent', 1, 100);
    return apply(steps, ip, 'brightness', function (s) {
      var d = {}; d[s.on] = true; d[s.mode] = 'white'; d[s.bright] = raw(p, s.min, s.max); return d;
    });
  },
  'light.temperature': function (steps, ip) {
    var p = number(ip, 'percent', 0, 100);
    return apply(steps, ip, 'temperature', function (s) {
      var d = {}; d[s.on] = true; d[s.mode] = 'white'; d[s.temp] = raw(p, 0, s.tmax); return d;
    });
  },
  'light.colour': function (steps, ip) {
    var h = number(ip, 'hue', 0, 360), sat = number(ip, 'saturation', 0, 100);
    return apply(steps, ip, 'colour', function (s) {
      if (s !== V2) fail('invalid', 'this light numbers its points the older way; colour is not set on it yet');
      var d = {}; d[s.on] = true; d[s.mode] = 'colour';
      d[s.colour] = hex(h, 4) + hex(sat * 10, 4) + hex(1000, 4);
      return d;
    });
  },
};

module.exports = { status: status, commands: commands };

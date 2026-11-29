// A Tuya smart plug: its relay, and when it meters, power, voltage and
// current. Data points as most plugs number them: 1 relay, 17 energy,
// 18 current (mA), 19 power (0.1 W), 20 voltage (0.1 V). `dps` in every
// answer carries them raw, so a plug that numbers them otherwise shows it.

var local = require('tuya/local');
var fail = require('tuya/run').fail;

var DP = { on: '1', energy: '17', current: '18', power: '19', voltage: '20' };
var POINTS = Object.keys(DP).map(function (k) { return DP[k]; });

function status(points) {
  if (!(DP.on in points)) fail('error', 'the plug did not say whether it is on: ' + JSON.stringify(points));
  var out = { on: points[DP.on] === true };
  if (typeof points[DP.power] === 'number') {
    out.powerW = points[DP.power] / 10;
    if (typeof points[DP.voltage] === 'number') out.voltageV = points[DP.voltage] / 10;
    if (typeof points[DP.current] === 'number') out.currentA = points[DP.current] / 1000;
  }
  out.dps = points;
  return out;
}

function read(steps, c) { return status(local.query(steps, c, POINTS)); }

function set(steps, ip, on) {
  var c = local.login(ip);
  local.control(steps, c, on ? 'turn on' : 'turn off', { '1': on });
  var s = read(steps, c);
  if (s.on !== on) fail('error', 'the plug took the command but still says it is ' + (s.on ? 'on' : 'off'));
  return s;
}

var commands = {
  'switch.on': function (steps, ip) { return set(steps, ip, true); },
  'switch.off': function (steps, ip) { return set(steps, ip, false); },
  'plug.status': function (steps, ip) { return read(steps, local.login(ip)); },
};

module.exports = { DP: DP, status: status, commands: commands };

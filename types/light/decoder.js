// A Tuya light over the local protocol (pulzr-tuya, lib/light.js).
var run = require('tuya/run');
var light = require('tuya/light');
var smartlife = require('tuya/smartlife');

var COMMANDS = Object.assign({ 'tuya.signin': smartlife.signIn }, light.commands);

function encodeDownlink(input) { return run.encode(input, COMMANDS); }

// Nothing pushes from the light: it is asked.
function decodeUplink() { return { data: {} }; }

// A Tuya smart plug over the local protocol (pulzr-tuya, lib/plug.js).
var run = require('tuya/run');
var plug = require('tuya/plug');
var smartlife = require('tuya/smartlife');

var COMMANDS = Object.assign({ 'tuya.signin': smartlife.signIn }, plug.commands);

function encodeDownlink(input) { return run.encode(input, COMMANDS); }

// Nothing pushes from the plug: it is asked.
function decodeUplink() { return { data: {} }; }

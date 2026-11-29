// How a command runs: replayed from the start on every call, as Pulzr runs an
// IP codec. The i-th request the command makes is answered from
// input.ip.results[i]; the first without an answer goes back to Pulzr as a
// pending intent, and the codec is called again with the answer appended.

function Stop(answer) { this.answer = answer; }

// Ends the command as failed. reason is Pulzr's: invalid, busy, error,
// undeliverable or unknown.
function fail(reason, detail) { throw new Stop({ status: 'failed', reason: reason, error: detail }); }

function Steps(ip) { this.ip = ip; this.i = 0; this.memo = ip.memo || {}; this.learned = {}; this.show = null; }

// The intent's answer, or a pending stop until Pulzr has made it.
Steps.prototype.ask = function (intent, who) {
  var r = (this.ip.results || [])[this.i++];
  if (!r) throw new Stop(Object.assign({ status: 'pending', intents: [intent] }, this.show ? { show: this.show } : {}));
  if (!r.ok) fail('undeliverable', (who || 'the device') + ' did not answer: ' + r.error);
  return r;
};

// What this device's memo says, or what this run learned.
Steps.prototype.known = function (k) { return k in this.learned ? this.learned[k] : this.memo[k]; };

// encodeDownlink for a table of commands, each function (steps, ip) returning
// the command's answer data.
function encode(input, commands) {
  var ip = input.ip || {};
  ip.params = ip.params || {};
  var command = commands[ip.command];
  if (!command) {
    return { data: { status: 'failed', reason: 'unknown', error: 'this device takes ' + Object.keys(commands).join(', ') } };
  }
  var steps = new Steps(ip), answer;
  try {
    answer = { status: 'done', data: command(steps, ip) };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    answer = e.answer;
    if (answer.status === 'pending') return { data: answer };
  }
  var out = { data: answer };
  if (answer.status === 'done' && steps.login) out.login = steps.login;
  var learned = Object.keys(steps.learned).filter(function (k) { return steps.memo[k] !== steps.learned[k]; });
  if (learned.length) out.memo = Object.assign({}, steps.memo, steps.learned);
  return out;
}

module.exports = { Stop: Stop, fail: fail, Steps: Steps, encode: encode };

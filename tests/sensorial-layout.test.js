import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL('../frontend/'+path, import.meta.url), 'utf8');

test('sensorial compact layout hides only requested blocks and preserves controls', () => {
  const html = read('index.html');
  const sensor = html.split('id="view-sensorial"')[1].split('</main>')[0];
  for (const id of ['sen-links','sen-history','sen-history-refresh','sen-hold']) {
    assert.ok(!sensor.includes('id="'+id+'"'), id);
  }
  for (const id of ['sen-reconnect','sen-mode','sen-readings','sen-gesture','sen-stop','sen-remote','sen-physical-status','sen-calibrate','sen-power']) {
    assert.ok(sensor.includes('id="'+id+'"'), id);
  }
  assert.ok(html.includes('id="monitor-history"'));
  assert.ok(html.includes('id="cv-history"'));
  const panel = read('assets/js/sensorial/panel.js');
  assert.ok(!panel.includes("el('links')"));
  assert.ok(!panel.includes("el('history-refresh')"));
  assert.ok(panel.includes('blockers(c,valid)'));
  assert.ok(panel.includes("el('stop').onclick"));
  assert.ok(!panel.includes("el('hold')"));
  assert.ok(panel.includes('controller.enableAutomatic(true)'));
  assert.ok(panel.includes('enablePhysical(c,valid,pose,motion)'));
  assert.ok(panel.includes("el('stop').onclick=()=>{admission.inhibit()"));
});

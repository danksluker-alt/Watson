import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accessoryLine, batteryOf } from '../src/shared/accessory.ts'

const sp = {
  SPBluetoothDataType: [
    {
      controller_properties: {},
      device_connected: [
        { 'Daniel’s AirPods Pro': { device_batteryLevelLeft: '80%', device_batteryLevelRight: '74 %', device_batteryLevelCase: '45%', device_minorType: 'Headphones' } },
        { 'MX Keys': { device_batteryLevelMain: '60%' } },
      ],
      device_not_connected: [{ 'Old Beats': { device_batteryLevelMain: '10%' } }],
    },
  ],
}

test('battery: the lower bud for AirPods, the one level for others, nothing for unknown or not connected', () => {
  assert.equal(batteryOf(sp, 'Daniel’s AirPods Pro'), 74)
  assert.equal(batteryOf(sp, 'mx keys'), 60)
  assert.equal(batteryOf(sp, 'Old Beats'), null)
  assert.equal(batteryOf(sp, 'Nobody'), null)
  assert.equal(batteryOf(null, 'x'), null)
  assert.equal(batteryOf({ SPBluetoothDataType: [{ device_connected: [{ Buds: { device_batteryLevelLeft: 'n/a' } }] }] }, 'Buds'), null)
})

test('the line says Connected, and the battery when known', () => {
  assert.deepEqual(accessoryLine(74), { text: 'Connected', peek: '74%' })
  assert.deepEqual(accessoryLine(null), { text: 'Connected', peek: 'On' })
})

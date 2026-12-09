import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUILDING_LIGHT, SKY, STONE, STONE_FOR_INVERTED_MAP, buildingColor, boundsContain, coverZoom, extrusionLayer, padBounds, toLngLatBounds, type Bounds } from './mapView.ts'

const VIEW: Bounds = { south: 37.3314, west: -121.888, north: 37.3387, east: -121.8734 }
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`)

const mercX = (lng: number) => (lng + 180) / 360
const mercY = (lat: number) => {
  const r = (lat * Math.PI) / 180
  return 0.5 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / (2 * Math.PI)
}

test('coverZoom: a box exactly 512*2^17 px across the span is zoom 17', () => {
  const dx = mercX(VIEW.east) - mercX(VIEW.west)
  const dy = mercY(VIEW.south) - mercY(VIEW.north)
  const w = 512 * 2 ** 17 * dx
  // Height small enough that width decides.
  close(coverZoom(VIEW, w, 10), 17, 1e-6)
  // A taller box needs the larger zoom to fill it.
  const tall = 512 * 2 ** 18 * dy
  close(coverZoom(VIEW, w, tall), 18, 1e-6)
})

test('padBounds grows each side by ratio times the span', () => {
  const p = padBounds(VIEW, 0.1)
  close(p.south, 37.3314 - 0.00073)
  close(p.north, 37.3387 + 0.00073)
  close(p.west, -121.888 - 0.00146)
  close(p.east, -121.8734 + 0.00146)
})

test('boundsContain includes the edge and excludes outside', () => {
  assert.equal(boundsContain(VIEW, 37.3314, -121.888), true)
  assert.equal(boundsContain(VIEW, 37.3387, -121.8734), true)
  assert.equal(boundsContain(VIEW, 37.3388, -121.88), false)
  assert.equal(boundsContain(VIEW, 37.335, -121.8733), false)
})

test('toLngLatBounds is [[w,s],[e,n]]', () => {
  assert.deepEqual(toLngLatBounds(VIEW), [[-121.888, 37.3314], [-121.8734, 37.3387]])
})

test('extrusionLayer uses the OpenMapTiles building fields', () => {
  const l = extrusionLayer('#abcdef')
  assert.equal(l.id, 'campus-3d-buildings')
  assert.equal(l.type, 'fill-extrusion')
  assert.equal(l.source, 'openmaptiles')
  assert.equal(l['source-layer'], 'building')
  assert.equal(l.minzoom, 14)
  assert.deepEqual(l.filter, ['!', ['has', 'hide_3d']])
  assert.equal(l.paint['fill-extrusion-color'], '#abcdef')
  assert.deepEqual(l.paint['fill-extrusion-height'], ['get', 'render_height'])
  assert.deepEqual(l.paint['fill-extrusion-base'], ['get', 'render_min_height'])
  assert.equal(l.paint['fill-extrusion-opacity'], 0.92)
  assert.equal(l.paint['fill-extrusion-vertical-gradient'], true)
})

test('light and sky use the style-spec property names', () => {
  assert.equal(BUILDING_LIGHT.anchor, 'map')
  assert.equal(BUILDING_LIGHT.position.length, 3)
  for (const k of ['sky-color', 'horizon-color', 'fog-color', 'sky-horizon-blend', 'horizon-fog-blend', 'fog-ground-blend', 'atmosphere-blend']) {
    assert.ok(k in SKY, k)
  }
})

test('buildingColor switches to the invert-safe grey in dark mode', () => {
  assert.equal(buildingColor(false), STONE)
  assert.equal(buildingColor(true), STONE_FOR_INVERTED_MAP)
})

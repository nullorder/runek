import { describe, expect, it } from 'vitest'
import { diffuserGrid } from './Diffuser'
import { fencePostCount } from './Fence'
import { paneCount } from './GlassWall'
import { kitchenRun } from './KitchenUnits'

describe('props that divide a length', () => {
  it('keeps a fence finite when postSpacing is 0 or negative', () => {
    expect(fencePostCount(6, 0)).toBe(61)
    expect(fencePostCount(6, -2)).toBe(61)
    expect(fencePostCount(6, 0.75)).toBe(9)
    expect(fencePostCount(6, 1.5)).toBe(5)
  })

  it('keeps a glass wall finite when pane is 0 or negative', () => {
    expect(paneCount(4, 0)).toBe(40)
    expect(paneCount(4, -1)).toBe(40)
    expect(paneCount(4, 0.75)).toBe(6)
    expect(paneCount(4, 1.2)).toBe(4)
  })

  it('keeps a kitchen run finite when unitWidth is 0 or negative', () => {
    expect(kitchenRun(3, 0)).toEqual({ count: 30, width: 0.1 })
    expect(kitchenRun(3, -1)).toEqual({ count: 30, width: 0.1 })
    expect(kitchenRun(3, 0.75)).toEqual({ count: 4, width: 0.75 })
    expect(kitchenRun(3, 0.6)).toEqual({ count: 5, width: 0.6 })
  })

  it('keeps a diffuser finite when width is 0 or negative', () => {
    for (const width of [0, -1]) {
      expect(diffuserGrid(width, 1.2, 11)).toEqual({ columns: 11, rows: 132, size: 0.1 / 11 })
    }
    expect(diffuserGrid(0.75, 1.2, 11).rows).toBe(18)
    expect(diffuserGrid(1.2, 1.2, 11).rows).toBe(11)
  })

  it('gives a diffuser a whole number of blocks across, and at least one', () => {
    expect(diffuserGrid(1.2, 1.2, 0)).toEqual({ columns: 1, rows: 1, size: 1.2 })
    expect(diffuserGrid(1.2, 1.2, -3).columns).toBe(1)
    expect(diffuserGrid(1.2, 1.2, 4.6).columns).toBe(5)
  })
})

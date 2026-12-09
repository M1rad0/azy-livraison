import { describe, expect, it } from 'vitest'
import { draftFixture } from './manualDispatch.fixtures'
import { buildDispatchBriefing, generateCourierBriefing } from './dispatchBriefing'

describe('briefing des colis déjà détenus', () => {
  it('ne demande aucune récupération vendeur et prépare les échanges depuis le détenteur', () => {
    const original = draftFixture()
    const draft = { ...original, status: 'FINALIZED' as const,
      packages: [{ ...original.packages[0], heldByCourierId: 'c2' }], pickups: [], collections: [],
      deliveries: [{ packageId: 'p1', courierId: 'c1', order: 0 }],
    }
    const result = buildDispatchBriefing(draft)
    expect(result.warnings).toEqual([])
    expect(result.couriers.every((c) => c.pickups.length === 0)).toBe(true)
    expect(result.transfers).toMatchObject([{ fromCourierId: 'c2', toCourierId: 'c1' }])
    const holder = generateCourierBriefing(result.couriers[1], draft.serviceDate)
    expect(holder).toContain('Aucune récupération.')
    expect(holder).toContain('Donner à Baptiste :')
    expect(holder).not.toContain('contact vendeur')
    expect(generateCourierBriefing(result.couriers[0], draft.serviceDate)).toContain('Prendre chez Jean :')
    expect(draft.packages[0].heldByCourierId).toBe('c2')
  })

  it('garde le colis chez son détenteur sans échange inutile', () => {
    const original = draftFixture()
    const draft = { ...original, packages: [{ ...original.packages[0], heldByCourierId: 'c1' }],
      pickups: [], collections: [], deliveries: [{ packageId: 'p1', courierId: 'c1', order: 0 }],
    }
    const result = buildDispatchBriefing(draft)
    expect(result.warnings).toEqual([])
    expect(result.transfers).toEqual([])
    expect(result.couriers[0].deliveries).toHaveLength(1)
  })

  it('signale un détenteur absent au lieu de créer un faux échange', () => {
    const original = draftFixture()
    const result = buildDispatchBriefing({ ...original,
      packages: [{ ...original.packages[0], heldByCourierId: 'unknown' }], pickups: [], collections: [],
      deliveries: [{ packageId: 'p1', courierId: 'c1', order: 0 }],
    })
    expect(result.warnings).toContain('Le livreur détenant Destinataire 1 est absent du dispatch.')
    expect(result.transfers).toEqual([])
  })
})

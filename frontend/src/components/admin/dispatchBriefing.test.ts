import { describe, expect, it } from 'vitest'
import type { ManualDispatchDraft } from '../../api/manualDispatch'
import { buildDispatchBriefing, generateCourierBriefing } from './dispatchBriefing'
import { draftFixture } from './manualDispatch.fixtures'

function allocatedFixture(): ManualDispatchDraft {
  const draft = draftFixture()
  return {
    ...draft, status: 'FINALIZED', step: 'REVIEW',
    packages: draft.packages.map((item) => ({ ...item, pricingSnapshot: { deliveryFeeAriary: 1000 } })),
    couriers: [...draft.couriers, { ...draft.couriers[0], courierId: 'c3', name: 'Marie' }],
    collections: [{ pickupId: 'r1', courierId: 'c1', order: 0 }, { pickupId: 'r2', courierId: 'c2', order: 0 }],
    deliveries: [{ packageId: 'p1', courierId: 'c3', order: 1 }, { packageId: 'p2', courierId: 'c2', order: 0 }, { packageId: 'p3', courierId: 'c3', order: 0 }],
  }
}

describe('dispatch briefing model', () => {
  it('ne remet jamais les retours courants ou déjà terminés dans les livraisons et échanges', () => {
    const draft = allocatedFixture()
    draft.packages = draft.packages.map((item) => ({ ...item, finalOutcome: 'RETURN_TO_SENDER' }))
    const model = buildDispatchBriefing(draft)
    expect(model.warnings).toEqual([])
    expect(model.transfers).toEqual([])
    for (const courier of model.couriers) {
      expect(courier.pickups).toEqual([])
      expect(courier.deliveries).toEqual([])
      expect(courier.give).toEqual([])
      expect(courier.take).toEqual([])
    }
  })
  it('rappelle au détenteur de ramener le colis sans réinventer une récupération vendeur', () => {
    const draft = allocatedFixture()
    // p1 has joined p2's request. Jean collects p2, but Baptiste still holds p1.
    draft.collections = [{ pickupId: 'r1', courierId: 'c2', order: 0 }, { pickupId: 'r2', courierId: 'c2', order: 1 }]
    draft.packages = draft.packages.map((item) => item.packageId === 'p1' ? { ...item, heldByCourierId: 'c1',
      destination: { ...item.destination, label: 'Portail bleu', query: 'Adresse détaillée, Tana, Madagascar' },
      deliveryComment: 'Appeler avant de sonner.' } : item)
    const model = buildDispatchBriefing(draft)
    const giver = model.couriers.find((item) => item.courier.courierId === 'c1')!
    const receiver = model.couriers.find((item) => item.courier.courierId === 'c3')!
    expect(model.warnings).toEqual([])
    const collector = model.couriers.find((item) => item.courier.courierId === 'c2')!
    expect(collector.pickups[0].packages.map((item) => item.packageId)).toEqual(['p2'])
    expect(giver.pickups).toEqual([])
    expect(generateCourierBriefing(collector, draft.serviceDate)).not.toContain('Portail bleu')
    expect(generateCourierBriefing(giver, draft.serviceDate)).toContain('Ramener le colis : Portail bleu')
    const text = generateCourierBriefing(receiver, draft.serviceDate)
    expect(receiver.deliveries.some((item) => item.packageId === 'p1')).toBe(true)
    expect(text).toContain('Prendre chez Baptiste')
    expect(text).toContain('Commentaire : Appeler avant de sonner.')
    expect(text).not.toContain('Adresse détaillée')
    expect(text).not.toContain('Ramener le colis')
  })

  it('utilise le contact de récupération, son heure indicative et sa note sans les confondre avec le commentaire colis', () => {
    const draft = allocatedFixture()
    draft.packages = draft.packages.map((item) => ({ ...item, pickupTime: '07:45:00', pickupContact: '0381415216', pickupNote: 'Entrée côté cour.' }))
    const courier = buildDispatchBriefing(draft).couriers[0]
    const text = generateCourierBriefing(courier, draft.serviceDate, { [draft.packages[0].ownerAccountId]: '0340000000' })
    expect(text).toContain('contact vendeur : 038 14 152 16')
    expect(text).not.toContain('0340000000')
    expect(text).toContain('Heure indicative : 07:45')
    expect(text).toContain('Note : Entrée côté cour.')
  })

  it.each(['fr', 'mg'] as const)('keeps pickup and delivery notes verbatim on their own lines in %s', (language) => {
    const draft = allocatedFixture()
    const pickupNote = '  Matin  Soir — entrée côté cour.\nAppeler « Rija » (lendemain).  '
    const deliveryComment = '  Portail  bleu — laisser à l’étage.\nMatin / Soir : aza adino.  '
    draft.packages[2] = { ...draft.packages[2], pickupTime: '07:45:00', pickupNote }
    draft.packages[1] = { ...draft.packages[1], deliveryComment }
    const original = structuredClone(draft)
    const courier = buildDispatchBriefing(draft).couriers[1]
    const text = generateCourierBriefing(courier, draft.serviceDate, undefined, language)
    const exchangeHeading = language === 'fr' ? '\n\nÉchanges :' : '\n\nFifanakalozana entana :'
    const deliveryHeading = language === 'fr' ? '\n\nTa liste finale de colis :' : '\n\nIreto avy ny livraisons ataonao :'
    const [pickups, followingSections] = text.split(exchangeHeading)
    const [exchanges, deliveries] = followingSections.split(deliveryHeading)
    expect(pickups).toContain(`${language === 'fr' ? 'Heure indicative' : 'Ora kasaina'} : 07:45\n   Note : ${pickupNote}`)
    expect(deliveries).toContain(`\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar\n   Commentaire : ${deliveryComment}`)
    expect(pickups).not.toContain(deliveryComment)
    expect(exchanges).not.toContain(pickupNote)
    expect(exchanges).not.toContain(deliveryComment)
    expect(deliveries).not.toContain(pickupNote)
    expect(text.split(`Note : ${pickupNote}`)).toHaveLength(2)
    expect(text.split(`Commentaire : ${deliveryComment}`)).toHaveLength(2)
    expect(text).not.toContain('Fanamarihana :')
    expect(draft).toEqual(original)
  })

  it.each(['fr', 'mg'] as const)('omits absent and whitespace-only note labels in %s', (language) => {
    for (const note of [undefined, null, '', '   ', '\n \t\n']) {
      const draft = allocatedFixture()
      draft.packages = draft.packages.map((item) => ({ ...item, pickupNote: note, deliveryComment: note }))
      const messages = buildDispatchBriefing(draft).couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
      expect(messages.join('\n')).not.toMatch(/Note :|Commentaire :|Fanamarihana :/)
    }
  })

  it.each(['fr', 'mg'] as const)('keeps the seller distinction before raw notes at a shared pickup in %s', (language) => {
    const draft = allocatedFixture()
    draft.packages[0] = { ...draft.packages[0], ownerAccountId: 'seller-a', serviceClientName: 'Vendeur A', pickupNote: 'A  : portail rouge.\nMatin uniquement.' }
    draft.packages[1] = { ...draft.packages[1], ownerAccountId: 'seller-b', serviceClientName: 'Vendeur B', pickupNote: 'B  : appeler avant.\nSoir uniquement.' }
    const text = generateCourierBriefing(buildDispatchBriefing(draft).couriers[0], draft.serviceDate, undefined, language)
    expect(text).toContain('Vendeur A — Note : A  : portail rouge.\nMatin uniquement.')
    expect(text).toContain('Vendeur B — Note : B  : appeler avant.\nSoir uniquement.')
  })

  it('sépare les retours des livraisons et nomme le vendeur avec des libellés seulement en FR et MG', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[0]
    const returns = [{ packageId: 'old-return', holderCourierId: 'c1', ownerAccountId: 's1', sellerName: 'Boutique Soa', sellerContact: '0381415216',
      pickup: { ...draft.packages[0].pickup, label: 'Dépôt Soa', query: 'Adresse trop longue, Madagascar' },
      destination: { ...draft.packages[0].destination, label: 'Portail bleu' } }]
    const fr = generateCourierBriefing(courier, draft.serviceDate, undefined, 'fr', [], [], returns)
    expect(fr).toContain('Colis à retourner :\n- Ramener le colis : Portail bleu — retourner au point de récupération Dépôt Soa — client : Boutique Soa — contact : 038 14 152 16')
    expect(fr.split('Colis à retourner :')[0]).not.toContain('Portail bleu')
    expect(fr).not.toContain('Adresse trop longue')
    expect(generateCourierBriefing(courier, draft.serviceDate, undefined, 'mg', [], [], returns)).toContain('Entana haverina :')
    expect(generateCourierBriefing(buildDispatchBriefing(draft).couriers[1], draft.serviceDate, undefined, 'fr', [], [], returns)).not.toContain('Colis à retourner :')
  })

  it('briefs giver and receiver in both languages before the unique seller payment', () => {
    const draft = allocatedFixture()
    const [baptiste, jean, marie] = buildDispatchBriefing(draft).couriers
    const handovers = [
      { fromCourierAccountId: 'c2', fromCourierName: 'Jean', toCourierAccountId: 'c1', toCourierName: 'Baptiste', amountAriary: 4000, status: 'PENDING' },
      { fromCourierAccountId: 'c3', fromCourierName: 'Marie', toCourierAccountId: 'c2', toCourierName: 'Jean', amountAriary: 1000, status: 'CONFIRMED' },
    ]
    const payouts = [{ courierAccountId: 'c1', sellerName: 'Boutique Soa', sellerPayoutNumber: '0381415216', amountAriary: 10000, status: 'PENDING' }]
    const receiver = generateCourierBriefing(baptiste, draft.serviceDate, undefined, 'fr', payouts, handovers)
    expect(receiver).toContain('Recevoir 4000 Ar de Jean.')
    expect(receiver).toContain('Attendre les fonds avant les versements qui en dépendent.')
    expect(receiver).toContain('Boutique Soa — MVola : 0381415216 — Titulaire : — — 10000 Ar')
    expect(receiver.indexOf('Transferts entre livreurs :')).toBeLessThan(receiver.indexOf('Versements à faire :'))
    const giver = generateCourierBriefing(jean, draft.serviceDate, undefined, 'fr', payouts, handovers)
    expect(giver).toContain('Donner 4000 Ar à Baptiste.')
    expect(giver).not.toContain('Versements à faire :')
    expect(giver.split('\n\nTransferts entre livreurs :')[1]).not.toContain('1000 Ar')
    expect(generateCourierBriefing(baptiste, draft.serviceDate, undefined, 'mg', payouts, handovers)).toContain("Mandray 4000 Ar avy amin'i Jean.")
    expect(generateCourierBriefing(jean, draft.serviceDate, undefined, 'mg', payouts, handovers)).toContain("Manome 4000 Ar an'i Baptiste.")
    expect(generateCourierBriefing(marie, draft.serviceDate, undefined, 'fr', payouts, handovers)).not.toContain('Transferts entre livreurs :')
    expect(handovers[0].status).toBe('PENDING')
  })

  it('appends only this courier pending payouts in both languages without validating them', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[0]
    const payouts = [
      { courierAccountId: 'c1', sellerName: 'Vendeur Soa', sellerPayoutNumber: '034 11 111 11', sellerPayoutAccountHolder: 'Soa Rakoto', sellerPayoutOperator: 'MVola', amountAriary: 25000, status: 'PENDING' },
      { courierAccountId: 'c2', sellerName: 'Autre vendeur', sellerPayoutNumber: '034 22 222 22', amountAriary: 10000, status: 'PENDING' },
      { courierAccountId: 'c1', sellerName: 'Déjà réglé', sellerPayoutNumber: '034 33 333 33', amountAriary: 5000, status: 'CONFIRMED' },
    ]
    const fr = generateCourierBriefing(courier, draft.serviceDate, undefined, 'fr', payouts)
    const mg = generateCourierBriefing(courier, draft.serviceDate, undefined, 'mg', payouts)
    expect(fr).toContain('Versements à faire :')
    expect(mg).toContain('Vola atao versement :')
    expect(mg).not.toMatch(/Vola halefa|Vola alefa/)
    for (const text of [fr, mg]) {
      expect(text).toContain('Vendeur Soa — MVola : 034 11 111 11')
      expect(text).toContain('Soa Rakoto — 25000 Ar')
      expect(text).not.toContain('Finance')
      expect(text).not.toContain('Autre vendeur')
      expect(text).not.toContain('Déjà réglé')
    }
    expect(payouts[0].status).toBe('PENDING')
    expect(fr).toContain('Titulaire : Soa Rakoto')
    expect(mg).toContain('Anarana : Soa Rakoto')
  })

  it('uses the chosen operator and does not invent an account holder for historical payouts', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[0]
    const message = generateCourierBriefing(courier, draft.serviceDate, undefined, 'fr', [{
      courierAccountId: 'c1', sellerName: 'Vendeur Soa', sellerPayoutNumber: '032 11 111 11',
      sellerPayoutOperator: 'Orange Money', sellerPayoutAccountHolder: null,
      amountAriary: 25000, status: 'PENDING',
    }])
    expect(message).toContain('Orange Money : 032 11 111 11 — Titulaire : —')
    expect(message).not.toContain('MVola : 032')
    expect(message).not.toContain('Titulaire : Vendeur Soa')
  })

  it('does not invent a payout section before an explicit proposal', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[0]
    expect(generateCourierBriefing(courier, draft.serviceDate)).not.toContain('Versements à faire')
    expect(generateCourierBriefing(courier, draft.serviceDate, undefined, 'mg')).not.toContain('Vola atao versement')
  })
  it('handles collecting-only, delivering-only and mixed couriers without inventing routes', () => {
    const result = buildDispatchBriefing(allocatedFixture())
    expect(result.warnings).toEqual([])
    expect(result.couriers.map((item) => item.courier.name)).toEqual(['Baptiste', 'Jean', 'Marie'])
    const [collector, mixed, deliverer] = result.couriers
    expect(collector.pickups.map((item) => item.pickup.id)).toEqual(['r1'])
    expect(collector.pickups[0].clients).toEqual(['Boutique'])
    expect(collector.pickups[0].packages.map((item) => item.packageId)).toEqual(['p1', 'p2'])
    expect(collector.deliveries).toEqual([])
    expect(collector.give.map((item) => item.courierId)).toEqual(['c3', 'c2'])
    expect(mixed.pickups.map((item) => item.pickup.id)).toEqual(['r2'])
    expect(mixed.give[0].packages[0].packageId).toBe('p3')
    expect(mixed.take[0].packages[0].packageId).toBe('p2')
    expect(deliverer.pickups).toEqual([])
    expect(deliverer.deliveries.map((item) => item.packageId)).toEqual(['p3', 'p1'])
    expect(deliverer.take).toHaveLength(2)
  })

  it('groups packages by directional peer IDs and keeps bidirectional exchanges separate', () => {
    const draft = allocatedFixture()
    draft.deliveries = [{ packageId: 'p1', courierId: 'c2', order: 1 }, { packageId: 'p2', courierId: 'c2', order: 0 }, { packageId: 'p3', courierId: 'c1', order: 0 }]
    const result = buildDispatchBriefing(draft)
    expect(result.transfers).toHaveLength(2)
    expect(result.transfers[0]).toMatchObject({ fromCourierId: 'c1', toCourierId: 'c2' })
    expect(result.transfers[0].packages.map((item) => item.packageId)).toEqual(['p2', 'p1'])
    expect(result.transfers[1]).toMatchObject({ fromCourierId: 'c2', toCourierId: 'c1' })
    expect(result.couriers[0].give).toHaveLength(1)
    expect(result.couriers[0].take).toHaveLength(1)
    const text = generateCourierBriefing(result.couriers[0], draft.serviceDate)
    expect(text).toContain('Rencontre avec Jean.')
    expect(text).not.toContain('Jean et Jean')
    expect(text.indexOf('Donner à Jean')).toBeLessThan(text.indexOf('Prendre chez Jean'))
  })

  it('has no exchange when collectors retain their packages and keeps an idle courier visible', () => {
    const draft = allocatedFixture()
    draft.deliveries = [{ packageId: 'p1', courierId: 'c1', order: 1 }, { packageId: 'p2', courierId: 'c1', order: 0 }, { packageId: 'p3', courierId: 'c2', order: 0 }]
    const result = buildDispatchBriefing(draft)
    expect(result.transfers).toEqual([])
    expect(result.couriers[0].give).toEqual([])
    expect(result.couriers[0].take).toEqual([])
    expect(generateCourierBriefing(result.couriers[2], draft.serviceDate)).toContain('Aucune récupération.\n\nÉchanges :\nAucun échange de colis.\n\nTa liste finale de colis :\nAucune livraison.')
  })

  it('uses assigned pickup order and does not mutate the snapshot', () => {
    const draft = allocatedFixture()
    draft.collections = [{ pickupId: 'r1', courierId: 'c1', order: 4 }, { pickupId: 'r2', courierId: 'c1', order: 1 }]
    const original = structuredClone(draft)
    expect(buildDispatchBriefing(draft).couriers[0].pickups.map((item) => item.pickup.id)).toEqual(['r2', 'r1'])
    expect(draft).toEqual(original)
  })

  it('warns about missing references and unassigned parcels rather than creating fake peers', () => {
    const draft = allocatedFixture()
    draft.collections = [{ pickupId: 'r1', courierId: 'absent-courier', order: 0 }, { pickupId: 'absent-pickup', courierId: 'c2', order: 0 }]
    draft.deliveries = [{ packageId: 'p1', courierId: 'absent-courier', order: 0 }, { packageId: 'absent-package', courierId: 'c1', order: 0 }]
    draft.pickups[0].packageIds.push('absent-package')
    draft.pickups[1].packageIds = []
    const result = buildDispatchBriefing(draft)
    expect(result.warnings).toEqual(expect.arrayContaining([
      'Un point de récupération fait référence à un colis absent du dispatch.',
      'Une affectation de récupération fait référence à un livreur ou à un point absent du dispatch.',
      'Une affectation de livraison fait référence à un livreur ou à un colis absent du dispatch.',
      'Le point de récupération de Destinataire 3 est absent du dispatch.',
      'Aucun livreur n’est affecté à la livraison de Destinataire 1.',
    ]))
    expect(result.transfers).toEqual([])
    expect(JSON.stringify(result)).not.toContain('absent-courier')
  })

  it('does not duplicate pickups or assignments when historical references conflict', () => {
    const draft = allocatedFixture()
    draft.collections.push({ pickupId: 'r1', courierId: 'c2', order: 1 })
    draft.deliveries.push({ packageId: 'p1', courierId: 'c1', order: 3 })
    draft.pickups[1].packageIds.push('p1')
    const result = buildDispatchBriefing(draft)
    expect(result.warnings).toHaveLength(3)
    expect(result.couriers.flatMap((item) => item.deliveries).filter((item) => item.packageId === 'p1')).toHaveLength(1)
    expect(result.couriers.flatMap((item) => item.pickups).flatMap((item) => item.packages).filter((item) => item.packageId === 'p1')).toHaveLength(1)
  })

  it('distinguishes couriers with the same name using their own ID and contact', () => {
    const draft = allocatedFixture()
    draft.couriers[0].name = 'Jean'
    draft.couriers[0].contact = '034 11 111 11'
    draft.couriers[1].contact = '034 22 222 22'
    draft.deliveries = [{ packageId: 'p1', courierId: 'c2', order: 1 }, { packageId: 'p2', courierId: 'c2', order: 0 }, { packageId: 'p3', courierId: 'c1', order: 0 }]
    const result = buildDispatchBriefing(draft)
    expect(result.transfers).toHaveLength(2)
    expect(result.couriers[0].give[0].courierName).toBe('Jean (034 22 222 22)')
    expect(result.couriers[1].give[0].courierName).toBe('Jean (034 11 111 11)')
  })

  it('generates concise French plain text with the date, landmarks, recipient contact, cash and delivery windows', () => {
    const draft = allocatedFixture()
    draft.hub.label = 'SECRET MEETING PLACE'
    draft.packages[0] = {
      ...draft.packages[0], recipientName: '  Lova\n Rakoto ', contact: ' 034 11\n222 33 ',
      destination: { label: 'Pharmacie du coin', destinationQuery: 'Analakely, Antananarivo, Analamanga, Madagascar', latitude: -18.91, longitude: 47.52 },
      desiredDeliveryTime: '08:30:00', desiredDeliveryEndTime: '11:45:00', deliveryTimePreference: 'CUSTOM',
      pricingSnapshot: { deliveryFeeAriary: 3500 }, effectiveWeightKg: 92, deliveryComment: 'Portail bleu.',
    }
    draft.packages[2].deliveryTimePreference = 'MORNING'
    const text = generateCourierBriefing(buildDispatchBriefing(draft).couriers[2], '2026-11-15')
    expect(text).toContain('Briefing du 15/11/2026 — Marie')
    expect(text).toContain('Pharmacie du coin — contact : 034 11 222 33 — créneau : 08:30–11:45\n   Prix : 1500 Ar · Frais : 3500 Ar · Total à récupérer : 5000 Ar\n   Commentaire : Portail bleu.')
    expect(text).toContain('créneau : Matin')
    expect(text).not.toMatch(/Lova|Rakoto|Boutique|Destinataire|Analamanga|Madagascar|SECRET MEETING PLACE|p1|c1|92|latitude|longitude/)
    expect(text.indexOf('Récupérations :')).toBeLessThan(text.indexOf('Échanges :'))
    expect(text.indexOf('Échanges :')).toBeLessThan(text.indexOf('Ta liste finale de colis :'))
  })

  it('shows Soir and overnight windows without inventing an arrival time', () => {
    const draft = allocatedFixture()
    draft.packages[0].deliveryTimePreference = 'AFTERNOON'
    draft.packages[2].desiredDeliveryTime = '23:30:00'
    draft.packages[2].desiredDeliveryEndTime = '01:00:00'
    draft.packages[2].deliveryTimePreference = 'CUSTOM'
    const text = generateCourierBriefing(buildDispatchBriefing(draft).couriers[2], '2026-11-15')
    expect(text).toContain('créneau : Soir')
    expect(text).toContain('créneau : 23:30–01:00 (lendemain)')
    expect(text).not.toContain('arrivée')
  })

  it.each(['fr', 'mg'] as const)('adds the final fee breakdown only to deliveries in %s without adding it to the recorded total', (language) => {
    const draft = allocatedFixture()
    draft.packages[0] = {
      ...draft.packages[0], amountToCollectAriary: 12000,
      pricingSnapshot: { deliveryFeeAriary: 1000 }, finalDeliveryFeeAriary: 3000,
    }
    const unchanged = structuredClone(draft)
    const messages = buildDispatchBriefing(draft).couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
    const deliveryHeading = language === 'fr' ? '\n\nTa liste finale de colis :' : '\n\nIreto avy ny livraisons ataonao :'
    const final = messages[2].split(deliveryHeading)[1]
    const financialLine = '   Prix : 9000 Ar · Frais : 3000 Ar · Total à récupérer : 12000 Ar'
    expect(final).toContain(`\n${financialLine}`)
    expect(final.split('\n').filter((line) => line === financialLine)).toHaveLength(1)
    expect(final.split('\n').find((line) => line.includes('Destination 1'))).not.toMatch(/Prix|Frais|Total/)
    expect(final).not.toMatch(/coût du colis|vidin'ny entana|frais de livraison|total avec frais|totaly misy/)
    for (const message of messages) {
      const beforeDeliveries = message.split(deliveryHeading)[0]
      expect(beforeDeliveries).not.toMatch(/9000|3000|12000|Prix :|Frais :|Total à récupérer :/)
    }
    expect(final).not.toContain('15000 Ar')
    expect(draft).toEqual(unchanged)
  })

  it.each(['fr', 'mg'] as const)('uses an explicit zero final fee in %s and leaves payment flags informational', (language) => {
    const draft = allocatedFixture()
    draft.packages[0] = {
      ...draft.packages[0], amountToCollectAriary: 12000, finalDeliveryFeeAriary: 0,
      pricingSnapshot: { deliveryFeeAriary: 3000 }, mobileMoneyPaid: true, collectDeliveryFeeFromSeller: true,
    }
    const message = generateCourierBriefing(buildDispatchBriefing(draft).couriers[2], draft.serviceDate, undefined, language)
    expect(message).toContain('\n   Prix : 12000 Ar · Frais : 0 Ar · Total à récupérer : 12000 Ar')
    expect(message).not.toContain('9000 Ar')
    expect(message).not.toContain('3000 Ar')
  })

  it.each(['fr', 'mg'] as const)('keeps the known total but marks an absent historical fee and parcel cost unavailable in %s', (language) => {
    for (const pricingSnapshot of [undefined, null, {}, { deliveryFeeAriary: null }]) {
      const draft = allocatedFixture()
      draft.packages[0] = { ...draft.packages[0], pricingSnapshot }
      const message = generateCourierBriefing(buildDispatchBriefing(draft).couriers[2], draft.serviceDate, undefined, language)
      expect(message).toContain(language === 'fr'
        ? '\n   Prix : indisponible · Frais : indisponible · Total à récupérer : 5000 Ar'
        : '\n   Prix : tsy voatondro · Frais : tsy voatondro · Total à récupérer : 5000 Ar')
      expect(message).not.toMatch(/NaN|undefined|null/)
    }
  })

  it('uses the historical calculated fee only as a fallback, without clamping the recorded difference', () => {
    const draft = allocatedFixture()
    draft.packages[0] = {
      ...draft.packages[0], amountToCollectAriary: 500, pricingSnapshot: { deliveryFeeAriary: 1000 },
    }
    const message = generateCourierBriefing(buildDispatchBriefing(draft).couriers[2], draft.serviceDate)
    expect(message).toContain('\n   Prix : -500 Ar · Frais : 1000 Ar · Total à récupérer : 500 Ar')
  })

  it('adds each seller contact only once per pickup even when several parcels belong to that account', () => {
    const draft = allocatedFixture()
    const text = generateCourierBriefing(buildDispatchBriefing(draft).couriers[0], draft.serviceDate, { client: ' 034 99\n999 99 ' })
    const pickups = text.split('\n\nÉchanges :')[0]
    expect(pickups).toContain('1. Analakely — Boutique — contact vendeur : 034 99 999 99 — 2 colis.')
    expect(pickups.match(/034 99 999 99/g)).toHaveLength(1)
    const packageSections = text.split('\n\nÉchanges :')[1]
    expect(packageSections).not.toContain('034 99 999 99')
    expect(packageSections).not.toContain('Boutique')
    expect(packageSections).not.toContain('Destinataire')
  })

  it('keeps seller accounts distinct by ID when their display names are the same', () => {
    const draft = allocatedFixture()
    draft.packages[0].ownerAccountId = 'seller-a'
    draft.packages[1].ownerAccountId = 'seller-b'
    const text = generateCourierBriefing(buildDispatchBriefing(draft).couriers[0], draft.serviceDate, {
      'seller-a': '034 11 111 11', 'seller-b': '034 22 222 22',
    })
    const pickups = text.split('\n\nÉchanges :')[0]
    expect(pickups).toContain('Boutique — contact vendeur : 034 11 111 11 ; Boutique — contact vendeur : 034 22 222 22')
    expect(pickups.match(/034 11 111 11/g)).toHaveLength(1)
    expect(pickups.match(/034 22 222 22/g)).toHaveLength(1)
    expect(pickups).not.toMatch(/seller-a|seller-b/)
  })

  it('distinguishes unavailable seller profiles from known profiles without a contact', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[0]
    for (const contacts of [undefined, {}, { other: '034' }]) {
      expect(generateCourierBriefing(courier, draft.serviceDate, contacts)).toContain('Boutique — contact vendeur indisponible')
    }
    for (const contact of [null, undefined, '', '   ']) {
      const text = generateCourierBriefing(courier, draft.serviceDate, { client: contact })
      expect(text).toContain('Boutique — contact vendeur non renseigné')
      expect(text).not.toContain('contact vendeur indisponible')
    }
  })

  it('identifies parcels at the same landmark by recipient contact in exchanges and the final list', () => {
    const draft = allocatedFixture()
    draft.packages[0].destination = { label: 'Gare\n routière', query: 'Ambodivona, Antananarivo, Analamanga, Madagascar', latitude: -18.9, longitude: 47.52 }
    draft.packages[1].destination = { ...draft.packages[0].destination }
    draft.packages[0].contact = '034 11 111 11'
    draft.packages[1].contact = '034 22 222 22'
    draft.deliveries = [{ packageId: 'p1', courierId: 'c2', order: 0 }, { packageId: 'p2', courierId: 'c2', order: 1 }, { packageId: 'p3', courierId: 'c2', order: 2 }]
    const couriers = buildDispatchBriefing(draft).couriers
    const collectionText = generateCourierBriefing(couriers[0], draft.serviceDate).split('\n\nÉchanges :')[1]
    expect(collectionText).toContain('- Gare routière — contact : 034 11 111 11')
    expect(collectionText).toContain('- Gare routière — contact : 034 22 222 22')
    const deliveryText = generateCourierBriefing(couriers[1], draft.serviceDate)
    const exchanges = deliveryText.split('\n\nÉchanges :')[1].split('\n\nTa liste finale de colis :')[0]
    expect(exchanges).toContain('- Gare routière — contact : 034 11 111 11')
    expect(exchanges).toContain('- Gare routière — contact : 034 22 222 22')
    const final = deliveryText.split('\n\nTa liste finale de colis :')[1]
    expect(final).toContain('1. Gare routière — contact : 034 11 111 11\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    expect(final).toContain('2. Gare routière — contact : 034 22 222 22\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    expect(deliveryText.split('\n\nÉchanges :')[1]).not.toMatch(/Boutique|Destinataire|Analamanga|Madagascar/)
    expect(final.match(/034 11 111 11/g)).toHaveLength(1)
    expect(final.match(/034 22 222 22/g)).toHaveLength(1)
  })

  it('explicitly indicates missing recipient contacts instead of falling back to personal names', () => {
    const draft = allocatedFixture()
    draft.packages[0].contact = '  '
    const couriers = buildDispatchBriefing(draft).couriers
    const exchangeText = generateCourierBriefing(couriers[0], draft.serviceDate).split('\n\nÉchanges :')[1]
    expect(exchangeText).toContain('Destination 1 — contact non renseigné')
    const finalText = generateCourierBriefing(couriers[2], draft.serviceDate).split('\n\nTa liste finale de colis :')[1]
    expect(finalText).toContain('Destination 1 — contact non renseigné\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    expect(finalText).not.toContain('Destinataire 1')
  })

  it('keeps the French section order and uses French when no language is specified', () => {
    const draft = allocatedFixture()
    const courier = buildDispatchBriefing(draft).couriers[1]
    const sellerContacts = { client: '034 99 999 99' }
    const expected = [
      'Briefing du 15/11/2026 — Jean',
      '',
      'Récupérations :',
      '1. Retrait sud — Boutique — contact vendeur : 034 99 999 99 — 1 colis.',
      '',
      'Échanges :',
      'Rencontre avec Marie et Baptiste.',
      'Donner à Marie :',
      '- Destination 3 — contact : 034',
      'Prendre chez Baptiste :',
      '- Destination 2 — contact : 034',
      '',
      'Ta liste finale de colis :',
      '1. Destination 2 — contact : 034',
      '   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar',
    ].join('\n')
    expect(generateCourierBriefing(courier, '2026-11-15', sellerContacts)).toBe(expected)
    expect(generateCourierBriefing(courier, '2026-11-15', sellerContacts, 'fr')).toBe(expected)
  })

  it('generates an independent Malagasy briefing using the requested section and exchange wording', () => {
    const draft = allocatedFixture()
    draft.packages[1].destination = { label: 'Gare\n routière', query: 'Ambodivona, Antananarivo, Analamanga, Madagascar', latitude: -18.9, longitude: 47.52 }
    draft.packages[1].contact = ' 034 22\n222 22 '
    draft.packages[1].desiredDeliveryTime = '08:30:00'
    draft.packages[1].desiredDeliveryEndTime = '10:45:00'
    draft.packages[1].deliveryTimePreference = 'CUSTOM'
    const courier = buildDispatchBriefing(draft).couriers[1]
    const contacts = { client: ' 034 99\n999 99 ' }
    const french = generateCourierBriefing(courier, '2026-11-15', contacts, 'fr')
    const malagasy = generateCourierBriefing(courier, '2026-11-15', contacts, 'mg')
    expect(malagasy).toContain('Toromarika ny 15/11/2026 — Jean')
    expect(malagasy).toContain("Entana alaina :\n1. Retrait sud — Boutique — laharan'ny mpivarotra : 034 99 999 99 — 1 entana.")
    expect(malagasy).toContain("Fifanakalozana entana :\nMiona amin'i Marie sy Baptiste.")
    expect(malagasy).toContain("Omena an'i Marie :\n- Destination 3 — laharana : 034")
    expect(malagasy).toContain("Alaina any amin'i Baptiste :\n- Gare routière — laharana : 034 22 222 22")
    expect(malagasy).toContain('Ireto avy ny livraisons ataonao :\n1. Gare routière — laharana : 034 22 222 22 — fotoana : 08:30–10:45\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    expect(malagasy.split('\n\nFifanakalozana entana :')[1]).not.toMatch(/Boutique|Destinataire|Analamanga|Madagascar/)
    expect(malagasy).not.toMatch(/Récupérations :|Échanges :|Rencontre avec|Donner à|Prendre chez|Ta liste finale/)
    expect(generateCourierBriefing(courier, '2026-11-15', contacts, 'fr')).toBe(french)
    expect(generateCourierBriefing(courier, '2026-11-15', contacts)).toBe(french)
  })

  it('translates periods and next-day markers without changing place labels, times or amounts', () => {
    const draft = allocatedFixture()
    draft.packages[0].destination.label = 'Matin Soir (lendemain)'
    draft.packages[0].deliveryTimePreference = 'MORNING'
    draft.packages[1].deliveryTimePreference = 'AFTERNOON'
    draft.packages[2].deliveryTimePreference = 'CUSTOM'
    draft.packages[2].desiredDeliveryTime = '23:30:00'
    draft.packages[2].desiredDeliveryEndTime = '01:15:00'
    draft.packages[2].amountToCollectAriary = 15300
    draft.deliveries = draft.packages.map((item, index) => ({ packageId: item.packageId, courierId: 'c2', order: index }))
    const courier = buildDispatchBriefing(draft).couriers[1]
    const malagasy = generateCourierBriefing(courier, draft.serviceDate, undefined, 'mg')
    expect(malagasy).toContain('Matin Soir (lendemain) — laharana : 034 — fotoana : Maraina\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    expect(malagasy).toContain('fotoana : Hariva')
    expect(malagasy).toContain('fotoana : 23:30–01:15 (ny ampitso)\n   Prix : 14300 Ar · Frais : 1000 Ar · Total à récupérer : 15300 Ar')
    const french = generateCourierBriefing(courier, draft.serviceDate)
    expect(french).toContain('créneau : Matin')
    expect(french).toContain('créneau : Soir')
    expect(french).toContain('créneau : 23:30–01:15 (lendemain)')
  })

  it('translates empty missions and missing contacts in Malagasy without filling in invented information', () => {
    const draft = allocatedFixture()
    draft.deliveries = [{ packageId: 'p1', courierId: 'c1', order: 0 }, { packageId: 'p2', courierId: 'c1', order: 1 }, { packageId: 'p3', courierId: 'c2', order: 0 }]
    const idle = buildDispatchBriefing(draft).couriers[2]
    expect(generateCourierBriefing(idle, draft.serviceDate, undefined, 'mg')).toContain('Entana alaina :\nTsy misy entana alaina.\n\nFifanakalozana entana :\nTsy misy fifanakalozana entana.\n\nIreto avy ny livraisons ataonao :\nTsy misy livraison.')
    draft.packages[0].contact = ' '
    draft.packages[0].serviceClientName = ' '
    draft.packages[1].serviceClientName = ' '
    const courier = buildDispatchBriefing(draft).couriers[0]
    const missing = generateCourierBriefing(courier, draft.serviceDate, { client: null }, 'mg')
    expect(missing).toContain("Mpivarotra tsy voatondro — laharan'ny mpivarotra tsy voatondro")
    expect(missing).toContain('Destination 1 — laharana tsy voatondro\n   Prix : 4000 Ar · Frais : 1000 Ar · Total à récupérer : 5000 Ar')
    const unavailable = generateCourierBriefing(courier, draft.serviceDate, {}, 'mg')
    expect(unavailable).toContain("laharan'ny mpivarotra tsy azo alaina")
    expect(unavailable).not.toContain('contact non renseigné')
  })

  it.each(['fr', 'mg'] as const)('uses only the actual place labels throughout the %s text, including labels containing commas', (language) => {
    const draft = allocatedFixture()
    draft.pickups[0].location = { ...draft.pickups[0].location, label: 'Portail rouge, bâtiment B', query: 'ADRESSE_RETRAIT, Commune, Région' }
    draft.packages[0].destination = { ...draft.packages[0].destination, label: 'Pharmacie, entrée de droite', destinationQuery: 'ADRESSE_DESTINATION, Commune, Région' }
    const model = buildDispatchBriefing(draft)
    const messages = model.couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
    expect(messages[0]).toContain('Portail rouge, bâtiment B')
    expect(messages[0]).toContain('Pharmacie, entrée de droite')
    expect(messages[2]).toContain('Pharmacie, entrée de droite')
    for (const message of messages) expect(message).not.toMatch(/ADRESSE_RETRAIT|ADRESSE_DESTINATION|Commune|Région/)
  })

  it.each(['fr', 'mg'] as const)('does not fall back to full addresses when an old %s snapshot has no label', (language) => {
    const draft = allocatedFixture()
    draft.pickups[0].location = { ...draft.pickups[0].location, label: ' ', query: 'ADRESSE_RETRAIT_INCONNUE' }
    draft.packages[0].destination = { ...draft.packages[0].destination, label: '', query: 'ADRESSE_COLIS_INCONNUE' }
    const messages = buildDispatchBriefing(draft).couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
    expect(messages[0]).toContain(language === 'fr' ? 'Lieu non renseigné' : 'Toerana tsy voatondro')
    expect(messages[2]).toContain(language === 'fr' ? 'Lieu non renseigné' : 'Toerana tsy voatondro')
    expect(messages.join('\n')).not.toMatch(/ADRESSE_RETRAIT_INCONNUE|ADRESSE_COLIS_INCONNUE/)
    // Historical JSON may even omit a location object; do not throw or invent an address.
    Object.assign(draft.pickups[0], { location: null })
    Object.assign(draft.packages[0], { destination: null })
    for (const courier of buildDispatchBriefing(draft).couriers) {
      expect(() => generateCourierBriefing(courier, draft.serviceDate, undefined, language)).not.toThrow()
    }
  })

  it.each(['fr', 'mg'] as const)('adds the seller fee instruction only to the pickup courier in %s without changing amounts', (language) => {
    const draft = allocatedFixture()
    const before = buildDispatchBriefing(draft).couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
    draft.packages[0].collectDeliveryFeeFromSeller = true
    draft.packages[1].collectDeliveryFeeFromSeller = false
    const unchanged = structuredClone(draft)
    const messages = buildDispatchBriefing(draft).couriers.map((courier) => generateCourierBriefing(courier, draft.serviceDate, undefined, language))
    const feeLabel = language === 'fr' ? 'Frais de livraison à récupérer chez le vendeur' : "Frais de livraison alaina any amin'ny mpivarotra"
    expect(messages[0]).toContain(`${feeLabel} :\n   - Destination 1`)
    expect(messages[0].split(feeLabel)[1].split('\n\n')[0]).not.toContain('Destination 2')
    expect(messages[1]).not.toContain(feeLabel)
    expect(messages[2]).not.toContain(feeLabel)
    const exchangeHeading = language === 'fr' ? '\n\nÉchanges :' : '\n\nFifanakalozana entana :'
    messages.forEach((message, index) => expect(message.split(exchangeHeading)[1]).toBe(before[index].split(exchangeHeading)[1]))
    expect(draft).toEqual(unchanged)
  })

  it('identifies the correct seller when several sellers share one pickup', () => {
    const draft = allocatedFixture()
    draft.packages[0] = { ...draft.packages[0], serviceClientName: 'Vendeur A', ownerAccountId: 'seller-a', collectDeliveryFeeFromSeller: true }
    draft.packages[1] = { ...draft.packages[1], serviceClientName: 'Vendeur B', ownerAccountId: 'seller-b' }
    const message = generateCourierBriefing(buildDispatchBriefing(draft).couriers[0], draft.serviceDate)
    expect(message).toContain('Frais de livraison à récupérer chez le vendeur (Vendeur A) :\n   - Destination 1')
    expect(message).not.toContain('Frais de livraison à récupérer chez le vendeur (Vendeur B)')
  })
})

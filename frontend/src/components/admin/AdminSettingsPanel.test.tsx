import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateOperationalSettings, updateVehiclePresets, type OperationalSettings } from '../../api/admin'
import { AdminSettingsPanel } from './AdminSettingsPanel'

vi.mock('../../api/admin', () => ({ updateOperationalSettings: vi.fn(), updateVehiclePresets: vi.fn() }))
vi.mock('../LocationPicker', () => ({ LocationPicker: () => <div>Point de ralliement</div> }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const settings: OperationalSettings = {
  dailyPackageLimit: 100, defaultPackageWeightKg: 1,
  pickupServiceMinutes: 10, hubServiceMinutes: 15, deliveryServiceMinutes: 5,
  earlyToleranceMinutes: 0, lateToleranceMinutes: 30, optimizationTimeLimitSeconds: 5,
  routingPreset: 'MAIN_ROADS', defaultCourierCommissionNumerator: 1, defaultCourierCommissionDenominator: 3,
  defaultFuelPricePerLiterAriary: 5000, defaultExpressReturnToPickup: true,
  version: 2, createdAt: '2026-12-14T00:00:00Z', updatedAt: '2026-12-14T00:00:00Z',
}

function setup(values = settings) {
  const onSettingsSaved = vi.fn()
  render(<AdminSettingsPanel accessToken="token" settings={values} presets={[]} onSettingsSaved={onSettingsSaved} onPresetsSaved={vi.fn()} />)
  return onSettingsSaved
}

function submit() {
  fireEvent.submit(screen.getByRole('button', { name: 'Enregistrer les paramètres' }).closest('form')!)
}

describe('configuration générale des charges salarié / secours', () => {
  it('affiche 70 / 30 pour une ancienne réponse sans les nouveaux champs', () => {
    setup()
    expect(screen.getByLabelText(/^Part des salariés/)).toHaveValue(70)
    expect(screen.getByLabelText(/^Part des secours/)).toHaveValue(30)
  })

  it('enregistre les deux parts et conserve les autres paramètres', async () => {
    const onSaved = setup({ ...settings, salariedDeliveryLoadPercent: 75, reliefDeliveryLoadPercent: 25 })
    fireEvent.change(screen.getByLabelText(/^Part des salariés/), { target: { value: '72.25' } })
    fireEvent.change(screen.getByLabelText(/^Part des secours/), { target: { value: '27.75' } })
    vi.mocked(updateOperationalSettings).mockResolvedValue({ ...settings, salariedDeliveryLoadPercent: 72.25, reliefDeliveryLoadPercent: 27.75 })
    vi.mocked(updateVehiclePresets).mockResolvedValue([])
    submit()
    await waitFor(() => expect(updateOperationalSettings).toHaveBeenCalledWith(expect.objectContaining({
      dailyPackageLimit: 100, defaultCourierCommissionNumerator: 1, defaultCourierCommissionDenominator: 3,
      salariedDeliveryLoadPercent: 72.25, reliefDeliveryLoadPercent: 27.75, version: 2,
    }), 'token'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('refuse un total différent de 100 avant tout appel réseau', () => {
    setup()
    fireEvent.change(screen.getByLabelText(/^Part des salariés/), { target: { value: '80' } })
    submit()
    expect(screen.getByRole('alert')).toHaveTextContent('Les parts des salariés et des secours doivent totaliser 100 %.')
    expect(updateOperationalSettings).not.toHaveBeenCalled()
  })

  it.each(['', '0', '100', '70.001'])('refuse la part invalide %j même sans validation native', (value) => {
    setup()
    fireEvent.change(screen.getByLabelText(/^Part des salariés/), { target: { value } })
    submit()
    expect(screen.getByRole('alert')).toHaveTextContent('La part des salariés doit être comprise entre 1 et 99 %')
    expect(updateOperationalSettings).not.toHaveBeenCalled()
  })
})

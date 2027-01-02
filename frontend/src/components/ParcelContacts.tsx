import { ArrowUp, Plus, Star, X } from 'lucide-react'
import { PhoneInput } from './PhoneInput'
import { formatContact } from '../parcelContacts'
import { isValidPhoneNumber, normalizePhoneNumber } from '../phone'
import './ParcelContacts.css'

export function ContactLinks({ value, stacked = false }: { value?: string | null; stacked?: boolean }) {
  if (!value) return null
  const links = <>{value.split('|').map((number, index) => isValidPhoneNumber(number)
    ? <a className="parcel-contact-link" href={`tel:${normalizePhoneNumber(number)}`} key={index}
        aria-label={`Appeler le ${formatContact(number)}`} onClick={event => event.stopPropagation()}>{formatContact(number)}</a>
    : number)}</>
  return stacked ? <span className="parcel-contact-stack">{links}</span> : links
}

export function ContactFields({ label, value, onChange, placeholder, required = false }: {
  label: string; value: string; onChange: (numbers: string) => void; placeholder?: string; required?: boolean
}) {
  const numbers = value.split('|')
  function move(index: number, first: boolean) {
    const rest = numbers.filter((_, i) => i !== index)
    onChange((first ? [numbers[index], ...rest] : rest).join('|'))
  }
  return <div className="client-field parcel-contacts">
    <span>{label}</span>
    {numbers.map((number, i) => <div key={i} className="parcel-contacts__row">
      <PhoneInput aria-label={i === 0 ? label : `${label} · numéro ${i + 1}`} value={number} formatOnBlur
        placeholder={i ? undefined : placeholder} required={required || numbers.length > 1}
        onChange={e => onChange(numbers.map((n, j) => j === i ? e.target.value : n).join('|'))} />
      {numbers.length > 1 && <>
        {i === 0 ? <span title="Numéro principal" aria-label="Numéro principal"><Star aria-hidden="true" fill="currentColor" /></span>
          : <button type="button" title="Définir comme principal" aria-label={`Définir le numéro ${i + 1} comme principal`}
            onClick={() => move(i, true)}><ArrowUp aria-hidden="true" /></button>}
        <button type="button" aria-label={`Supprimer le numéro ${i + 1}`} onClick={() => move(i, false)}><X aria-hidden="true" /></button>
      </>}
    </div>)}
    <button type="button" className="parcel-contacts__add" disabled={!numbers.every(isValidPhoneNumber) || numbers.length >= 91}
      onClick={() => onChange(value + '|')}><Plus aria-hidden="true" />Ajouter un numéro</button>
  </div>
}

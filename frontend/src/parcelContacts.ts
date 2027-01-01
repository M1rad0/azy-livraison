import { isValidPhoneNumber, normalizePhoneNumber } from './phone'

export const CONTACTS_ERROR = 'Indiquez des numéros distincts de 10 chiffres commençant par 0, par exemple 0381415216.'

export function normalizeContacts(value: string) {
  return value.split('|').map(normalizePhoneNumber).join('|')
}

export function validContacts(value: string) {
  const numbers = normalizeContacts(value).split('|')
  return numbers.length <= 91 && numbers.every(isValidPhoneNumber) && new Set(numbers).size === numbers.length
}

export function formatContact(value: string) {
  const compact = normalizePhoneNumber(value)
  return isValidPhoneNumber(compact) ? compact.replace(/^(\d{3})(\d{2})(\d{3})(\d{2})$/, '$1 $2 $3 $4') : value
}

export function formatContacts(value: string) {
  return value.split('|').map(formatContact).join(' / ')
}

import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ContactFields, ContactLinks } from './ParcelContacts'

function Editor() {
  const [numbers, setNumbers] = useState('0340000000')
  return <><ContactFields value={numbers} label="Client" onChange={setNumbers} /><ContactLinks value={numbers} /></>
}

it('treats the old contact as primary and keeps call links ordered when changing it', () => {
  render(<Editor />)
  const links = () => screen.getAllByRole('link').map(a => a.getAttribute('href'))
  expect(screen.getByLabelText('Client')).toHaveValue('034 00 000 00')
  fireEvent.click(screen.getByText('Ajouter un numéro'))
  fireEvent.change(screen.getByLabelText('Client · numéro 2'), { target: { value: '+261320000001' } })
  expect(links()).toEqual(['tel:0340000000', 'tel:0320000001'])
  fireEvent.click(screen.getByLabelText('Définir le numéro 2 comme principal'))
  expect(links()).toEqual(['tel:0320000001', 'tel:0340000000'])
  fireEvent.click(screen.getByLabelText('Supprimer le numéro 1'))
  expect(links()).toEqual(['tel:0340000000'])
})

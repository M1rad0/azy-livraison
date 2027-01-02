import { Fragment } from 'react'

type Facebook = { facebookName?: string | null; facebookUrl?: string | null }

function FacebookIcon() {
  return <svg className="seller-facebook-icon" width="16" height="16" viewBox="0 0 512 512" aria-label="Facebook" role="img">
    <path fill="currentColor" fillRule="evenodd" d="M480,257.35c0-123.7-100.3-224-224-224s-224,100.3-224,224c0,111.8,81.9,204.47,189,221.29V322.12H164.11V257.35H221V208c0-56.13,33.45-87.16,84.61-87.16,24.51,0,50.15,4.38,50.15,4.38v55.13H327.5c-27.81,0-36.51,17.26-36.51,35v42h62.12l-9.92,64.77H291V478.66C398.1,461.85,480,369.18,480,257.35Z" />
  </svg>
}

export function SellerName({ name, page }: { name: string; page?: string | null }) {
  if (!page?.trim()) return <>{name}</>
  const prefix = page + ' · '
  const account = name.startsWith(prefix) ? name.slice(prefix.length) : name
  return <><SellerFacebook seller={{ facebookName: page }} />{account && account !== page && ' · ' + account}</>
}

export function SellerList({ packages, separator = ', ' }: {
  packages: { serviceClientName: string; sellerPageName?: string | null }[]; separator?: string
}) {
  const sellers = new Map(packages.map(item => [item.serviceClientName, item.sellerPageName]))
  return <>{Array.from(sellers, ([name, page], i) => <Fragment key={name}>
    {i > 0 && separator}<SellerName name={name} page={page} />
  </Fragment>)}</>
}

export function SellerFacebook({ seller, showLinkOnly = false }: { seller: Facebook; showLinkOnly?: boolean }) {
  const name = seller.facebookName?.trim()
  const url = seller.facebookUrl?.trim()
  if (!name && !(showLinkOnly && url)) return null
  const content = <>
    <FacebookIcon />
    {name || 'Page Facebook'}
  </>
  return url && /^https:\/\/(?:(?:www|m|web)\.)?facebook\.com\//i.test(url)
    ? <a className="seller-facebook" href={url} target="_blank" rel="noopener noreferrer">{content}</a>
    : <span className="seller-facebook">{content}</span>
}

export function FacebookFields({ value, change }: { value: Facebook; change: (patch: Facebook) => void }) {
  return <>
    <label className="client-field"><span>Nom de la page Facebook (facultatif)</span>
      <input maxLength={150} value={value.facebookName ?? ''} onChange={event => change({ facebookName: event.target.value })} />
    </label>
    <label className="client-field"><span>Page Facebook (facultatif)</span>
      <input type="url" maxLength={1000} value={value.facebookUrl ?? ''} placeholder="https://www.facebook.com/…"
        onChange={event => change({ facebookUrl: event.target.value })} />
    </label>
  </>
}

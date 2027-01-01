type Facebook = { facebookName?: string | null; facebookUrl?: string | null }

export function SellerFacebook({ seller, showLinkOnly = false }: { seller: Facebook; showLinkOnly?: boolean }) {
  const name = seller.facebookName?.trim()
  const url = seller.facebookUrl?.trim()
  if (!name && !(showLinkOnly && url)) return null
  const content = <>
    <svg width="16" height="16" viewBox="0 0 16 16" aria-label="Facebook" role="img">
      <circle cx="8" cy="8" r="8" fill="#1877f2" />
      <path fill="white" d="M9.2 16V9.8h2.1l.32-2.4H9.2V5.9c0-.72.22-1.18 1.25-1.18h1.27V2.6c-.35-.06-1.09-.14-1.87-.14-1.95 0-3.22 1.2-3.22 3.32V7.4H4.5v2.4h2.13V16Z" />
    </svg>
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

const KINDS = {
  production: { text: 'PRODUCTION',    className: 'org-label danger' },
  sandbox:    { text: 'SANDBOX',       className: 'org-label safe'   },
  developer:  { text: 'DEVELOPER ORG', className: 'org-label safe'   },
  unknown:    { text: 'ORG TYPE UNKNOWN', className: 'org-label danger' },
}

/** Production and "we could not check" both need extra care. */
export const needsCare = org => !['sandbox', 'developer'].includes(org?.kind)

export default function OrgLabel({ org }) {
  const kind = KINDS[org?.kind] || KINDS.unknown
  return <span className={kind.className}>{kind.text}</span>
}

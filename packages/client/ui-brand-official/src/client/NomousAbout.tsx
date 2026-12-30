/** Nomous product identity and DSH baseline shown in Settings. */
export function NomousAbout() {
  const version = process.env.DSH_CLIENT_VERSION ?? 'unknown'
  const baselineTag = `dsh-v${version}`
  return (
    <div data-nomous-about="" style={{ display: 'grid', gap: '12px' }}>
      <h2 style={{ margin: 0 }}>Nomous</h2>
      <p style={{ margin: 0 }}>Nomous to prawnicza przestrzeń pracy.</p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '8px 16px', margin: 0 }}>
        <dt>Wersja Nomous</dt>
        <dd style={{ margin: 0 }} data-nomous-version="">{version}</dd>
        <dt>Baza DSH</dt>
        <dd style={{ margin: 0 }} data-dsh-baseline="">
          {version} ({baselineTag})
        </dd>
      </dl>
    </div>
  )
}

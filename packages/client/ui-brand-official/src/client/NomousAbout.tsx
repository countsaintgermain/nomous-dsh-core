/** Nomous product identity and DSH baseline shown in Settings. */
export function NomousAbout() {
  const version = process.env.DSH_CLIENT_VERSION ?? '0.3.0-rc.4'
  return (
    <div data-nomous-about="" style={{ display: 'grid', gap: '12px' }}>
      <h2 style={{ margin: 0 }}>Nomous</h2>
      <p style={{ margin: 0 }}>Nomous to prawnicza przestrzeń pracy.</p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '8px 16px', margin: 0 }}>
        <dt>Wersja Nomous</dt>
        <dd style={{ margin: 0 }} data-nomous-version="">{version}</dd>
        <dt>Baza DSH</dt>
        <dd style={{ margin: 0 }} data-dsh-baseline="">0.3.0-rc.4 (dsh-v0.3.0-rc.4)</dd>
      </dl>
    </div>
  )
}
